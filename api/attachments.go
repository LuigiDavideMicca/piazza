package api

import (
	"context"
	"errors"
	"log"
	"net/http"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/lang"
)

// where the bytes live, what they are and how they go back out are
// storage.go's; who may see them is this file's

type Attachment struct {
	ID        string `json:"id"`
	ChannelID int64  `json:"channelId"`
	Filename  string `json:"filename"`
	Mime      string `json:"mime"`
	Bytes     int64  `json:"bytes"`
	URL       string `json:"url"`
	// a picture's size as it is shown, known before it loads; 0 for any
	// other file, and for a picture not looked at yet
	Width  int `json:"width"`
	Height int `json:"height"`
	// its small copies, the one a room shows and the one a list does: ""
	// until they are made, and for anything that has none
	Thumb string `json:"thumb"`
	Tiny  string `json:"tiny"`
	// a picture too large for a browser to draw safely: shown as a file
	Huge bool `json:"huge"`
	// a voice message: how long it lasts, in milliseconds, and its shape,
	// a letter of base64url for each bar (api/voicemessages.go). 0 and ""
	// for any other file
	VoiceMs int    `json:"voiceMs"`
	Wave    string `json:"wave"`
}

type AttachmentForm struct {
	File borgo.File `json:"file"`
	// a voice message says how long it lasts and its shape; any other
	// file sends neither
	VoiceMs int    `json:"voiceMs"`
	Wave    string `json:"wave"`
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
	if live().maxStorageBytes > 0 && used >= live().maxStorageBytes {
		failField(w, http.StatusForbidden, "storage", storageFullWords())
		return
	}
	form, err := borgo.BindMultipartMax[AttachmentForm](r, live().maxUploadBytes)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if live().maxStorageBytes > 0 && used+form.File.Size > live().maxStorageBytes {
		failField(w, http.StatusForbidden, "storage", storageFullWords())
		return
	}
	// a recording is asked what it is before it is kept
	var voiceKind string
	var voiceMs, wave any
	if form.VoiceMs != 0 || form.Wave != "" {
		kind, shape, ok := checkVoice(w, form.File, form.VoiceMs, form.Wave)
		if !ok {
			return
		}
		voiceKind, voiceMs, wave = kind, form.VoiceMs, shape
	}
	stored, err := uploads.Save(r.Context(), form.File)
	if errors.Is(err, borgo.ErrNoUpload) {
		failField(w, http.StatusBadRequest, "file", "no file in the request")
		return
	}
	if err != nil {
		log.Printf("upload: %v", err)
		fail(w, http.StatusInternalServerError, "could not store the upload")
		return
	}
	// the size from the header now, the copies by a job after
	width, height, thumb := measure(form.File, stored.Type)
	var wv, hv any
	if width > 0 {
		wv, hv = width, height
	}
	// a recording is served as the sound it is, whatever its container
	// could also hold
	if voiceKind != "" {
		stored.Type = voiceKind
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`insert into attachments (id, channel_id, user_id, filename, mime, bytes, width, height, thumb, voice_ms, wave, words)
		 values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
		stored.Key, c.ID, me.UserID, stored.Name, stored.Type, stored.Size, wv, hv, thumb, voiceMs, wave, wordsState(stored.Name, stored.Type),
	); err != nil {
		removeAttachments([]string{stored.Key})
		fail(w, http.StatusInternalServerError, "could not record the upload")
		return
	}
	if thumb == "" {
		thumbsLater(r.Context(), stored.Key)
	}
	// and its words, for search, when it is a kind whose words are read
	if wordsState(stored.Name, stored.Type) == "" {
		wordsLater(r.Context(), stored.Key)
	}
	a := Attachment{ID: stored.Key, ChannelID: c.ID, Filename: stored.Name, Mime: stored.Type, Bytes: stored.Size, Width: width, Height: height}
	if voiceKind != "" {
		a.VoiceMs = form.VoiceMs
		a.Wave, _ = wave.(string)
	}
	a.finish(thumb)
	borgo.JSON(w, http.StatusCreated, a)
}

func storageFullWords() string {
	return lang.Say("this workspace has used the {n} MB of files it may keep here: deleting messages with files makes room", "n", live().maxStorageBytes>>20)
}

// Served by go, not by public/: an attachment in a private channel is as
// private as the messages around it
//
//borgo:route GET /api/attachments/{id}
func downloadAttachment(w http.ResponseWriter, r *http.Request) {
	s, _, ok := readableAttachment(w, r)
	if !ok {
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

// readableAttachment is the attachment the path names, when the person
// asking may read the room it was said in; a 404 otherwise, the same for an
// attachment that does not exist. thumb is how far its copies are
func readableAttachment(w http.ResponseWriter, r *http.Request) (s borgo.Stored, thumb string, ok bool) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return s, "", false
	}
	var channelID int64
	var m Membership
	// the membership is read in the same breath as the file's channel: no
	// row, no file, and no way to tell which of the two was missing
	err := db.DB.QueryRowContext(r.Context(),
		`select a.id, a.channel_id, a.filename, a.mime, a.bytes, a.thumb, m.workspace_id, m.user_id, m.role
		   from attachments a
		   join channels c on c.id = a.channel_id
		   join memberships m on m.workspace_id = c.workspace_id and m.user_id = $2
		  where a.id = $1 and `+present("m"), r.PathValue("id"), me.UserID,
	).Scan(&s.Key, &channelID, &s.Name, &s.Type, &s.Size, &thumb, &m.WorkspaceID, &m.UserID, &m.Role)
	if err == nil {
		_, err = readableChannel(r.Context(), channelID, m)
	}
	if err != nil {
		fail(w, http.StatusNotFound, "no such attachment")
		return s, "", false
	}
	return s, thumb, true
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
	removeAttachments([]string{r.PathValue("id")})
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
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	removeAttachments(ids)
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
			sweepDrafts(context.Background())
			sweepTokens(context.Background())
			sweepReports(context.Background())
			// SEAM borgo 1.4: this loop becomes the framework's cron; the
			// sweeps stay what they are
			sweepMessageKeys(context.Background())
			forgetLost(context.Background())
			rollUpStats(context.Background())
			time.Sleep(time.Hour)
		}
	}()
}
