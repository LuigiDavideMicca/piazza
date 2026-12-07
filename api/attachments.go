package api

import (
	"context"
	"errors"
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/env"
)

// where the bytes live, what they are and how they go back out are borgo's;
// who may see them is this file's
var uploads = borgo.Uploads{Dir: env.Must().UPLOAD_DIR}

type Attachment struct {
	ID        string `json:"id"`
	ChannelID int64  `json:"channelId"`
	Filename  string `json:"filename"`
	Mime      string `json:"mime"`
	Bytes     int64  `json:"bytes"`
	URL       string `json:"url"`
}

type AttachmentForm struct {
	File borgo.File `json:"file"`
}

func attachmentURL(id string) string { return "/api/attachments/" + id }

// An upload waits, unlinked, for the message that carries it: the composer
// shows it before anything is sent.
//
//borgo:route POST /api/w/{workspace}/channels/{channel}/attachments
func uploadAttachment(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if c.Archived {
		fail(w, http.StatusForbidden, "this channel is archived")
		return
	}
	if !takesPart(w, c) {
		return
	}
	if !throttleUser(w, me.UserID, "upload", 40, time.Minute, "that is a lot of files at once") {
		return
	}
	// MAX_STORAGE_MB: asked before the bytes are read, and again once their
	// size is known. A full workspace takes no more until somebody deletes
	used, err := storageUsed(r.Context(), c.WorkspaceID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not store the upload")
		return
	}
	if instance.maxStorageBytes > 0 && used >= instance.maxStorageBytes {
		fail(w, http.StatusForbidden, storageFullWords())
		return
	}
	form, err := borgo.BindMultipartMax[AttachmentForm](r, instance.maxUploadBytes)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if instance.maxStorageBytes > 0 && used+form.File.Size > instance.maxStorageBytes {
		fail(w, http.StatusForbidden, storageFullWords())
		return
	}
	stored, err := uploads.Save(form.File)
	if errors.Is(err, borgo.ErrNoUpload) {
		failField(w, http.StatusBadRequest, "file", "no file in the request")
		return
	}
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not store the upload")
		return
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`insert into attachments (id, channel_id, user_id, filename, mime, bytes)
		 values ($1, $2, $3, $4, $5, $6)`,
		stored.Key, c.ID, me.UserID, stored.Name, stored.Type, stored.Size,
	); err != nil {
		uploads.Remove(stored.Key)
		fail(w, http.StatusInternalServerError, "could not record the upload")
		return
	}
	borgo.JSON(w, http.StatusCreated, Attachment{
		ID: stored.Key, ChannelID: c.ID, Filename: stored.Name, Mime: stored.Type, Bytes: stored.Size,
		URL: attachmentURL(stored.Key),
	})
}

func storageFullWords() string {
	return "this workspace has used the " + strconv.FormatInt(instance.maxStorageBytes>>20, 10) +
		" MB of files it may keep here: deleting messages with files makes room"
}

// Served by go, not by public/: an attachment in a private channel is as
// private as the messages around it
//
//borgo:route GET /api/attachments/{id}
func downloadAttachment(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	var s borgo.Stored
	var channelID int64
	var m Membership
	// the membership is read in the same breath as the file's channel: no
	// row, no file, and no way to tell which of the two was missing
	err := db.DB.QueryRowContext(r.Context(),
		`select a.id, a.channel_id, a.filename, a.mime, a.bytes, m.workspace_id, m.user_id, m.role
		   from attachments a
		   join channels c on c.id = a.channel_id
		   join memberships m on m.workspace_id = c.workspace_id and m.user_id = $2
		  where a.id = $1 and `+present("m"), r.PathValue("id"), me.UserID,
	).Scan(&s.Key, &channelID, &s.Name, &s.Type, &s.Size, &m.WorkspaceID, &m.UserID, &m.Role)
	if err == nil {
		_, err = readableChannel(r.Context(), channelID, m)
	}
	if err != nil {
		fail(w, http.StatusNotFound, "no such attachment")
		return
	}
	// ?preview: a pdf shown in a frame of this page, and anything else as
	// the download it always was - which of the two is borgo's to decide,
	// by the stored type, never the request's
	if r.URL.Query().Has("preview") {
		uploads.ServePreview(w, r, s)
		return
	}
	uploads.Serve(w, r, s)
}

// taking a file back before it is sent; once it rides a message it goes
// when the message does
//
//borgo:route DELETE /api/attachments/{id}
func discardAttachment(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	res, err := db.DB.ExecContext(r.Context(),
		`delete from attachments where id = $1 and user_id = $2 and message_id is null`,
		r.PathValue("id"), me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not discard the file")
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		fail(w, http.StatusNotFound, "no such attachment")
		return
	}
	if err := uploads.Remove(r.PathValue("id")); err != nil {
		log.Printf("remove attachment: %v", err)
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// a file uploaded and never sent - a closed tab, a changed mind - is swept
// after a day
func sweepUploads(ctx context.Context) {
	rows, err := db.DB.QueryContext(ctx,
		`delete from attachments where message_id is null and created_at < now() - interval '1 day' returning id`)
	if err != nil {
		log.Printf("sweep uploads: %v", err)
		return
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			if err := uploads.Remove(id); err != nil {
				log.Printf("sweep uploads: %v", err)
			}
		}
	}
}

// StartSweeper is called once the database is open
func StartSweeper() {
	go func() {
		for {
			sweepUploads(context.Background())
			sweepEmailTokens(context.Background())
			sweepOld(context.Background())
			sweepSecurityLog(context.Background())
			sweepTransfers(context.Background())
			time.Sleep(time.Hour)
		}
	}()
}
