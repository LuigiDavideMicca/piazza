package api

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/access"
	"piazza/db"
	"piazza/lang"
)

// A workspace's own emoji: small pictures its keepers upload, written
// :name: in a message. Stored beside the faces and served the same way,
// to whoever is in the workspace they belong to.

const (
	maxEmojiBytes = 256 << 10
	maxEmoji      = 200
)

var emojiNameRe = regexp.MustCompile(`^[a-z0-9][a-z0-9_+-]{1,29}$`)

type CustomEmoji struct {
	Name string `json:"name"`
	URL  string `json:"url"`
	// who added it, 0 once they are gone: theirs to take back
	By int64 `json:"by"`
}

type EmojiForm struct {
	Name string     `json:"name"`
	File borgo.File `json:"file"`
}

func emojiFor(ctx context.Context, workspaceID int64) ([]CustomEmoji, error) {
	rows, err := db.DB.QueryContext(ctx, `select name, key, coalesce(created_by, 0) from custom_emoji where workspace_id = $1 order by name`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []CustomEmoji{}
	for rows.Next() {
		var e CustomEmoji
		var key string
		if err := rows.Scan(&e.Name, &key, &e.By); err != nil {
			return nil, err
		}
		e.URL = "/api/emoji/" + key
		out = append(out, e)
	}
	return out, rows.Err()
}

// ownEmoji says whether a reaction is one of the workspace's own pictures,
// written as it is in a message: its :name: between two colons. A reaction
// keeps the name and not the picture: one removed later leaves the name
// behind, shown as the words it was, and nobody's reaction is taken away
// with it. Only a picture that is there now may be added.
func ownEmoji(ctx context.Context, workspaceID int64, s string) (bool, error) {
	name, ok := ownEmojiName(s)
	if !ok {
		return false, nil
	}
	var there bool
	err := db.DB.QueryRowContext(ctx,
		`select exists (select 1 from custom_emoji where workspace_id = $1 and name = $2)`, workspaceID, name).Scan(&there)
	return there, err
}

// ownEmojiName is the name inside :name:, when that is what s is
func ownEmojiName(s string) (string, bool) {
	if len(s) < 4 || s[0] != ':' || s[len(s)-1] != ':' {
		return "", false
	}
	name := s[1 : len(s)-1]
	return name, emojiNameRe.MatchString(name)
}

// Who adds a picture to the workspace's own is the workspace's to say:
// its admins, as it ships, or every member.
//
//borgo:route POST /api/w/{workspace}/emoji
func addEmoji(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleMember)
	if !ok {
		return
	}
	if !permit(w, r, m, access.AddEmoji, nil) {
		return
	}
	if !throttleUser(w, me.UserID, "emoji", 60, time.Hour, "that is a lot of pictures") {
		return
	}
	form, err := borgo.BindMultipartMax[EmojiForm](r, maxEmojiBytes)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if !emojiNameRe.MatchString(form.Name) {
		failField(w, http.StatusBadRequest, "name", "a name is 2 to 30 of a-z, 0-9, _ + and -, as it will be typed between two colons")
		return
	}
	var have int
	if err := db.DB.QueryRowContext(r.Context(), `select count(*) from custom_emoji where workspace_id = $1`, m.WorkspaceID).Scan(&have); err != nil {
		fail(w, http.StatusInternalServerError, "could not add the picture")
		return
	}
	if have >= maxEmoji {
		fail(w, http.StatusConflict, "a workspace keeps up to 200 of its own: remove one first")
		return
	}
	if tooManyPixels(form.File, maxEmojiSide) {
		failField(w, http.StatusBadRequest, "file", lang.Say("an emoji is at most {n} pixels on a side", "n", maxEmojiSide))
		return
	}
	if filesOnDisk() && diskShort(w, form.File.Size) {
		return
	}
	stored, err := emojiFiles.SaveContext(r.Context(), form.File)
	switch {
	case errors.Is(err, borgo.ErrNoUpload):
		failField(w, http.StatusBadRequest, "file", "no picture in the request")
		return
	case errors.Is(err, borgo.ErrUploadType):
		failField(w, http.StatusUnsupportedMediaType, "file", "an emoji is a png, a jpeg, a webp or a gif")
		return
	case err != nil:
		fail(w, http.StatusInternalServerError, "could not store the picture")
		return
	}
	res, err := db.DB.ExecContext(r.Context(),
		`insert into custom_emoji (workspace_id, name, key, type, created_by) values ($1, $2, $3, $4, $5)
		 on conflict (workspace_id, name) do nothing`, m.WorkspaceID, form.Name, stored.Key, stored.Type, me.UserID)
	if err != nil {
		emojiFiles.Remove(stored.Key)
		fail(w, http.StatusInternalServerError, "could not add the picture")
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		emojiFiles.Remove(stored.Key)
		failField(w, http.StatusConflict, "name", "there is one by that name already: remove it first")
		return
	}
	workspaceChanged(m.WorkspaceID, r.PathValue("workspace"))
	noted(r, m.WorkspaceID, "emoji-added", ":"+form.Name+":")
	borgo.JSON(w, http.StatusCreated, CustomEmoji{Name: form.Name, URL: "/api/emoji/" + stored.Key, By: me.UserID})
}

// An admin removes any; whoever else may add them takes back their own.
//
//borgo:route DELETE /api/w/{workspace}/emoji/{name}
func removeEmoji(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleMember)
	if !ok {
		return
	}
	if !m.Role.atLeast(RoleAdmin) && !permit(w, r, m, access.AddEmoji, nil) {
		return
	}
	var key string
	if err := db.DB.QueryRowContext(r.Context(),
		`delete from custom_emoji where workspace_id = $1 and name = $2 and ($3 or created_by = $4) returning key`,
		m.WorkspaceID, r.PathValue("name"), m.Role.atLeast(RoleAdmin), me.UserID).Scan(&key); err != nil {
		fail(w, http.StatusNotFound, "no such emoji")
		return
	}
	emojiFiles.Remove(key)
	workspaceChanged(m.WorkspaceID, r.PathValue("workspace"))
	noted(r, m.WorkspaceID, "emoji-removed", ":"+r.PathValue("name")+":")
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// to whoever is in the workspace it belongs to, and to nobody else: the
// key is not a secret worth keeping, the membership is the rule
//
//borgo:route GET /api/emoji/{key}
func serveEmoji(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	var s borgo.Stored
	s.Key = r.PathValue("key")
	if err := db.DB.QueryRowContext(r.Context(),
		`select e.type, e.name from custom_emoji e
		   join memberships m on m.workspace_id = e.workspace_id and m.user_id = $2
		  where e.key = $1 and `+present("m"), s.Key, me.UserID).Scan(&s.Type, &s.Name); err != nil {
		fail(w, http.StatusNotFound, "no such picture")
		return
	}
	emojiFiles.Serve(w, r, s)
}
