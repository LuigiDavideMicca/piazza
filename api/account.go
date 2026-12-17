package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/lang"
)

// Everything an account can do about itself that is not its profile: get
// back in without the password, prove its address, change it, take its data
// away, and leave for good.

type ForgotPassword struct {
	Email string `json:"email"`
}

// Always the same answer, whether or not the address has an account: the
// form must not be a way to ask who is registered here
//
//borgo:route POST /api/password/forgot
func forgotPassword(w http.ResponseWriter, r *http.Request) {
	if !throttleIP(w, r, "forgot", 5, time.Hour, "too many reset requests from this address") {
		return
	}
	in, err := borgo.Bind[ForgotPassword](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if !mailEnabled() {
		fail(w, http.StatusServiceUnavailable, "this server sends no mail: ask whoever runs it for a reset link")
		return
	}
	email := strings.ToLower(strings.TrimSpace(in.Email))
	if !emailRe.MatchString(email) {
		failField(w, http.StatusBadRequest, "email", "that does not look like an email address")
		return
	}
	// three letters an hour to one inbox, whoever asks and from wherever
	if ok, _ := limits.allow("forgot|email|"+email, 3, time.Hour); ok || !instance.rateLimits {
		var id int64
		var name, username, code string
		err := db.DB.QueryRowContext(r.Context(),
			`select id, display_name, username, `+tongueOf("users")+` from users where email = $1 and suspended_at is null`, email).Scan(&id, &name, &username, &code)
		// SIGNIN=provider: a password opens nothing here, and a letter is
		// written only for the way in kept for the admins in .env. The
		// answer stays the same either way
		if err == nil && (!providerOnly() || breakGlass(username)) {
			if _, err := newEmailToken(r.Context(), id, "reset", email, resetLife, func(token string) (string, string) {
				l := resetLetter(code, name, link("/reset/"+token))
				return l.Subject, l.Body
			}); err != nil {
				borgo.Log(r).Error("reset letter", "err", err)
			}
		}
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

type ResetInfo struct {
	Username    string `json:"username"`
	DisplayName string `json:"displayName"`
	// the link came in the letter that said a second step was turned on:
	// setting the password here also takes that step, and every passkey,
	// away (rescueLetter)
	Rescue bool `json:"rescue"`
}

// the links that set a new password: one asked for at /forgot, or written
// by an instance admin, and one sent when a second step was turned on, for
// whoever did not turn it on (rescueLetter)
func resetToken(ctx context.Context, q interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}, token string, lock bool) (emailToken, bool, error) {
	t, err := liveToken(ctx, q, token, "reset", lock)
	if err == nil {
		return t, false, nil
	}
	t, err = liveToken(ctx, q, token, "rescue", lock)
	return t, err == nil, err
}

type emailToken struct {
	UserID int64
	Email  string
}

func liveToken(ctx context.Context, q interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}, token, kind string, lock bool) (emailToken, error) {
	var t emailToken
	query := `select user_id, email from email_tokens
	           where token_hash = $1 and kind = $2 and used_at is null and expires_at > now()`
	if lock {
		query += ` for update`
	}
	err := q.QueryRowContext(ctx, query, tokenHash(token), kind).Scan(&t.UserID, &t.Email)
	return t, err
}

const deadLink = "this link was used already, or has expired. Ask for a new one"

//borgo:route GET /api/password/reset/{token}
func readReset(w http.ResponseWriter, r *http.Request) {
	if !throttleIP(w, r, "token", 30, time.Minute, "too many attempts") {
		return
	}
	t, rescue, err := resetToken(r.Context(), db.DB, r.PathValue("token"), false)
	if err != nil {
		fail(w, http.StatusNotFound, deadLink)
		return
	}
	info := ResetInfo{Rescue: rescue}
	if err := db.DB.QueryRowContext(r.Context(),
		`select username, display_name from users where id = $1 and suspended_at is null`, t.UserID,
	).Scan(&info.Username, &info.DisplayName); err != nil {
		fail(w, http.StatusNotFound, deadLink)
		return
	}
	// a link written before the door was changed opens nothing now
	if providerOnly() && !breakGlass(info.Username) {
		fail(w, http.StatusForbidden, providerOnlyWords)
		return
	}
	borgo.JSON(w, http.StatusOK, info)
}

type NewPassword struct {
	Password string `json:"password"`
}

//borgo:route POST /api/password/reset/{token}
func resetPassword(w http.ResponseWriter, r *http.Request) {
	if !throttleIP(w, r, "token", 30, time.Minute, "too many attempts") {
		return
	}
	in, err := borgo.Bind[NewPassword](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	// the link is checked before the hash is paid for, and the password
	// against the account it is for
	live, _, err := resetToken(r.Context(), db.DB, r.PathValue("token"), false)
	if err != nil {
		fail(w, http.StatusNotFound, deadLink)
		return
	}
	var username, email string
	var confirmed bool
	if err := db.DB.QueryRowContext(r.Context(),
		`select username, email, email_verified_at is not null from users where id = $1 and suspended_at is null`, live.UserID).Scan(&username, &email, &confirmed); err != nil {
		fail(w, http.StatusNotFound, deadLink)
		return
	}
	// SIGNIN=provider: a link written before the door was changed, or by an
	// admin from /admin, sets no password but on the accounts .env names
	if providerOnly() && !breakGlass(username) {
		fail(w, http.StatusForbidden, providerOnlyWords)
		return
	}
	if passwordRefused(w, "password", in.Password, username, email) {
		return
	}
	var hash string
	if !borgo.WithHashSlot(w, r, func() { hash, err = borgo.DefaultHasher().Hash(in.Password) }) {
		return
	}
	const broke = "could not change the password"
	if err != nil || hash == "" {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer tx.Rollback()
	// read again under a lock: two tabs with one link, and the second loses
	t, rescue, err := resetToken(r.Context(), tx, r.PathValue("token"), true)
	if err != nil {
		fail(w, http.StatusNotFound, deadLink)
		return
	}
	// The second step stays as it is through a reset: a reset needs only
	// the inbox, and the step is there for the day the inbox is not only
	// its owner's. Two links take it away with the password. The rescue
	// link, sent when the step was turned on, is for whoever did not turn
	// it on. And a link to an address the account never confirmed is the
	// first proof of whose the account is: whatever was set up in it before
	// - a second step, passkeys - was set up by somebody nobody knows
	// (attack round A1, A3).
	firstProof := !confirmed && t.Email != "" && t.Email == email
	strip := rescue || firstProof
	// every browser signed in with the old password is signed out; and
	// whoever opened a link sent to an address has shown the address is theirs
	_, err = tx.ExecContext(r.Context(),
		`update users set hash = $1, sessions_valid_from = now(),
		        email_verified_at = case when email = $3 then coalesce(email_verified_at, now()) else email_verified_at end
		  where id = $2`, hash, t.UserID, t.Email)
	if err == nil {
		_, err = tx.ExecContext(r.Context(), `delete from email_tokens where user_id = $1 and kind in ('reset', 'rescue')`, t.UserID)
	}
	// and the wrong codes counted against the account start again: the
	// guesses were made with the old password (api/codes.go)
	if err == nil {
		_, err = tx.ExecContext(r.Context(), `update users set code_misses = 0, code_locked_until = null where id = $1`, t.UserID)
	}
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	// whoever opened the link is nobody yet: the account is the subject
	audit(r, Event{Kind: "password.reset", Nobody: true, Subject: t.UserID})
	if strip {
		if err := clearTwoStep(r.Context(), t.UserID, true); err != nil {
			borgo.Log(r).Error("reset: the second step was not taken away", "err", err)
		} else {
			why := "rescue link"
			if !rescue {
				why = "first confirmed address"
			}
			audit(r, Event{Kind: "twostep.off", Nobody: true, Subject: t.UserID, Reason: why})
		}
	}
	recheckSockets(t.UserID)
	// and the tokens cut under the old password with them
	dropEveryPersonalToken(r, t.UserID)
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// a letter with a new confirmation link, for whoever lost the first
//
//borgo:route POST /api/profile/verify
func resendVerification(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	if !mailEnabled() {
		fail(w, http.StatusServiceUnavailable, "this server sends no mail")
		return
	}
	if !throttleUser(w, me.UserID, "verify", 3, time.Hour, "that is a lot of letters") {
		return
	}
	p, _, err := loadProfile(r, me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read your profile")
		return
	}
	if !p.EmailVerified {
		sendVerification(r.Context(), me.UserID, p.Email, p.DisplayName)
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// No session asked: the link is opened wherever the mail is read, which is
// often not the browser that is signed in
//
//borgo:route POST /api/verify/{token}
func verifyEmail(w http.ResponseWriter, r *http.Request) {
	if !throttleIP(w, r, "token", 30, time.Minute, "too many attempts") {
		return
	}
	t, err := liveToken(r.Context(), db.DB, r.PathValue("token"), "verify", false)
	if err != nil {
		// or the link that moves an account to the address it was sent to
		if t, err = liveToken(r.Context(), db.DB, r.PathValue("token"), "change", false); err == nil {
			moveAddress(w, r, t)
			return
		}
		fail(w, http.StatusNotFound, deadLink)
		return
	}
	// only while the account still has the address the letter went to
	res, err := db.DB.ExecContext(r.Context(),
		`update users set email_verified_at = now() where id = $1 and email = $2`, t.UserID, t.Email)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not confirm the address")
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		fail(w, http.StatusNotFound, deadLink)
		return
	}
	if _, err := db.DB.ExecContext(r.Context(), `delete from email_tokens where user_id = $1 and kind = 'verify'`, t.UserID); err != nil {
		borgo.Log(r).Error("spend verify token", "err", err)
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// moveAddress moves an account to the address that opened the link: it is
// confirmed by the opening. A link to an address somebody else has taken
// since is spent. Every link written for the old address goes with it
func moveAddress(w http.ResponseWriter, r *http.Request, t emailToken) {
	_, err := db.DB.ExecContext(r.Context(),
		`update users set email = $1, email_verified_at = now() where id = $2`, t.Email, t.UserID)
	if isUnique(err, "users_email_key") {
		fail(w, http.StatusNotFound, deadLink)
		return
	}
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not confirm the address")
		return
	}
	if _, err := db.DB.ExecContext(r.Context(), `delete from email_tokens where user_id = $1`, t.UserID); err != nil {
		borgo.Log(r).Error("spend change token", "err", err)
	}
	// whoever opened the link is nobody yet: the account is the subject
	audit(r, Event{Kind: "email.changed", Nobody: true, Subject: t.UserID})
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

type EmailChange struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

// the password is asked again: the address is where a reset goes, so
// changing it from a browser left open is taking the account
//
//borgo:route POST /api/profile/email
func changeEmail(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	if !throttleUser(w, me.UserID, "email", 5, time.Hour, "too many changes of address") {
		return
	}
	in, err := borgo.Bind[EmailChange](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	email := strings.ToLower(strings.TrimSpace(in.Email))
	if !emailRe.MatchString(email) || len(email) > 254 {
		failField(w, http.StatusBadRequest, "email", "that does not look like an email address")
		return
	}
	p, hash, err := loadProfile(r, me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not change the address")
		return
	}
	var matches bool
	if !borgo.WithHashSlot(w, r, func() { matches = borgo.DefaultHasher().Verify(in.Password, hash) }) {
		return
	}
	if !matches {
		audit(r, Event{Kind: "email.changed", Failed: true, Reason: "wrong password"})
		failField(w, http.StatusForbidden, "password", "that is not your password")
		return
	}
	// With mail, the account moves to the new address once the address
	// has opened the link sent to it, and not before: the account keeps
	// the address it had, confirmed, until then. And the answer is the same
	// whether or not the new address has an account already - that one's
	// owner is the one told - so that the form is no way to ask who is
	// registered here (attack round A14), nor to move an account to an
	// address nobody here has proved is theirs (attack round A1)
	if email != p.Email && mailEnabled() {
		var taken bool
		if err := db.DB.QueryRowContext(r.Context(), `select exists (select 1 from users where email = $1)`, email).Scan(&taken); err != nil {
			fail(w, http.StatusInternalServerError, "could not change the address")
			return
		}
		code := tongueOfUser(r.Context(), me.UserID)
		if taken {
			l := addressTakenLetter(code, link("/forgot"))
			if err := sendMail(r.Context(), db.DB, "email-taken:"+tokenHash(email)[:16]+":"+time.Now().UTC().Format("2006-01-02"), email, l.Subject, l.Body); err != nil {
				borgo.Log(r).Error("email change: the letter was not written", "err", err)
			}
			wakeWork()
		} else if _, err := newEmailToken(r.Context(), me.UserID, "change", email, verifyLife, func(token string) (string, string) {
			l := changeLetter(code, p.DisplayName, link("/verify/"+token))
			return l.Subject, l.Body
		}); err != nil {
			fail(w, http.StatusInternalServerError, "could not change the address")
			return
		}
		audit(r, Event{Kind: "email.change-asked"})
		borgo.JSON(w, http.StatusOK, p)
		return
	}
	// without mail there is no link to send: the address changes now, not
	// confirmed, as it always did there
	if email != p.Email {
		_, err = db.DB.ExecContext(r.Context(),
			`update users set email = $1, email_verified_at = null where id = $2`, email, me.UserID)
		if isUnique(err, "users_email_key") {
			failField(w, http.StatusConflict, "email", "that email is already registered")
			return
		}
		if err != nil {
			fail(w, http.StatusInternalServerError, "could not change the address")
			return
		}
		// a reset link written to the old address must not outlive it
		if _, err := db.DB.ExecContext(r.Context(), `delete from email_tokens where user_id = $1`, me.UserID); err != nil {
			borgo.Log(r).Error("withdraw tokens", "err", err)
		}
		sendVerification(r.Context(), me.UserID, email, p.DisplayName)
		// the addresses are not written: the log says it changed, the
		// account says to what
		audit(r, Event{Kind: "email.changed"})
	}
	p, _, err = loadProfile(r, me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "changed, but could not be read back")
		return
	}
	borgo.JSON(w, http.StatusOK, p)
}

// ---------------------------------------------------------------------------
// leaving for good

type soleOwner struct {
	WorkspaceID int64
	Slug, Name  string
	Members     int
}

// the workspaces that would be left with nobody holding them
func soleOwnerships(ctx context.Context, q querier, userID int64) ([]soleOwner, error) {
	rows, err := q.QueryContext(ctx,
		`select w.id, w.slug, w.name, (select count(*) from memberships x where x.workspace_id = w.id)
		   from workspaces w join memberships m on m.workspace_id = w.id
		  where m.user_id = $1 and m.role = 'owner'
		    and not exists (select 1 from memberships o
		                     where o.workspace_id = w.id and o.role = 'owner' and o.user_id <> $1)`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []soleOwner
	for rows.Next() {
		var s soleOwner
		if err := rows.Scan(&s.WorkspaceID, &s.Slug, &s.Name, &s.Members); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

var errHoldsWorkspaces = errors.New("holds workspaces")

// An account goes with what is only its own: its sessions, its memberships,
// its reactions, its face, and the workspaces it was alone in. What it said
// in rooms other people still read stays, signed "deleted user": a
// conversation with holes in it is everybody else's loss. A workspace it
// alone owns and others are in is not deleted from under them: errHoldsWorkspaces
// names those, and the owner hands them over or closes them first.
func deleteAccount(ctx context.Context, userID int64) ([]string, error) {
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	// somebody leaving for good is a change of who holds each workspace they
	// are in: it takes the lock that role changes take, on all of them and in
	// one order, so "the other owner is still there" is read after anything
	// the other owner was doing at the same moment. Every workspace, not just
	// the ones owned when this began: a member can be made an owner while it
	// runs
	locked, err := tx.QueryContext(ctx,
		`select w.id from workspaces w join memberships m on m.workspace_id = w.id
		  where m.user_id = $1 order by w.id for update of w`, userID)
	if err != nil {
		return nil, err
	}
	for locked.Next() {
	}
	locked.Close()
	if err := locked.Err(); err != nil {
		return nil, err
	}
	sole, err := soleOwnerships(ctx, tx, userID)
	if err != nil {
		return nil, err
	}
	var held []string
	for _, s := range sole {
		if s.Members > 1 {
			held = append(held, s.Name)
			continue
		}
		// a workspace they are alone in goes with them - unless a legal hold
		// stands in it: what a hold keeps is not lost by its keeper leaving,
		// as it is not by closing the workspace (closeWorkspace). They
		// release the hold, or hand the workspace over, first
		if n, err := holdsStanding(ctx, s.WorkspaceID, 0); err != nil || n > 0 {
			held = append(held, s.Name)
		}
	}
	if len(held) > 0 {
		return held, errHoldsWorkspaces
	}
	var swept []func()
	for _, s := range sole {
		after, err := dropWorkspace(ctx, tx, s.WorkspaceID)
		if err != nil {
			return nil, err
		}
		swept = append(swept, after)
	}
	// the workspaces whose frames show this person, before the rows go
	type place struct {
		id   int64
		slug string
	}
	var places []place
	rows, err := tx.QueryContext(ctx,
		`select w.id, w.slug from workspaces w join memberships m on m.workspace_id = w.id where m.user_id = $1`, userID)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var p place
		if rows.Scan(&p.id, &p.slug) == nil {
			places = append(places, p)
		}
	}
	rows.Close()

	// what they reported stays to be decided, and no longer says who they
	// were; what was reported of theirs stays as any message of theirs does
	if _, err := tx.ExecContext(ctx, `update message_reports set reporter_name = '' where reporter_id = $1`, userID); err != nil {
		return nil, err
	}
	var avatar string
	err = tx.QueryRowContext(ctx,
		`delete from users where id = $1 returning coalesce(avatar, '')`, userID).Scan(&avatar)
	if errors.Is(err, sql.ErrNoRows) {
		// deleted by a request that got here first: gone is what was asked
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	for _, after := range swept {
		after()
	}
	if avatar != "" {
		if err := avatars.Remove(avatar); err != nil {
			borgo.LogContext(ctx).Error("remove avatar", "err", err)
		}
	}
	for _, p := range places {
		presence.leave(p.id, userID)
		workspaceChanged(p.id, p.slug)
	}
	revalidateStats()
	return nil, nil
}

func heldWords(held []string) string {
	return lang.Say("you are the only owner of {workspaces}: make somebody else an owner there, or delete the workspace, and then come back",
		"workspaces", strings.Join(held, ", "))
}

type AccountDeletion struct {
	Password string `json:"password"`
}

//borgo:route POST /api/profile/delete
func deleteOwnAccount(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	if !throttleUser(w, me.UserID, "delete-account", 10, time.Hour, "too many attempts") {
		return
	}
	in, err := borgo.Bind[AccountDeletion](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	_, hash, err := loadProfile(r, me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not delete the account")
		return
	}
	var matches bool
	if !borgo.WithHashSlot(w, r, func() { matches = borgo.DefaultHasher().Verify(in.Password, hash) }) {
		return
	}
	if !matches {
		failField(w, http.StatusForbidden, "password", "that is not your password")
		return
	}
	who := nameOf(r.Context(), me.UserID)
	held, err := deleteAccount(r.Context(), me.UserID)
	if errors.Is(err, errHoldsWorkspaces) {
		fail(w, http.StatusConflict, heldWords(held))
		return
	}
	if err != nil {
		borgo.Log(r).Error("delete account", "err", err)
		fail(w, http.StatusInternalServerError, "could not delete the account")
		return
	}
	audit(r, Event{Kind: "account.deleted", ActorName: who})
	recheckSockets(me.UserID)
	borgo.ClearSession(w)
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// ---------------------------------------------------------------------------
// taking your data with you

type exportedMessage struct {
	Workspace   string     `json:"workspace"`
	Room        string     `json:"room"`
	Kind        string     `json:"kind"`
	Body        string     `json:"body"`
	CreatedAt   time.Time  `json:"createdAt"`
	EditedAt    *time.Time `json:"editedAt,omitempty"`
	Attachments []string   `json:"attachments,omitempty"`
}

type exportedMembership struct {
	Workspace string    `json:"workspace"`
	Address   string    `json:"address"`
	Role      Role      `json:"role"`
	Since     time.Time `json:"since"`
}

// a section of the sidebar, with the rooms in it by name, in order
type exportedSection struct {
	Workspace string   `json:"workspace"`
	Name      string   `json:"name"`
	Collapsed bool     `json:"collapsed"`
	Rooms     []string `json:"rooms"`
}

type exportedDraft struct {
	Workspace string    `json:"workspace"`
	Room      string    `json:"room"`
	InThread  bool      `json:"inThread"`
	Body      string    `json:"body"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type accountExport struct {
	ExportedAt  time.Time            `json:"exportedAt"`
	Profile     Profile              `json:"profile"`
	CreatedAt   time.Time            `json:"createdAt"`
	Memberships []exportedMembership `json:"memberships"`
	Messages    []exportedMessage    `json:"messages"`
	Sections    []exportedSection    `json:"sections"`
	Drafts      []exportedDraft      `json:"drafts"`
	// from 0.8: the tokens they cut for themselves - never the tokens - and
	// the messages they reported, as they wrote the report
	Tokens  []exportedToken  `json:"tokens"`
	Reports []exportedReport `json:"reports"`
	// and their passkeys, by the names they gave them: never a key
	Passkeys []exportedPasskey `json:"passkeys"`
	// what the identity provider said of them: the groups of their last
	// sign-in, and what a workspace's directory holds of them over SCIM
	Directory exportedDirectory `json:"directory"`
}

type exportedToken struct {
	Workspace string     `json:"workspace"`
	Name      string     `json:"name"`
	Scopes    []string   `json:"scopes"`
	CreatedAt time.Time  `json:"createdAt"`
	ExpiresAt time.Time  `json:"expiresAt"`
	LastUsed  *time.Time `json:"lastUsed"`
}

type exportedReport struct {
	Workspace string     `json:"workspace"`
	At        time.Time  `json:"at"`
	Category  string     `json:"category"`
	Reason    string     `json:"reason"`
	Status    string     `json:"status"`
	Removed   bool       `json:"removed"`
	HandledAt *time.Time `json:"handledAt"`
	Note      string     `json:"note"`
}

// exportOwnKeeping adds what 0.8 keeps of a person: their tokens, by name
// and never by what opens anything, and their reports - what they wrote,
// and what was answered; not the message reported, which is its author's
func exportOwnKeeping(ctx context.Context, userID int64, out *accountExport) error {
	out.Tokens, out.Reports = []exportedToken{}, []exportedReport{}
	if err := eachRow(ctx,
		`select w.name, t.name, array_to_string(t.scopes, ','), t.created_at, t.expires_at, t.last_used_at
		   from api_tokens t join workspaces w on w.id = t.workspace_id where t.personal and t.user_id = $1 order by t.id`,
		[]any{userID}, func(rows *sql.Rows) error {
			var t exportedToken
			var scopes string
			if err := rows.Scan(&t.Workspace, &t.Name, &scopes, &t.CreatedAt, &t.ExpiresAt, &t.LastUsed); err != nil {
				return err
			}
			t.Scopes = strings.Split(scopes, ",")
			out.Tokens = append(out.Tokens, t)
			return nil
		}); err != nil {
		return err
	}
	return eachRow(ctx,
		`select w.name, p.created_at, p.category, p.reason, p.status, p.removed, p.handled_at, p.note
		   from message_reports p join workspaces w on w.id = p.workspace_id where p.reporter_id = $1 order by p.id`,
		[]any{userID}, func(rows *sql.Rows) error {
			var p exportedReport
			if err := rows.Scan(&p.Workspace, &p.At, &p.Category, &p.Reason, &p.Status, &p.Removed, &p.HandledAt, &p.Note); err != nil {
				return err
			}
			out.Reports = append(out.Reports, p)
			return nil
		})
}

func download(w http.ResponseWriter, filename string, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="`+filename+`"`)
	w.Header().Set("Cache-Control", "no-store")
	enc := json.NewEncoder(w)
	enc.SetIndent("", "  ")
	if err := enc.Encode(v); err != nil {
		log.Printf("export: %v", err)
	}
}

// everything the server holds that this person wrote or set, as one file
//
//borgo:route GET /api/profile/export
func exportAccount(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	if !throttleUser(w, me.UserID, "export", 6, time.Hour, "that is a lot of exports") {
		return
	}
	const broke = "could not gather your data"
	out := accountExport{ExportedAt: time.Now().UTC(), Memberships: []exportedMembership{}, Messages: []exportedMessage{},
		Sections: []exportedSection{}, Drafts: []exportedDraft{}}
	var err error
	if out.Profile, _, err = loadProfile(r, me.UserID); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if err := db.DB.QueryRowContext(r.Context(), `select created_at from users where id = $1`, me.UserID).Scan(&out.CreatedAt); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	places, err := db.DB.QueryContext(r.Context(),
		`select w.name, w.slug, m.role, m.created_at from memberships m join workspaces w on w.id = m.workspace_id
		  where m.user_id = $1 order by m.created_at`, me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer places.Close()
	for places.Next() {
		var m exportedMembership
		if err := places.Scan(&m.Workspace, &m.Address, &m.Role, &m.Since); err != nil {
			fail(w, http.StatusInternalServerError, broke)
			return
		}
		out.Memberships = append(out.Memberships, m)
	}
	said, err := db.DB.QueryContext(r.Context(),
		`select w.name, c.name, c.kind, m.body, m.created_at, m.edited_at,
		        coalesce((select string_agg(a.filename, chr(10) order by a.created_at) from attachments a where a.message_id = m.id), '')
		   from messages m join channels c on c.id = m.channel_id join workspaces w on w.id = c.workspace_id
		  where m.user_id = $1 and m.deleted_at is null order by m.id`, me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer said.Close()
	for said.Next() {
		var m exportedMessage
		var files string
		if err := said.Scan(&m.Workspace, &m.Room, &m.Kind, &m.Body, &m.CreatedAt, &m.EditedAt, &files); err != nil {
			borgo.Log(r).Error("export account", "err", err)
			fail(w, http.StatusInternalServerError, broke)
			return
		}
		if m.Kind == "dm" {
			m.Room = "a conversation face to face"
		}
		if files != "" {
			m.Attachments = strings.Split(files, "\n")
		}
		out.Messages = append(out.Messages, m)
	}
	if err := exportOwnSidebar(r.Context(), me.UserID, &out); err != nil {
		borgo.Log(r).Error("export account", "err", err)
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if out.Passkeys, err = exportPasskeys(r.Context(), me.UserID); err != nil {
		borgo.Log(r).Error("export account", "err", err)
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if err := exportOwnKeeping(r.Context(), me.UserID, &out); err != nil {
		borgo.Log(r).Error("export account", "err", err)
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if out.Directory, err = exportOwnDirectory(r.Context(), me.UserID); err != nil {
		borgo.Log(r).Error("export account", "err", err)
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	audit(r, Event{Kind: "export.account"})
	download(w, "piazza-"+me.Username+".json", out)
}

// the person's sections and drafts: theirs, and so in their export and in
// nobody else's. A room is named as their messages name it; a room they
// can no longer read is not named at all
func exportOwnSidebar(ctx context.Context, userID int64, out *accountExport) error {
	// what they kept of a room they lost a moment ago, and of a workspace
	// they left, is let go of first: that is done beside the request that took
	// it, and may not have finished
	forgetLost(ctx, userID)
	rows, err := db.DB.QueryContext(ctx,
		`select w.name, s.name, s.collapsed,
		        coalesce((select string_agg(case when c.kind = 'dm' then '-' else c.name end, chr(10) order by r.position, r.channel_id)
		                    from sidebar_rooms r join channels c on c.id = r.channel_id
		                   where r.section_id = s.id and r.user_id = s.user_id), '')
		   from sidebar_sections s join workspaces w on w.id = s.workspace_id
		  where s.user_id = $1 order by w.name, s.position, s.id`, userID)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		s := exportedSection{Rooms: []string{}}
		var rooms string
		if err := rows.Scan(&s.Workspace, &s.Name, &s.Collapsed, &rooms); err != nil {
			return err
		}
		for _, room := range strings.Split(rooms, "\n") {
			switch room {
			case "":
			case "-":
				s.Rooms = append(s.Rooms, "a conversation face to face")
			default:
				s.Rooms = append(s.Rooms, room)
			}
		}
		out.Sections = append(out.Sections, s)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	drafts, err := db.DB.QueryContext(ctx,
		`select w.name, c.name, c.kind, d.thread_root <> 0, d.body, d.updated_at
		   from drafts d join channels c on c.id = d.channel_id join workspaces w on w.id = c.workspace_id
		  where d.user_id = $1 order by d.updated_at`, userID)
	if err != nil {
		return err
	}
	defer drafts.Close()
	for drafts.Next() {
		var d exportedDraft
		var kind string
		if err := drafts.Scan(&d.Workspace, &d.Room, &kind, &d.InThread, &d.Body, &d.UpdatedAt); err != nil {
			return err
		}
		if kind == "dm" {
			d.Room = "a conversation face to face"
		}
		out.Drafts = append(out.Drafts, d)
	}
	return drafts.Err()
}
