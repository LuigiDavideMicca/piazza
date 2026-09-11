package api

import (
	"crypto/rand"
	"encoding/hex"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

// Everything in this file is work borgo does not help with: multipart
// decoding, a place to put bytes, a way to serve them back, and the guards
// that keep a private channel's screenshot private. See FRICTION P2.

const maxUploadBytes = 25 << 20

// what a browser may be told to render inline; everything else is a download
var inlineTypes = map[string]bool{
	"image/png":       true,
	"image/jpeg":      true,
	"image/gif":       true,
	"image/webp":      true,
	"application/pdf": true,
}

type Attachment struct {
	ID        string `json:"id"`
	ChannelID int64  `json:"channelId"`
	Filename  string `json:"filename"`
	Mime      string `json:"mime"`
	Bytes     int64  `json:"bytes"`
	URL       string `json:"url"`
}

func uploadDir() string {
	if dir := os.Getenv("UPLOAD_DIR"); dir != "" {
		return dir
	}
	return "uploads"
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

	// borgo.Bind is json-only, so the body is decoded by hand. The reader is
	// capped before ParseMultipartForm sees it: the framework's own
	// BORGO_MAX_BODY guards the proxy, not this handler, and an app that
	// trusts it inherits whatever that variable happens to be set to
	r.Body = http.MaxBytesReader(w, r.Body, maxUploadBytes)
	if err := r.ParseMultipartForm(8 << 20); err != nil {
		borgo.JSON(w, http.StatusRequestEntityTooLarge, ErrorBody{
			Error: "that file is too large (25 MB maximum)",
		})
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		borgo.JSON(w, http.StatusBadRequest, ErrorBody{Error: "no file in the request", Field: "file"})
		return
	}
	defer file.Close()

	// the client's content-type is a claim, not evidence: sniff the bytes
	head := make([]byte, 512)
	n, _ := io.ReadFull(file, head)
	mime := http.DetectContentType(head[:n])
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not read the upload"})
		return
	}

	key := make([]byte, 16)
	if _, err := rand.Read(key); err != nil {
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not store the upload"})
		return
	}
	id := hex.EncodeToString(key)

	if err := os.MkdirAll(uploadDir(), 0o755); err != nil {
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not store the upload"})
		return
	}
	// the id is the name: the user's filename is data, and a path built from
	// it is a traversal waiting to happen
	dst, err := os.Create(filepath.Join(uploadDir(), id))
	if err != nil {
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not store the upload"})
		return
	}
	written, err := io.Copy(dst, file)
	dst.Close()
	if err != nil {
		os.Remove(filepath.Join(uploadDir(), id))
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not store the upload"})
		return
	}

	name := filepath.Base(header.Filename)
	if name == "." || name == string(filepath.Separator) {
		name = "file"
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`insert into attachments (id, channel_id, user_id, filename, mime, bytes)
		 values ($1, $2, $3, $4, $5, $6)`,
		id, channelID, me.UserID, name, mime, written,
	); err != nil {
		os.Remove(filepath.Join(uploadDir(), id))
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not record the upload"})
		return
	}

	borgo.JSON(w, http.StatusCreated, Attachment{
		ID: id, ChannelID: channelID, Filename: name, Mime: mime, Bytes: written,
		URL: "/api/attachments/" + id,
	})
}

// Served by go, not by public/: an attachment in a private channel is as
// private as the messages around it, and public/ authorizes nothing. This is
// the same lesson as the websocket relay, learned in a place where the app
// is allowed to enforce it.
//
//borgo:route GET /api/attachments/{id}
func downloadAttachment(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		borgo.JSON(w, http.StatusUnauthorized, ErrorBody{Error: "sign in to continue"})
		return
	}
	id := r.PathValue("id")
	if len(id) != 32 || strings.Trim(id, "0123456789abcdef") != "" {
		borgo.JSON(w, http.StatusNotFound, ErrorBody{Error: "no such attachment"})
		return
	}

	var a Attachment
	var workspaceSlug string
	err := db.DB.QueryRowContext(r.Context(),
		`select a.id, a.channel_id, a.filename, a.mime, a.bytes, w.slug
		   from attachments a
		   join channels c on c.id = a.channel_id
		   join workspaces w on w.id = c.workspace_id
		  where a.id = $1`, id,
	).Scan(&a.ID, &a.ChannelID, &a.Filename, &a.Mime, &a.Bytes, &workspaceSlug)
	if err != nil {
		borgo.JSON(w, http.StatusNotFound, ErrorBody{Error: "no such attachment"})
		return
	}
	m, err := membership(r.Context(), workspaceSlug, me.UserID)
	if err != nil {
		borgo.JSON(w, http.StatusNotFound, ErrorBody{Error: "no such attachment"})
		return
	}
	if _, err := readableChannel(r.Context(), a.ChannelID, me.UserID, m.Role); err != nil {
		borgo.JSON(w, http.StatusNotFound, ErrorBody{Error: "no such attachment"})
		return
	}

	f, err := os.Open(filepath.Join(uploadDir(), id))
	if err != nil {
		borgo.JSON(w, http.StatusNotFound, ErrorBody{Error: "no such attachment"})
		return
	}
	defer f.Close()

	disposition := "attachment"
	if inlineTypes[a.Mime] {
		disposition = "inline"
	}
	w.Header().Set("Content-Type", a.Mime)
	w.Header().Set("Content-Length", strconv.FormatInt(a.Bytes, 10))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Disposition", disposition+"; filename=\""+strings.ReplaceAll(a.Filename, `"`, "")+"\"")
	// private, not public: a shared cache must never hold a file whose
	// authorization was decided per request
	w.Header().Set("Cache-Control", "private, max-age=300")
	io.Copy(w, f)
}
