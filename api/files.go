package api

import (
	"net/http"
	"strconv"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

// The files of a workspace, or of one room, without the messages around
// them: the same rule as everywhere - a file is seen by whoever can read
// the room it was said in.

type FileEntry struct {
	File        Attachment `json:"file"`
	MessageID   int64      `json:"messageId"`
	By          string     `json:"by"`
	At          time.Time  `json:"at"`
	ChannelName string     `json:"channelName"`
	ChannelKind string     `json:"channelKind"`
	// found by the words inside it: the piece of them around what was
	// looked for. "" for a file found by its name, or listed
	Snippet string `json:"snippet"`
}

type FileList struct {
	Files []FileEntry `json:"files"`
	// older ones exist: ask again with before=<the time of the last>
	HasMore bool `json:"hasMore"`
}

const filesPage = 60

const fileSelect = `select a.id, a.channel_id, a.filename, a.mime, a.bytes, coalesce(a.width, 0), coalesce(a.height, 0), a.thumb,
        coalesce(a.voice_ms, 0), coalesce(a.wave, ''), m.id, coalesce(u.display_name, 'deleted user'),
        m.created_at, c.name, c.kind
   from attachments a
   join messages m on m.id = a.message_id
   left join users u on u.id = m.user_id` + readableJoin

func scanFiles(rows interface {
	Next() bool
	Scan(...any) error
}, limit int) ([]FileEntry, bool, error) {
	out := []FileEntry{}
	for rows.Next() {
		var f FileEntry
		var thumb string
		if err := rows.Scan(&f.File.ID, &f.File.ChannelID, &f.File.Filename, &f.File.Mime, &f.File.Bytes,
			&f.File.Width, &f.File.Height, &thumb, &f.File.VoiceMs, &f.File.Wave, &f.MessageID, &f.By, &f.At, &f.ChannelName, &f.ChannelKind); err != nil {
			return nil, false, err
		}
		f.File.finish(thumb)
		out = append(out, f)
	}
	if len(out) > limit {
		return out[:limit], true, nil
	}
	return out, false, nil
}

//borgo:route GET /api/w/{workspace}/files
func listFiles(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	channel, _ := strconv.ParseInt(r.URL.Query().Get("channel"), 10, 64)
	before := time.Now().Add(time.Hour)
	if raw := r.URL.Query().Get("before"); raw != "" {
		t, err := time.Parse(time.RFC3339Nano, raw)
		if err != nil {
			fail(w, http.StatusBadRequest, "before is a time, as the last file's was written")
			return
		}
		before = t
	}
	rows, err := db.DB.QueryContext(r.Context(),
		fileSelect+` where`+readableWhere+` and ($3 = 0 or c.id = $3) and m.created_at < $4
		  order by m.created_at desc, a.id limit $5`, m.WorkspaceID, me.UserID, channel, before, filesPage+1)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not list the files")
		return
	}
	defer rows.Close()
	files, more, err := scanFiles(rows, filesPage)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not list the files")
		return
	}
	borgo.JSON(w, http.StatusOK, FileList{Files: files, HasMore: more})
}
