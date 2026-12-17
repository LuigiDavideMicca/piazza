package api

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"time"

	"github.com/LuigiDavideMicca/borgo"
	"github.com/LuigiDavideMicca/borgo/jobs"

	"piazza/db"
	"piazza/picture"
	"piazza/storage"
)

// A picture in a room is shown from a small copy, and opened whole in the
// lightbox. The copies are made by a job (kind "thumb") after the upload,
// so the upload does not wait for them: until they are there, the room
// shows the picture itself, in the box its size says it will fill. The
// size is read at the upload, from the picture's header alone.
//
// A picture of more than picture.MaxPixels gets no copy, and is shown as a
// file to download: a browser would have to decode it to draw it, and a
// phone's tab does not survive that.

type thumbSize struct {
	suffix string
	box    int
}

// the copy a room shows, and the one a list of files and the composer do
var thumbSizes = []thumbSize{{"640", 640}, {"160", 160}}

var pictureTypes = []string{"image/png", "image/jpeg", "image/gif", "image/webp"}

// the largest file a copy is made of: the upload limit as it is set now,
// and never more than this, whatever an earlier limit let in
const maxPictureBytes = 128 << 20

// measure reads the size of a picture just uploaded, as it will be shown,
// and says whether copies are to be made: "" for yes, "none" for no
func measure(f borgo.File, kind string) (width, height int, thumb string) {
	if !slices.Contains(pictureTypes, kind) {
		return 0, 0, "none"
	}
	src, err := f.Open()
	if err != nil {
		return 0, 0, "none"
	}
	defer src.Close()
	rs, ok := src.(io.ReadSeeker)
	if !ok {
		return 0, 0, ""
	}
	info, err := picture.Inspect(rs)
	switch {
	case errors.Is(err, picture.ErrTooLarge):
		return info.Width, info.Height, "none"
	case err != nil:
		return 0, 0, "none"
	}
	return info.Width, info.Height, ""
}

// the most pixels on a side a face and a workspace's emoji may have. Both are
// shown inline to everybody, small, and decoded whole by every browser that
// shows them: a 16,000-pixel square of 31 KB is a gigabyte in memory, five
// of them in a room's history are a phone's tab gone (I11 of the attack
// round). An attachment is not held to this: past picture.MaxPixels it is
// shown as a file, never inline
const (
	maxFaceSide  = 4096
	maxEmojiSide = 1024
)

// tooManyPixels says whether a picture's header says it is larger than side
// on either side. What is not a picture at all is the store's to refuse
func tooManyPixels(f borgo.File, side int) bool {
	src, err := f.Open()
	if err != nil {
		return false
	}
	defer src.Close()
	rs, ok := src.(io.ReadSeeker)
	if !ok {
		return false
	}
	return sideOver(rs, side)
}

func sideOver(rs io.ReadSeeker, side int) bool {
	info, err := picture.Inspect(rs)
	if err != nil && !errors.Is(err, picture.ErrTooLarge) {
		return false
	}
	return info.Width > side || info.Height > side
}

// finish fills in the addresses of an attachment read from its row
func (a *Attachment) finish(thumb string) {
	a.URL = attachmentURL(a.ID)
	if thumb == "image/jpeg" || thumb == "image/png" {
		a.Thumb = a.URL + "/thumb/640"
		a.Tiny = a.URL + "/thumb/160"
	}
	a.Huge = int64(a.Width)*int64(a.Height) > picture.MaxPixels
}

// the small copy, to whoever may have the picture: the same check, in the
// same breath, as the picture itself
//
//borgo:route GET /api/attachments/{id}/thumb/{size}
func downloadThumb(w http.ResponseWriter, r *http.Request) {
	size := r.PathValue("size")
	if !slices.ContainsFunc(thumbSizes, func(s thumbSize) bool { return s.suffix == size }) {
		fail(w, http.StatusNotFound, "no such attachment")
		return
	}
	s, thumb, ok := readableAttachment(w, r)
	if !ok {
		return
	}
	if thumb != "image/jpeg" && thumb != "image/png" {
		fail(w, http.StatusNotFound, "no such attachment")
		return
	}
	thumbFiles.Serve(w, r, borgo.Stored{Key: s.Key + "." + size, Name: s.Name, Type: thumb})
}

type thumbJob struct {
	// the attachment to make copies of
	Attachment string `json:"attachment,omitempty"`
	// or the pictures that have none yet, after this one in their order
	Backfill bool      `json:"backfill,omitempty"`
	AfterAt  time.Time `json:"afterAt,omitzero"`
	AfterID  string    `json:"afterId,omitempty"`
}

// the pictures the backfill hands to the queue at once: one job in a batch
// is the only worker's at a time, and a picture uploaded meanwhile waits
// for this many at most before its own copies are made
const backfillBatch = 50

// thumbsLater asks for an attachment's copies
func thumbsLater(ctx context.Context, id string) {
	if err := enqueue(context.WithoutCancel(ctx), db.DB, "thumb", id, thumbJob{Attachment: id}); err != nil {
		borgo.LogContext(ctx).Error(fmt.Sprintf("thumb: %s", id), "err", err)
		return
	}
	fairLater(context.WithoutCancel(ctx), "thumb", id, time.Second)
}

// backfillThumbs is asked for at every start: the pictures uploaded before
// copies were made, or while making them failed, are found a batch at a
// time and given to the queue. Its key is the same at every start, so it
// runs once while the queue remembers it
func backfillThumbs() {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if err := enqueue(ctx, db.DB, "thumb", "backfill", thumbJob{Backfill: true}); err != nil {
		borgo.LogContext(ctx).Error("thumb: backfill", "err", err)
	}
}

func runThumb(ctx context.Context, j jobs.Job) error {
	var p thumbJob
	if err := payloadOf(j, &p); err != nil {
		return err
	}
	if p.Backfill {
		return backfill(ctx, p)
	}
	err := makeThumbs(ctx, p.Attachment)
	if err != nil && (j.Final || jobs.IsPermanent(err)) {
		// the room shows the picture itself, as it did before 0.6
		settleThumb(ctx, p.Attachment, "none", 0, 0)
	}
	return err
}

func backfill(ctx context.Context, p thumbJob) error {
	rows, err := db.DB.QueryContext(ctx,
		`select id, created_at from attachments where thumb = '' and (created_at, id) > ($1, $2)
		  order by created_at, id limit $3`, p.AfterAt, p.AfterID, backfillBatch)
	if err != nil {
		return err
	}
	var ids []string
	var last time.Time
	for rows.Next() {
		var id string
		if err := rows.Scan(&id, &last); err != nil {
			rows.Close()
			return err
		}
		ids = append(ids, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, id := range ids {
		if err := enqueue(ctx, db.DB, "thumb", id, thumbJob{Attachment: id}); err != nil {
			return err
		}
	}
	// the next batch after the ones just given: written after them, so it
	// is taken after them
	if len(ids) == backfillBatch {
		next := thumbJob{Backfill: true, AfterAt: last, AfterID: ids[len(ids)-1]}
		if err := enqueue(ctx, db.DB, "thumb", "backfill:"+next.AfterID, next); err != nil {
			return err
		}
	}
	return nil
}

// makeThumbs reads the picture, makes its copies, keeps them, and then
// says so on its row: a row that says there are copies always has them
func makeThumbs(ctx context.Context, id string) error {
	var state string
	err := db.DB.QueryRowContext(ctx, `select thumb from attachments where id = $1`, id).Scan(&state)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && state != "") {
		return nil
	}
	if err != nil {
		return err
	}
	if !storage.ValidKey(id) {
		return jobs.Permanent(fmt.Errorf("%q is not a key", id))
	}
	o, err := store.Open(ctx, id)
	if errors.Is(err, storage.ErrNotFound) {
		settleThumb(ctx, id, "none", 0, 0)
		return nil
	}
	if err != nil {
		return err
	}
	limit := min(int64(maxPictureBytes), max(live().maxUploadBytes, 1<<20))
	if o.Info().Size > limit {
		o.Close()
		settleThumb(ctx, id, "none", 0, 0)
		return nil
	}
	data, err := io.ReadAll(io.LimitReader(o, o.Info().Size))
	o.Close()
	if err != nil {
		return err
	}
	boxes := make([]int, len(thumbSizes))
	for i, s := range thumbSizes {
		boxes[i] = s.box
	}
	info, thumbs, err := picture.Thumbnails(bytes.NewReader(data), boxes...)
	switch {
	case errors.Is(err, picture.ErrTooLarge):
		settleThumb(ctx, id, "none", info.Width, info.Height)
		return nil
	case errors.Is(err, picture.ErrNotPicture):
		settleThumb(ctx, id, "none", 0, 0)
		return nil
	case err != nil:
		return err
	}
	for i, t := range thumbs {
		if err := putFile(ctx, thumbFiles, id+"."+thumbSizes[i].suffix, t.Data); err != nil {
			return err
		}
	}
	if !settleThumb(ctx, id, thumbs[0].Type, info.Width, info.Height) {
		// the attachment went while its copies were made: they go too
		var there bool
		if db.DB.QueryRowContext(ctx, `select exists (select 1 from attachments where id = $1)`, id).Scan(&there) == nil && !there {
			removeAttachments([]string{id})
		}
	}
	return nil
}

// settleThumb writes what became of the copies, and the picture's size when
// it is known; false when the row was not waiting for them
func settleThumb(ctx context.Context, id, thumb string, width, height int) bool {
	var w, h any
	if width > 0 && height > 0 {
		w, h = width, height
	}
	res, err := db.DB.ExecContext(context.WithoutCancel(ctx),
		`update attachments set thumb = $2, width = coalesce($3::integer, width), height = coalesce($4::integer, height)
		  where id = $1 and thumb = ''`, id, thumb, w, h)
	if err != nil {
		borgo.LogContext(ctx).Error(fmt.Sprintf("thumb: %s", id), "err", err)
		return false
	}
	n, _ := res.RowsAffected()
	return n == 1
}
