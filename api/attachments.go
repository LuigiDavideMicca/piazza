package api

import (
	"errors"
	"net/http"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/env"
)

const maxUploadBytes = 25 << 20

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

//borgo:route POST /api/w/{workspace}/channels/{channel}/attachments
func uploadAttachment(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, r.PathValue("workspace"), RoleGuest)
	if !ok {
		return
	}
	channelID, valid := channelIDParam(r)
	if !valid {
		borgo.JSON(w, http.StatusBadRequest, ErrorBody{Error: "channel id must be a number"})
		return
	}
	if _, err := readableChannel(r.Context(), channelID, me.UserID, m.Role); err != nil {
		borgo.JSON(w, http.StatusNotFound, ErrorBody{Error: "no such channel"})
		return
	}
	form, err := borgo.BindMultipartMax[AttachmentForm](r, maxUploadBytes)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	stored, err := uploads.Save(form.File)
	if errors.Is(err, borgo.ErrNoUpload) {
		borgo.JSON(w, http.StatusBadRequest, ErrorBody{Error: "no file in the request", Field: "file"})
		return
	}
	if err != nil {
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not store the upload"})
		return
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`insert into attachments (id, channel_id, user_id, filename, mime, bytes)
		 values ($1, $2, $3, $4, $5, $6)`,
		stored.Key, channelID, me.UserID, stored.Name, stored.Type, stored.Size,
	); err != nil {
		uploads.Remove(stored.Key)
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not record the upload"})
		return
	}
	borgo.JSON(w, http.StatusCreated, Attachment{
		ID: stored.Key, ChannelID: channelID, Filename: stored.Name, Mime: stored.Type, Bytes: stored.Size,
		URL: "/api/attachments/" + stored.Key,
	})
}

// Served by go, not by public/: an attachment in a private channel is as
// private as the messages around it
//
//borgo:route GET /api/attachments/{id}
func downloadAttachment(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		borgo.JSON(w, http.StatusUnauthorized, ErrorBody{Error: "sign in to continue"})
		return
	}
	var s borgo.Stored
	var channelID int64
	var workspaceSlug string
	err := db.DB.QueryRowContext(r.Context(),
		`select a.id, a.channel_id, a.filename, a.mime, a.bytes, w.slug
		   from attachments a
		   join channels c on c.id = a.channel_id
		   join workspaces w on w.id = c.workspace_id
		  where a.id = $1`, r.PathValue("id"),
	).Scan(&s.Key, &channelID, &s.Name, &s.Type, &s.Size, &workspaceSlug)
	if err != nil {
		borgo.JSON(w, http.StatusNotFound, ErrorBody{Error: "no such attachment"})
		return
	}
	m, err := membership(r.Context(), workspaceSlug, me.UserID)
	if err != nil {
		borgo.JSON(w, http.StatusNotFound, ErrorBody{Error: "no such attachment"})
		return
	}
	if _, err := readableChannel(r.Context(), channelID, me.UserID, m.Role); err != nil {
		borgo.JSON(w, http.StatusNotFound, ErrorBody{Error: "no such attachment"})
		return
	}
	// private, not public: a shared cache must never hold a file whose
	// authorization was decided per request
	w.Header().Set("Cache-Control", "private, max-age=300")
	uploads.Serve(w, r, s)
}
