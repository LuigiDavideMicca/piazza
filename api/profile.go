package api

import (
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/lang"
)

const maxAvatarBytes = 4 << 20

// faces live beside attachments but are not attachments: anybody signed in
// may see one, and only pictures are taken (avatars, in storage.go)

func avatarURL(key string) string {
	if key == "" {
		return ""
	}
	return "/api/avatars/" + key
}

type Profile struct {
	UserID      int64  `json:"userId"`
	Username    string `json:"username"`
	Email       string `json:"email"`
	DisplayName string `json:"displayName"`
	Avatar      string `json:"avatar"`
	StatusEmoji string `json:"statusEmoji"`
	StatusText  string `json:"statusText"`
	Bio         string `json:"bio"`
	// the reader's own standing on this instance: nobody else's is ever sent
	EmailVerified bool `json:"emailVerified"`
	InstanceAdmin bool `json:"instanceAdmin"`
	// a letter about a mention or a direct message missed: see notify.go
	NotifyEmail bool `json:"notifyEmail"`
	// when the status ends by itself; nil for one that stays
	StatusUntil *time.Time `json:"statusUntil"`
	// the hours this person is not rung, and the zone they are read in
	Quiet Quiet `json:"quiet"`
	// a code from an authenticator is asked at sign-in
	TwoStep bool `json:"twoStep"`
	// how many passkeys the account keeps: each a second step too
	Passkeys int `json:"passkeys"`
	// this server asks this account for a second step and it has none: until
	// it sets one up, the api answers it little else. Said to its owner only
	MustTwoStep bool `json:"mustTwoStep"`
	// a letter a day about what waits
	Digest bool `json:"digest"`
	// "en", "it", or "" to follow the browser
	Language string `json:"language"`
	// drafts are kept on the device they are written on, and not on the
	// server for the person's other devices
	DraftsLocal bool `json:"draftsLocal"`
	// what a notification says to this person, as they chose it, and the
	// most the instance lets any say: api/telling.go
	NotifyDetail    string `json:"notifyDetail"`
	NotifyDetailMax string `json:"notifyDetailMax"`
	// how piazza looks to this person, on every device: api/look.go
	Look Look `json:"look"`
}

type ProfilePatch struct {
	DisplayName string `json:"displayName"`
	StatusEmoji string `json:"statusEmoji"`
	StatusText  string `json:"statusText"`
	Bio         string `json:"bio"`
	// the status clears itself then; nil keeps it until it is changed
	StatusUntil *time.Time `json:"statusUntil"`
}

type PasswordChange struct {
	Current string `json:"current"`
	Next    string `json:"next"`
}

type AvatarForm struct {
	File borgo.File `json:"file"`
}

func loadProfile(r *http.Request, userID int64) (Profile, string, error) {
	var p Profile
	var avatar, hash string
	var from, to sql.NullInt16
	err := db.DB.QueryRowContext(r.Context(),
		`select id, username, email, display_name, coalesce(avatar, ''), status_emoji, status_text, bio, hash,
		        email_verified_at is not null, instance_admin, notify_email,
		        status_until, timezone, dnd_from, dnd_to, dnd_until, totp_enabled_at is not null, digest, language, drafts_local, notify_detail,
		        (select count(*) from passkeys p where p.user_id = users.id), theme, density, contrast
		   from users where id = $1`, userID,
	).Scan(&p.UserID, &p.Username, &p.Email, &p.DisplayName, &avatar, &p.StatusEmoji, &p.StatusText, &p.Bio, &hash,
		&p.EmailVerified, &p.InstanceAdmin, &p.NotifyEmail,
		&p.StatusUntil, &p.Quiet.Timezone, &from, &to, &p.Quiet.Until, &p.TwoStep, &p.Digest, &p.Language, &p.DraftsLocal, &p.NotifyDetail, &p.Passkeys,
		&p.Look.Theme, &p.Look.Density, &p.Look.Contrast)
	p.NotifyDetailMax = instance.notifyDetail
	p.Quiet.From, p.Quiet.To = clockOf(from), clockOf(to)
	// a status that ran out is shown to its owner as it is to everybody: gone
	if p.StatusUntil != nil && p.StatusUntil.Before(time.Now()) {
		p.StatusEmoji, p.StatusText, p.StatusUntil = "", "", nil
	}
	p.Avatar = avatarURL(avatar)
	p.InstanceAdmin = p.InstanceAdmin || instance.admins[p.Username]
	return p, hash, err
}

// everyone who shares a workspace with them sees the new face or name
func profileChanged(r *http.Request, userID int64) {
	rows, err := db.DB.QueryContext(r.Context(),
		`select w.id, w.slug from workspaces w join memberships m on m.workspace_id = w.id where m.user_id = $1`, userID)
	if err != nil {
		return
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var slug string
		if rows.Scan(&id, &slug) == nil {
			workspaceChanged(id, slug)
		}
	}
}

//borgo:route GET /api/profile
func readProfile(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	p, _, err := loadProfile(r, me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read your profile")
		return
	}
	p.MustTwoStep = secondStepPending(r.Context(), me)
	borgo.JSON(w, http.StatusOK, p)
}

//borgo:route PATCH /api/profile
func patchProfile(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	if !throttleUser(w, me.UserID, "profile", 60, time.Hour, "that is a lot of changes") {
		return
	}
	in, err := borgo.Bind[ProfilePatch](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	in.DisplayName = strings.TrimSpace(in.DisplayName)
	in.StatusEmoji = strings.TrimSpace(in.StatusEmoji)
	in.StatusText = strings.TrimSpace(in.StatusText)
	in.Bio = strings.TrimSpace(in.Bio)
	switch {
	case in.DisplayName == "" || utf8.RuneCountInString(in.DisplayName) > 60:
		failField(w, http.StatusBadRequest, "displayName", "a display name is required, up to 60 characters")
		return
	case in.StatusEmoji != "" && !isEmoji(in.StatusEmoji):
		failField(w, http.StatusBadRequest, "statusEmoji", "one emoji, or nothing")
		return
	case utf8.RuneCountInString(in.StatusText) > 80:
		failField(w, http.StatusBadRequest, "statusText", "a status is up to 80 characters")
		return
	case utf8.RuneCountInString(in.Bio) > 300:
		failField(w, http.StatusBadRequest, "bio", "up to 300 characters about you")
		return
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`update users set display_name = $1, status_emoji = $2, status_text = $3, bio = $4, status_until = $6 where id = $5`,
		in.DisplayName, in.StatusEmoji, in.StatusText, in.Bio, me.UserID, statusEnd(in)); err != nil {
		fail(w, http.StatusInternalServerError, "could not save your profile")
		return
	}
	// the name rides in the signed cookie: a new name needs a new cookie
	me.DisplayName = in.DisplayName
	if err := borgo.SetSession(w, me, auth.MaxAge); err != nil {
		borgo.Log(r).Error("reissue session", "err", err)
	}
	profileChanged(r, me.UserID)
	p, _, err := loadProfile(r, me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "saved, but could not be read back")
		return
	}
	borgo.JSON(w, http.StatusOK, p)
}

// when a status ends: only one that says something can end, and only later
func statusEnd(in ProfilePatch) *time.Time {
	if in.StatusUntil == nil || (in.StatusEmoji == "" && in.StatusText == "") || in.StatusUntil.Before(time.Now()) {
		return nil
	}
	return in.StatusUntil
}

//borgo:route POST /api/profile/avatar
func uploadAvatar(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	if !throttleUser(w, me.UserID, "avatar", 20, time.Hour, "that is a lot of pictures") {
		return
	}
	form, err := borgo.BindMultipartMax[AvatarForm](r, maxAvatarBytes)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if tooManyPixels(form.File, maxFaceSide) {
		failField(w, http.StatusBadRequest, "file", lang.Say("a face is at most {n} pixels on a side", "n", maxFaceSide))
		return
	}
	if filesOnDisk() && diskShort(w, form.File.Size) {
		return
	}
	stored, err := avatars.SaveContext(r.Context(), form.File)
	switch {
	case errors.Is(err, borgo.ErrNoUpload):
		failField(w, http.StatusBadRequest, "file", "no picture in the request")
		return
	case errors.Is(err, borgo.ErrUploadType):
		failField(w, http.StatusUnsupportedMediaType, "file", "a face is a png, a jpeg, a webp or a gif")
		return
	case err != nil:
		fail(w, http.StatusInternalServerError, "could not store the picture")
		return
	}
	var old string
	err = db.DB.QueryRowContext(r.Context(),
		`update users u set avatar = $1, avatar_type = $3 from users before
		  where u.id = $2 and before.id = u.id returning coalesce(before.avatar, '')`, stored.Key, me.UserID, stored.Type).Scan(&old)
	if err != nil {
		avatars.Remove(stored.Key)
		fail(w, http.StatusInternalServerError, "could not save the picture")
		return
	}
	if old != "" {
		avatars.Remove(old)
	}
	profileChanged(r, me.UserID)
	p, _, _ := loadProfile(r, me.UserID)
	borgo.JSON(w, http.StatusOK, p)
}

//borgo:route DELETE /api/profile/avatar
func removeAvatar(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	var old string
	if err := db.DB.QueryRowContext(r.Context(),
		`update users u set avatar = null from users before
		  where u.id = $1 and before.id = u.id returning coalesce(before.avatar, '')`, me.UserID).Scan(&old); err != nil {
		fail(w, http.StatusInternalServerError, "could not remove the picture")
		return
	}
	if old != "" {
		avatars.Remove(old)
	}
	profileChanged(r, me.UserID)
	p, _, _ := loadProfile(r, me.UserID)
	borgo.JSON(w, http.StatusOK, p)
}

// a face is shown to whoever is signed in: it appears beside every message,
// and a per-channel check would ask the database once per picture
//
//borgo:route GET /api/avatars/{key}
func serveAvatar(w http.ResponseWriter, r *http.Request) {
	if _, ok := borgo.GetSession[Me](r); !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	var s borgo.Stored
	s.Key = r.PathValue("key")
	if err := db.DB.QueryRowContext(r.Context(), `select avatar_type from users where avatar = $1`, s.Key).Scan(&s.Type); err != nil {
		fail(w, http.StatusNotFound, "no such picture")
		return
	}
	s.Name = "avatar"
	avatars.Serve(w, r, s)
}

// revoke moves the line every older session falls behind, then signs this
// browser in again on the right side of it. A session is stamped to the
// millisecond, so the line is the start of the next one: a cookie issued in
// the very millisecond of the revocation is behind it too, and this
// browser's new cookie is written only once that millisecond has begun
func revokeSessions(w http.ResponseWriter, r *http.Request, me Me, setHash string) error {
	line := time.Now().Truncate(time.Millisecond).Add(time.Millisecond)
	var err error
	if setHash != "" {
		_, err = db.DB.ExecContext(r.Context(), `update users set hash = $1, sessions_valid_from = $2 where id = $3`, setHash, line, me.UserID)
	} else {
		_, err = db.DB.ExecContext(r.Context(), `update users set sessions_valid_from = $1 where id = $2`, line, me.UserID)
	}
	if err != nil {
		return err
	}
	// the rows of the browsers left behind say so too
	if _, err := db.DB.ExecContext(r.Context(),
		`update sessions set revoked_at = now() where user_id = $1 and id <> $2 and revoked_at is null`, me.UserID, me.SID); err != nil {
		borgo.Log(r).Error("revoke: session rows", "err", err)
	}
	if wait := time.Until(line); wait > 0 {
		time.Sleep(wait)
	}
	// and this browser's row says it is on the right side of the line: seen
	// there. Its beginning stays what it was - it has been signed in since
	// then - which is why the list of browsers asks when a row was seen too
	if _, err := db.DB.ExecContext(r.Context(),
		`update sessions set last_seen_at = greatest(now(), $2) where id = $1 and user_id = $3 and revoked_at is null`, me.SID, line, me.UserID); err != nil {
		borgo.Log(r).Error("revoke: this browser's row", "err", err)
	}
	return borgo.SetSession(w, me, auth.MaxAge)
}

//borgo:route POST /api/profile/password
func changePassword(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	// whoever holds a stolen session guesses the current password here
	if !throttleUser(w, me.UserID, "password", 10, time.Hour, "too many attempts") {
		return
	}
	in, err := borgo.Bind[PasswordChange](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	p, hash, err := loadProfile(r, me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not change the password")
		return
	}
	// SIGNIN=provider: a password would open nothing for this account
	if providerOnly() && !breakGlass(p.Username) {
		fail(w, http.StatusForbidden, providerOnlyWords)
		return
	}
	if passwordRefused(w, "next", in.Next, p.Username, p.Email) {
		return
	}
	// two hashes: borgo's slot keeps a flood of these from pinning every core
	var matches bool
	var next string
	if !borgo.WithHashSlot(w, r, func() {
		matches = borgo.DefaultHasher().Verify(in.Current, hash)
		if matches {
			next, err = borgo.DefaultHasher().Hash(in.Next)
		}
	}) {
		return
	}
	if !matches {
		audit(r, Event{Kind: "password.changed", Failed: true, Reason: "wrong password"})
		failField(w, http.StatusForbidden, "current", "that is not your current password")
		return
	}
	if err != nil || next == "" {
		fail(w, http.StatusInternalServerError, "could not change the password")
		return
	}
	if err := revokeSessions(w, r, me, next); err != nil {
		fail(w, http.StatusInternalServerError, "could not change the password")
		return
	}
	audit(r, Event{Kind: "password.changed"})
	// the tokens cut under the old password go with the browsers signed in under it
	dropEveryPersonalToken(r, me.UserID)
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

//borgo:route POST /api/profile/sessions/revoke
func signOutEverywhereElse(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	if err := revokeSessions(w, r, me, ""); err != nil {
		fail(w, http.StatusInternalServerError, "could not sign the other sessions out")
		return
	}
	audit(r, Event{Kind: "session.revoked-all"})
	// "everywhere else" is everywhere: a script holding a token is one more place
	dropEveryPersonalToken(r, me.UserID)
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

type LanguageChoice struct {
	// "en", "it", or "" to follow the browser
	Language string `json:"language"`
	// the language the browser asks for now, as the page heard it: what
	// letters follow while Language is "". Kept only when piazza speaks it
	Browser string `json:"browser"`
}

// the languages the interface is written in: lib/i18n.tsx has the same list
var languages = map[string]bool{"": true, "en": true, "de": true, "fr": true, "it": true, "es": true, "pt": true, "ru": true, "zh": true, "ja": true, "ko": true, "af": true}

//borgo:route PUT /api/profile/language
func setLanguage(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	in, err := borgo.Bind[LanguageChoice](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if !languages[in.Language] {
		failField(w, http.StatusBadRequest, "language", "piazza is not written in that language yet")
		return
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`update users set language = $1, browser_language = coalesce(nullif($3, ''), browser_language) where id = $2`,
		in.Language, me.UserID, spokenOrNone(in.Browser)); err != nil {
		fail(w, http.StatusInternalServerError, "could not save that")
		return
	}
	// and the pages nobody is signed in on follow it too, in this browser:
	// "" goes back to what the browser asks for (api/tongue.go)
	rememberLanguage(w, r, in.Language)
	// the pages read it from the signed cookie: a new choice needs a new cookie
	me.Lang = in.Language
	if err := borgo.SetSession(w, me, auth.MaxAge); err != nil {
		borgo.Log(r).Error("reissue session", "err", err)
	}
	borgo.JSON(w, http.StatusOK, in)
}
