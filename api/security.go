package api

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base32"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/sealed"
	"piazza/totp"
)

// A second step at the door, and the browsers that are signed in.

func randomHex(bytes int) string {
	raw := make([]byte, bytes)
	if _, err := rand.Read(raw); err != nil {
		panic(err) // no randomness is no server
	}
	return hex.EncodeToString(raw)
}

// ---------------------------------------------------------------------------
// each browser, seen and closed one at a time

func init() {
	// Asked once per request, before anything reads the session. A cookie
	// issued before its user's line is nobody's, and so is one whose
	// browser was closed from another: the cookie proves who it is, the row
	// says whether it still may.
	borgo.CheckSession(func(r *http.Request, s borgo.SessionInfo) bool {
		var me Me
		if err := json.Unmarshal(s.Data, &me); err != nil || me.UserID == 0 {
			return false
		}
		var line time.Time
		var suspended, known, revoked, unvouched bool
		var seen, began time.Time
		var lifetime, idle sql.NullInt64
		// no row for the user is a deleted account, and a suspended one is
		// nobody's either: both stop on their next request. What the
		// workspaces this person is in ask of their sessions comes with it
		if err := db.DB.QueryRowContext(r.Context(),
			`select u.sessions_valid_from, u.suspended_at is not null,
			        s.id is not null, coalesce(s.revoked_at is not null, false), coalesce(s.last_seen_at, 'epoch'),
			        coalesce(s.created_at, now()), p.lifetime, p.idle, `+lapsed("u")+`
			   from users u left join sessions s on s.id = $2 and s.user_id = u.id `+workspaceSessions+`
			  where u.id = $1`, me.UserID, me.SID).Scan(&line, &suspended, &known, &revoked, &seen, &began, &lifetime, &idle, &unvouched); err != nil {
			return false
		}
		// OIDC_RECHECK: an account the provider has not vouched for lately is
		// nobody's until it does again (api/directory.go)
		if suspended || revoked || unvouched || s.IssuedAt.Before(line) {
			return false
		}
		// SIGNIN=provider: a browser signed in with a password before the
		// door was changed is nobody's, but for the way in kept for the
		// instance admins in .env
		if providerOnly() && !me.SSO && !breakGlass(me.Username) {
			return false
		}
		// how long it may stay signed in counts from when it signed in, which
		// its row remembers past a cookie written again by a change of
		// password; and how long it may sit unused, from when it was last
		// used. A browser that has no row yet was used when it signed in
		held := sessionsOf(lifetime, idle)
		if !known || s.IssuedAt.Before(began) {
			began = s.IssuedAt
		}
		if !known {
			seen = s.IssuedAt
		}
		// a cookie from before sessions were listed carries no id: it is
		// let in as it always was while nothing asks when it was last used,
		// and "sign out everywhere" still ends it
		if me.SID == "" {
			return held.Idle == 0 && !held.Over(began, seen, time.Now())
		}
		if held.Over(began, seen, time.Now()) {
			return false
		}
		if !known {
			// written only for a cookie still on the right side of the line
			// as the row is written: the line may have moved since it was
			// read above, and a row seen after it is listed as signed in
			if _, err := db.DB.ExecContext(r.Context(),
				`insert into sessions (id, user_id, created_at, user_agent, ip)
				 select $1, u.id, $3, $4, $5 from users u where u.id = $2 and u.sessions_valid_from <= $3
				 on conflict (id) do nothing`, me.SID, me.UserID, s.IssuedAt, cutTo(r.UserAgent(), 200), borgo.ClientIP(r)); err != nil {
				borgo.Log(r).Error("session row", "err", err)
			}
		} else if time.Since(seen) > held.SeenEvery() && !automatic(r) {
			// written every few minutes, not on every request; more often
			// under an idle limit, which is counted from it
			if _, err := db.DB.ExecContext(r.Context(),
				`update sessions s set last_seen_at = now(), ip = $2 from users u
				  where s.id = $1 and u.id = s.user_id and u.sessions_valid_from <= $3`, me.SID, borgo.ClientIP(r), s.IssuedAt); err != nil {
				borgo.Log(r).Error("session seen", "err", err)
			}
		}
		return true
	})
}

func cutTo(s string, most int) string {
	s = strings.ToValidUTF8(s, "")
	if len(s) > most {
		s = strings.ToValidUTF8(s[:most], "")
	}
	return s
}

type SessionEntry struct {
	ID        string    `json:"id"`
	Current   bool      `json:"current"`
	CreatedAt time.Time `json:"createdAt"`
	LastSeen  time.Time `json:"lastSeen"`
	UserAgent string    `json:"userAgent"`
	IP        string    `json:"ip"`
}

type SessionList struct {
	Sessions []SessionEntry `json:"sessions"`
}

//borgo:route GET /api/profile/sessions
func listSessions(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	// What could still be signed in: not closed, on the right side of the
	// line, and seen within the life of a cookie. A row is on the right
	// side when it began after the line, or was seen after it: the browser
	// that moved the line - by changing the password, signing the others
	// out, turning the second step on - began before it and is signed in
	// again past it, with the same row, which revokeSessions marks as seen
	// then. Asking only when a row began dropped that browser from its own
	// list whenever it had signed in more than a second before. A row
	// behind the line is never seen again: CheckSession writes last_seen_at
	// only for a cookie the line has not passed.
	rows, err := db.DB.QueryContext(r.Context(),
		`select s.id, s.created_at, s.last_seen_at, s.user_agent, s.ip
		   from sessions s join users u on u.id = s.user_id
		  where s.user_id = $1 and s.revoked_at is null
		    and (s.created_at >= u.sessions_valid_from - interval '1 second' or s.last_seen_at >= u.sessions_valid_from)
		    and s.last_seen_at > now() - $2::interval
		  order by s.last_seen_at desc limit 50`, me.UserID, auth.MaxAge.String())
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not list where you are signed in")
		return
	}
	defer rows.Close()
	out := SessionList{Sessions: []SessionEntry{}}
	for rows.Next() {
		var s SessionEntry
		if err := rows.Scan(&s.ID, &s.CreatedAt, &s.LastSeen, &s.UserAgent, &s.IP); err != nil {
			fail(w, http.StatusInternalServerError, "could not list where you are signed in")
			return
		}
		s.Current = s.ID == me.SID
		out.Sessions = append(out.Sessions, s)
	}
	borgo.JSON(w, http.StatusOK, out)
}

//borgo:route DELETE /api/profile/sessions/{id}
func closeSession(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	id := r.PathValue("id")
	if id == me.SID {
		fail(w, http.StatusBadRequest, "that is this browser: sign out of it from the menu")
		return
	}
	res, err := db.DB.ExecContext(r.Context(),
		`update sessions set revoked_at = now() where id = $1 and user_id = $2 and revoked_at is null`, id, me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not sign that browser out")
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		fail(w, http.StatusNotFound, "no such browser of yours is signed in")
		return
	}
	// its open sockets are asked again who they are, and are nobody
	recheckSockets(me.UserID)
	audit(r, Event{Kind: "session.closed", Target: agentOfSession(r.Context(), id)})
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// ---------------------------------------------------------------------------
// the second step

// what the sign-in learns about the account while the password is checked
type loginProbe struct {
	code   string
	userID int64
	// the account the name led to, second step or not: for the security
	// log, which names whose sign-in failed and never what was typed
	found int64
	// the code that let them in was one kept for a lost phone
	recovery bool
	// a second step is on for the account: a code, or a passkey, is wanted
	wanted bool
	// the account keeps a passkey, which may answer in place of a code
	passkey bool
	// what the authenticator shares, opened. "" when the stored one did
	// not open: then no six digits can be checked, and only a code kept
	// for a lost phone is taken
	secret string
	last   int64
}

type probeKey struct{}

// noted by auth.Lookup, which is the one place the account is read. The
// secret is opened here, for a sign-in and for nothing else that looks an
// account up. One that does not open leaves the second step wanted and
// unanswerable by the app: the door stays shut, it is not left ajar
func noteTwoStep(ctx context.Context, userID int64, stored string, enabled bool, last int64, passkey bool) {
	if p, ok := ctx.Value(probeKey{}).(*loginProbe); ok {
		p.found = userID
	}
	if p, ok := ctx.Value(probeKey{}).(*loginProbe); ok && enabled && stored != "" {
		p.userID, p.wanted, p.last = userID, true, last
		id := strconv.FormatInt(userID, 10)
		p.secret, _ = openOr(sealTOTP, id, id, stored)
	}
	// a passkey is a second step of its own, with or without the app's
	if p, ok := ctx.Value(probeKey{}).(*loginProbe); ok && passkey {
		p.userID, p.wanted, p.passkey = userID, true, true
	}
}

// what a handler wrote, held until it is known whether to send it
type heldResponse struct {
	header http.Header
	status int
	body   bytes.Buffer
}

func (h *heldResponse) Header() http.Header         { return h.header }
func (h *heldResponse) WriteHeader(status int)      { h.status = status }
func (h *heldResponse) Write(b []byte) (int, error) { return h.body.Write(b) }

func (h *heldResponse) send(w http.ResponseWriter) {
	for name, values := range h.header {
		w.Header()[name] = values
	}
	if h.status == 0 {
		h.status = http.StatusOK
	}
	w.WriteHeader(h.status)
	w.Write(h.body.Bytes())
}

// failed sign-ins one account takes in an hour, from all addresses together
const signInsPerAccount = 20

// The password is borgo's to check - its limit, its hash slot, its events.
// What it answers is held: for an account with a second step, a right
// password is not yet a sign-in, and the cookie it earned is sent only with
// the right code. Without one the answer says a code is needed; the session
// borgo wrote goes nowhere.
func login(w http.ResponseWriter, r *http.Request) {
	raw, err := io.ReadAll(io.LimitReader(r.Body, 64<<10))
	if err != nil {
		fail(w, http.StatusBadRequest, "could not read the form")
		return
	}
	var form struct {
		Username string `json:"username"`
		Code     string `json:"code"`
	}
	_ = json.Unmarshal(raw, &form)
	// what one account may be guessed at, from every address together: the
	// limits per address (api/limit.go, borgo's) say nothing to a guesser
	// who has many, or forges X-Forwarded-For past a proxy that believes it
	// (I5 of the attack round). Counted by the name typed, whether or not
	// an account answers to it, so that the refusal says nothing about
	// which names exist; given back when the password was not wrong
	account := ""
	if name := strings.ToLower(strings.TrimSpace(form.Username)); name != "" && len(name) <= 320 {
		account = "signin-account|name|" + name
		if !throttle(w, account, signInsPerAccount, time.Hour, "too many failed sign-ins for this account") {
			return
		}
	}
	probe := &loginProbe{code: strings.TrimSpace(form.Code)}
	inner := r.WithContext(context.WithValue(r.Context(), probeKey{}, probe))
	inner.Body = io.NopCloser(bytes.NewReader(raw))
	held := &heldResponse{header: http.Header{}}
	auth.LoginHandler(held, inner)
	signedIn := held.status == 0 || held.status == http.StatusOK
	if held.status == http.StatusUnauthorized {
		failedSignIn(r, probe, form.Username)
	} else if account != "" {
		limits.Forgive(r.Context(), account)
	}
	// SIGNIN=provider: the password is checked all the same, so that a wrong
	// one and a right one cost the same and are answered in the same words.
	// Only an account INSTANCE_ADMINS names is let past, and noteSession
	// writes it in the admin log once the sign-in is whole
	if providerOnly() && held.status != http.StatusTooManyRequests && held.status != http.StatusServiceUnavailable {
		var me Me
		if !signedIn || json.Unmarshal(held.body.Bytes(), &me) != nil || !breakGlass(me.Username) {
			if signedIn {
				// a right password, on a server where it opens nothing: a wrong
				// one was written above, by failedSignIn
				audit(r, Event{Kind: "signin.password", Failed: true, Reason: "provider only", Nobody: true, Subject: probe.found})
			}
			fail(w, http.StatusForbidden, providerOnlyWords)
			return
		}
	}
	if !signedIn || !probe.wanted {
		if signedIn {
			noteSession(r, held)
			audit(r, Event{Kind: "signin.password", Actor: probe.found})
		}
		held.send(w)
		return
	}
	if probe.code == "" {
		// the password was right and the code is still to come: a step, not
		// yet a sign-in, and not a failure. An account with passkeys is
		// handed the challenge for one of them, which only a right password
		// earns; the answer goes to /api/login/passkey
		wanted := SecondStepWanted{Error: codeWanted, Field: "code"}
		if probe.passkey {
			wanted.Error = passkeyOrCodeWanted
			wanted.Passkey = secondStepPasskey(r.Context(), probe.userID, "password")
		}
		w.Header().Set("Cache-Control", "no-store")
		borgo.JSON(w, http.StatusUnauthorized, wanted)
		return
	}
	// six digits are a million guesses: a handful per account, then a wait
	// counted whatever RATE_LIMITS says: that switch is for an instance that
	// trusts its people's pace, and this is what stands between a stolen
	// password and the account
	if ok, wait := limits.allow("second-step|user|"+strconv.FormatInt(probe.userID, 10), 6, 5*time.Minute); !ok {
		audit(r, Event{Kind: "signin.second-step", Failed: true, Reason: "too many codes", Nobody: true, Subject: probe.userID})
		w.Header().Set("Retry-After", strconv.Itoa(int(wait/time.Second)+1))
		fail(w, http.StatusTooManyRequests, "too many codes tried: wait a few minutes")
		return
	}
	if codesHeldBack(w, r, probe.userID, "password") {
		return
	}
	if !secondStep(r.Context(), probe) {
		audit(r, Event{Kind: "signin.second-step", Failed: true, Reason: "wrong code", Nobody: true, Subject: probe.userID})
		codeMissed(r, probe.userID)
		refuse(w, http.StatusUnauthorized, ErrorBody{Error: "that code is not right, or was already used", Field: "code"})
		return
	}
	codeRight(r.Context(), probe.userID)
	noteSession(r, held)
	signedInWithCode(r, probe, "password")
	held.send(w)
}

const (
	codeWanted          = "enter the code your authenticator shows"
	passkeyOrCodeWanted = "use your passkey, or enter a code"
)

// failedSignIn writes down a password that did not open an account. Whose
// account it was is said when there is one; what was typed is never kept - a
// password typed into the name's field is the commonest slip there is - and
// a name that matches nobody is written as nobody.
func failedSignIn(r *http.Request, probe *loginProbe, typed string) {
	e := Event{Kind: "signin.password", Failed: true, Nobody: true, Subject: probe.found, Reason: "wrong password"}
	if probe.found == 0 {
		// no account answers to it, or a suspended one does: Lookup reads
		// only the ones that may sign in
		var id int64
		err := db.DB.QueryRowContext(r.Context(),
			`select id from users where (username = $1 or email = $1) and suspended_at is not null`,
			strings.ToLower(strings.TrimSpace(typed))).Scan(&id)
		if err == nil {
			e.Subject, e.Reason = id, "suspended"
		} else {
			e.Reason = "no such account"
		}
	}
	audit(r, e)
}

// signedInWithCode writes down a sign-in that the second step finished, and
// the recovery code it spent if it was one
func signedInWithCode(r *http.Request, probe *loginProbe, after string) {
	audit(r, Event{Kind: "signin.second-step", Actor: probe.userID, Target: after})
	if probe.recovery {
		audit(r, Event{Kind: "recovery.used", Actor: probe.userID})
	}
}

// the browser that just signed in is written down as it is now, with what
// it says it is: later requests only say it was seen
func noteSession(r *http.Request, held *heldResponse) {
	var me Me
	if json.Unmarshal(held.body.Bytes(), &me) != nil || me.SID == "" {
		return
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`insert into sessions (id, user_id, user_agent, ip) values ($1, $2, $3, $4) on conflict (id) do nothing`,
		me.SID, me.UserID, cutTo(r.UserAgent(), 200), borgo.ClientIP(r)); err != nil {
		borgo.Log(r).Error("session row", "err", err)
	}
	// the way in kept for the day the provider is down is used rarely, and
	// whoever runs the server reads of each time it is
	if providerOnly() {
		borgo.Log(r).Warn(fmt.Sprintf("sign-in: @%s signed in with a password, past SIGNIN=provider", me.Username))
		if _, err := db.DB.ExecContext(context.WithoutCancel(r.Context()),
			`insert into admin_actions (admin_id, admin_name, action, target) values ($1, $2, $3, '')`,
			me.UserID, "@"+me.Username, "signed in with a password, past SIGNIN=provider"); err != nil {
			borgo.Log(r).Error("admin log: a sign-in past SIGNIN=provider was not recorded", "err", err)
		}
	}
}

func secondStep(ctx context.Context, p *loginProbe) bool {
	// with no secret to check against no six digits are right, and the
	// check is not asked about an empty one. What is left is below: a code
	// kept for a lost phone, which never depended on the secret
	if p.secret != "" {
		if counter, ok := totp.Verify(p.secret, p.code, time.Now(), p.last); ok {
			// kept only if it is still ahead: two requests with one code, one wins
			res, err := db.DB.ExecContext(ctx, `update users set totp_last = $1 where id = $2 and totp_last < $1`, counter, p.userID)
			if err != nil {
				return false
			}
			n, _ := res.RowsAffected()
			return n == 1
		}
	}
	// not six digits from the app: one of the codes kept for a lost phone
	res, err := db.DB.ExecContext(ctx, `delete from recovery_codes where user_id = $1 and hash = $2`, p.userID, recoveryHash(p.code))
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	p.recovery = n == 1
	return n == 1
}

func recoveryHash(code string) string {
	normal := strings.ToUpper(strings.NewReplacer("-", "", " ", "").Replace(strings.TrimSpace(code)))
	sum := sha256.Sum256([]byte(normal))
	return hex.EncodeToString(sum[:])
}

func newRecoveryCodes() []string {
	codes := make([]string, 10)
	for i := range codes {
		raw := make([]byte, 10)
		if _, err := rand.Read(raw); err != nil {
			panic(err)
		}
		s := base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(raw)
		codes[i] = s[:4] + "-" + s[4:8] + "-" + s[8:12] + "-" + s[12:16]
	}
	return codes
}

type TwoStepBegin struct {
	// the letters to type into an app that cannot follow the link
	Secret string `json:"secret"`
	URI    string `json:"uri"`
}

// what setting a second step up begins with: the password, or for an
// account the provider made, a sign-in of the last ten minutes (confirmed).
// A browser left open, or a stolen cookie, does not put a step of its own
// in front of the owner
type TwoStepStart struct {
	Password string `json:"password"`
}

type TwoStepCode struct {
	Code string `json:"code"`
}

type RecoveryCodes struct {
	Codes []string `json:"codes"`
}

type TwoStepOff struct {
	Password string `json:"password"`
}

//borgo:route POST /api/profile/two-step/begin
func beginTwoStep(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	if !throttleUser(w, me.UserID, "two-step", 20, time.Hour, "too many attempts") {
		return
	}
	in, err := borgo.Bind[TwoStepStart](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if !confirmed(w, r, me, in.Password, "twostep.on") {
		return
	}
	secret, err := totp.NewSecret()
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not begin")
		return
	}
	// what is kept is sealed for this account, and opens for no other
	kept, err := sealed.Seal(sealFor(sealTOTP, me.UserID), secret)
	if err != nil {
		borgo.Log(r).Error(fmt.Sprintf("two-step: the secret of user %d was not sealed, and not kept", me.UserID), "err", err)
		fail(w, http.StatusInternalServerError, "could not begin")
		return
	}
	var email string
	// a secret is written only while none is in use: turning it off comes first
	err = db.DB.QueryRowContext(r.Context(),
		`update users set totp_secret = $1 where id = $2 and totp_enabled_at is null returning email`, kept, me.UserID).Scan(&email)
	if err != nil {
		fail(w, http.StatusConflict, "a second step is already on: turn it off to set another")
		return
	}
	borgo.JSON(w, http.StatusOK, TwoStepBegin{Secret: secret, URI: totp.URI("piazza", email, secret)})
}

//borgo:route POST /api/profile/two-step/confirm
func confirmTwoStep(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	if !throttleUser(w, me.UserID, "two-step", 20, time.Hour, "too many attempts") {
		return
	}
	in, err := borgo.Bind[TwoStepCode](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	var kept string
	if err := db.DB.QueryRowContext(r.Context(),
		`select coalesce(totp_secret, '') from users where id = $1 and totp_enabled_at is null`, me.UserID).Scan(&kept); err != nil || kept == "" {
		fail(w, http.StatusConflict, "begin first: there is no secret waiting to be confirmed")
		return
	}
	id := strconv.FormatInt(me.UserID, 10)
	secret, ok := openOr(sealTOTP, id, id, kept)
	if !ok || secret == "" {
		fail(w, http.StatusConflict, "begin again: the secret that was waiting can no longer be read")
		return
	}
	// the app shows the right digits before it is trusted with the door
	counter, ok := totp.Verify(secret, in.Code, time.Now(), 0)
	if !ok {
		failField(w, http.StatusBadRequest, "code", "that is not the code the app shows for this secret")
		return
	}
	codes := newRecoveryCodes()
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not turn it on")
		return
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(r.Context(),
		`update users set totp_enabled_at = now(), totp_last = $1 where id = $2 and totp_enabled_at is null and totp_secret = $3`, counter, me.UserID, kept)
	if err == nil {
		if n, _ := res.RowsAffected(); n != 1 {
			fail(w, http.StatusConflict, "it was turned on from somewhere else in the meantime")
			return
		}
		_, err = tx.ExecContext(r.Context(), `delete from recovery_codes where user_id = $1`, me.UserID)
	}
	for _, code := range codes {
		if err == nil {
			_, err = tx.ExecContext(r.Context(), `insert into recovery_codes (user_id, hash) values ($1, $2)`, me.UserID, recoveryHash(code))
		}
	}
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, "could not turn it on")
		return
	}
	// every other browser signed in with the password alone is signed out
	if err := revokeSessions(w, r, me, ""); err != nil {
		borgo.Log(r).Error("two-step: other sessions were not closed", "err", err)
	}
	audit(r, Event{Kind: "twostep.on"})
	// and the owner is told, with the way back for one who did not do it
	sendRescue(r.Context(), me.UserID)
	borgo.JSON(w, http.StatusOK, RecoveryCodes{Codes: codes})
}

//borgo:route POST /api/profile/two-step/off
func offTwoStep(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	if !throttleUser(w, me.UserID, "password", 10, time.Hour, "too many attempts") {
		return
	}
	in, err := borgo.Bind[TwoStepOff](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	_, hash, err := loadProfile(r, me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not turn it off")
		return
	}
	var matches bool
	if !borgo.WithHashSlot(w, r, func() { matches = borgo.DefaultHasher().Verify(in.Password, hash) }) {
		return
	}
	if !matches {
		audit(r, Event{Kind: "twostep.off", Failed: true, Reason: "wrong password"})
		failField(w, http.StatusForbidden, "password", "that is not your password")
		return
	}
	if err := clearTwoStep(r.Context(), me.UserID, false); err != nil {
		fail(w, http.StatusInternalServerError, "could not turn it off")
		return
	}
	// where REQUIRE_TWO_STEP asks this account for one, its open sockets are
	// asked again who may hold them, and hold nothing until it is back on
	recheckSockets(me.UserID)
	audit(r, Event{Kind: "twostep.off"})
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// clearTwoStep turns the app's code off. The codes for a lost device go
// with it, unless a passkey is still a second step that needs them;
// everything, passkeys too, is for an instance admin helping somebody who
// lost every device they had.
func clearTwoStep(ctx context.Context, userID int64, everything bool) error {
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `update users set totp_secret = null, totp_enabled_at = null, totp_last = 0 where id = $1`, userID); err != nil {
		return err
	}
	if everything {
		if _, err := tx.ExecContext(ctx, `delete from passkeys where user_id = $1`, userID); err != nil {
			return err
		}
	}
	if _, err := tx.ExecContext(ctx,
		`delete from recovery_codes where user_id = $1 and not exists (select 1 from passkeys where user_id = $1)`, userID); err != nil {
		return err
	}
	return tx.Commit()
}

// For whoever lost the phone and the codes with it: an instance admin takes
// the second step off - the app's code and every passkey - and the password
// is the door again.
//
//borgo:route POST /api/admin/users/{user}/two-step-off
func adminOffTwoStep(w http.ResponseWriter, r *http.Request) {
	id, ok := adminTarget(w, r)
	if !ok || !adminActing(w, r, id) {
		return
	}
	if err := clearTwoStep(r.Context(), id, true); err != nil {
		fail(w, http.StatusInternalServerError, "could not turn it off")
		return
	}
	recheckSockets(id)
	record(r, "two-step-off", nameOf(r.Context(), id))
	audit(r, Event{Kind: "twostep.off", Subject: id})
	tellAccount(r, id, "took your second step at sign-in off, and every passkey: your password alone signs you in until you set it up again")
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}
