package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/lang"
	"piazza/policy"
)

type User struct {
	ID          int64
	Email       string
	Username    string
	DisplayName string
	Hash        string
	Language    string
}

// what the signed cookie carries. Deliberately NOT the role: roles are
// per-workspace and revocable, and a role in a cookie survives the demotion
// that revoked it
type Me struct {
	UserID      int64  `json:"userId"`
	Username    string `json:"username"`
	DisplayName string `json:"displayName"`
	// which browser this is, among the ones its person is signed in with:
	// random, minted at sign-in, and the key of its row in sessions
	SID string `json:"sid,omitempty"`
	// the language chosen in settings, for the pages to be rendered in; "" follows the browser
	Lang string `json:"lang,omitempty"`
	// a script speaking with a token, not a person in a browser. Set by the
	// token middleware alone: nothing that signs a cookie sets it
	Script bool `json:"script,omitempty"`
	// the token is a person's own, not a bot's: set as Script is
	Personal bool `json:"personal,omitempty"`
	// this browser was signed in by the identity provider, not by a password:
	// where SSO_SECOND_STEP is "provider", the second step was the provider's
	// to ask and REQUIRE_TWO_STEP is not asked of it again here
	SSO bool `json:"sso,omitempty"`
	// a visitor of the demo (api/demo.go): what they may call is
	// api/demoroutes.go. Set by "Try the demo" alone
	Demo bool `json:"demo,omitempty"`
}

var auth = borgo.Auth[User]{
	Lookup: func(ctx context.Context, username string) (User, string, error) {
		var u User
		var secret string
		var twoStep, passkey bool
		var last int64
		err := db.DB.QueryRowContext(ctx,
			// by the name or by the address, whichever the person remembers. A
			// suspended account has no row here, so it reads as a wrong password
			`select id, email, username, display_name, hash, coalesce(totp_secret, ''), totp_enabled_at is not null, totp_last, language,
			        exists (select 1 from passkeys p where p.user_id = users.id)
			   from users
			  where (username = $1 or email = $1) and suspended_at is null and demo = ''`,
			strings.ToLower(strings.TrimSpace(username)),
		).Scan(&u.ID, &u.Email, &u.Username, &u.DisplayName, &u.Hash, &secret, &twoStep, &last, &u.Language, &passkey)
		if err != nil {
			return User{}, "", err
		}
		// for the sign-in that is asking: whether a code will be wanted
		noteTwoStep(ctx, u.ID, secret, twoStep, last, passkey)
		return u, u.Hash, nil
	},
	Principal: func(u User) any {
		return Me{UserID: u.ID, Username: u.Username, DisplayName: u.DisplayName, SID: randomHex(16), Lang: u.Language}
	},
	// SESSION_LIFETIME: the cookie's own life. CheckSession holds a browser
	// to it besides, and to what is shorter - an idle limit, a workspace's
	MaxAge: instance.sessions.Lifetime,
	// the failed sign-ins of an address, BORGO_LOGIN_ATTEMPTS a minute, are
	// counted where every piazza on the database reads them, and outlive a
	// restart (api/limit.go)
	LimitStore: limits,
	// a sign-out ends the session on the server too (signedOut, below)
	OnLogout: signedOut,
}

type SignUp struct {
	borgo.Credentials
	Email       string `json:"email"`
	DisplayName string `json:"displayName"`
	// the invite link that brought them here, when there is one: where
	// SIGNUPS is "invite" it is what lets the account be created
	Invite string `json:"invite"`
	// the language the browser asked the sign-up page for, when piazza
	// speaks it: what the account's letters are written in until its
	// person chooses one in settings
	Language string `json:"language"`
	// the language they chose in the header of the pages before signing up
	// (api/tongue.go): the account starts with it as its own setting
	Chosen string `json:"chosen"`
}

// asked by borgo.Signup before the password is hashed, so a refused form
// costs no PBKDF2; each refusal names the field the form points at
func (f SignUp) Validate() error {
	email := strings.ToLower(strings.TrimSpace(f.Email))
	username := strings.ToLower(strings.TrimSpace(f.Username))
	display := strings.TrimSpace(f.DisplayName)
	// SIGNIN=provider: an account is made by signing in through the
	// provider, and a password makes none - the first of an empty server
	// included, which the provider makes as well
	if providerOnly() {
		return borgo.Refuse(http.StatusForbidden, ErrorBody{Error: providerOnlyWords})
	}
	switch {
	case !emailRe.MatchString(email) || len(email) > 254:
		return borgo.Refuse(http.StatusBadRequest, ErrorBody{Error: "that does not look like an email address", Field: "email"})
	case !domainAllowed(email):
		return borgo.Refuse(http.StatusForbidden, ErrorBody{Error: lang.Say("accounts here are for addresses at {domains}", "domains", strings.Join(domainList(), ", ")), Field: "email"})
	case !usernameRe.MatchString(username):
		return borgo.Refuse(http.StatusBadRequest, ErrorBody{Error: "2-31 characters: lowercase letters, digits, dot, dash, underscore", Field: "username"})
	case display == "" || len(display) > 60:
		return borgo.Refuse(http.StatusBadRequest, ErrorBody{Error: "a display name is required, up to 60 characters", Field: "displayName"})
	}
	if why := policy.Refusal(f.Password, instance.passwordMin, username, email); why != "" {
		return borgo.Refuse(http.StatusBadRequest, ErrorBody{Error: why, Field: "password"})
	}
	return nil
}

var (
	emailRe    = regexp.MustCompile(`^[^@\s]+@[^@\s.]+\.[^@\s]+$`)
	usernameRe = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{1,30}$`)
)

// borgo.Signup over the app's own form: the session, the 201, the shed
// under a flood of hashes are borgo's; what is the app's is the store
func register(ctx context.Context, in SignUp, hash string) (User, error) {
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		return User{}, err
	}
	defer tx.Rollback()
	invited, err := maySignUp(ctx, tx, in.Invite)
	if err != nil {
		return User{}, err
	}
	var user User
	// the first account of an instance is whoever installed it: its admin
	err = tx.QueryRowContext(ctx,
		`insert into users (email, username, display_name, hash, instance_admin, browser_language, language)
		 values ($1, $2, $3, $4, not exists (select 1 from users where demo = ''), $5, $6)
		 returning id, email, username, display_name, language`,
		strings.ToLower(strings.TrimSpace(in.Email)), strings.ToLower(strings.TrimSpace(in.Username)), strings.TrimSpace(in.DisplayName), hash, spokenOrNone(in.Language), spokenOrNone(in.Chosen),
	).Scan(&user.ID, &user.Email, &user.Username, &user.DisplayName, &user.Language)
	switch {
	case isUnique(err, "users_email_key"):
		// the owner of the address is told; the form is answered in words
		// that do not say whether it was the address (attack round A14)
		tellAddressTaken(ctx, in.Email)
		return User{}, borgo.Refuse(http.StatusConflict, ErrorBody{Error: signupRefused, Field: "email"})
	case isUnique(err, "users_username_key"):
		return User{}, borgo.Refuse(http.StatusConflict, ErrorBody{Error: "that username is taken", Field: "username"})
	case err != nil:
		return User{}, err
	}
	if invited != "" {
		if _, err := tx.ExecContext(ctx, `update invites set claimed_by = case when max_uses = 1 then $2::bigint end, accounts = accounts + 1 where token = $1`, invited, user.ID); err != nil {
			return User{}, err
		}
	}
	if err := tx.Commit(); err != nil {
		return User{}, err
	}
	// the about page counts these: the copy everyone shares stops being
	// true the moment this row lands
	if err := borgo.RevalidateTag("stats"); err != nil {
		borgo.LogContext(ctx).Error("revalidate stats", "err", err)
	}
	sendVerification(ctx, user.ID, user.Email, user.DisplayName)
	return user, nil
}

// SIGNUPS, asked after the form was found well-formed and the password
// hashed: borgo.Signup calls register last. An empty instance always lets its
// first account in, or a closed one could never be opened.
//
// Where an invite is what lets the account in, its token comes back locked
// for the caller to claim in the same transaction: one link, one account. A
// second signup racing the first waits on the row and finds it claimed.
func maySignUp(ctx context.Context, tx *sql.Tx, invite string) (string, error) {
	if live().signups == "open" || instanceEmpty(ctx) {
		return "", nil
	}
	if live().signups == "invite" {
		// a link for many starts no more accounts than it lets people in,
		// and belongs to none of them
		var token string
		secret, hash := inviteKeys(invite)
		err := tx.QueryRowContext(ctx,
			`select i.token from invites i
			  where `+inviteIs+` and i.claimed_by is null and i.accounts < i.max_uses and `+inviteAlive+`
			    for update of i`,
			secret, hash).Scan(&token)
		if err == nil {
			return token, nil
		}
		return "", borgo.Refuse(http.StatusForbidden, ErrorBody{Error: "accounts here are created from an invite link: ask somebody inside for one"})
	}
	return "", borgo.Refuse(http.StatusForbidden, ErrorBody{Error: "this server is not taking new accounts"})
}

//borgo:route GET /api/me
func currentUser(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		borgo.JSON(w, http.StatusUnauthorized, ErrorBody{Error: "unauthenticated"})
		return
	}
	borgo.JSON(w, http.StatusOK, me)
}

func init() {
	borgo.Handle("POST /api/signup", borgo.Signup(&auth, register))
	borgo.Handle("POST /api/login", login)
	borgo.Handle("POST /api/logout", logout)
}

// borgo's own, with a line in the security log for whoever was signed in.
// The session is ended on the server by auth.OnLogout, which borgo calls
// before it clears the cookie
func logout(w http.ResponseWriter, r *http.Request) {
	if me, ok := borgo.GetSession[Me](r); ok {
		audit(r, Event{Kind: "signout"})
		// the door they see next is in the language they chose for their account
		if me.Lang != "" {
			rememberLanguage(w, r, me.Lang)
		}
	}
	auth.LogoutHandler(w, r)
}

// signedOut is auth.OnLogout: a browser that signs out is signed out on the
// server, not only in the browser - a copy of its cookie taken before opens
// nothing after (CheckSession reads the row), its sockets are closed now,
// and it is told nothing more about anybody. When the row cannot be
// written the sign-out has not happened: borgo answers 503 and keeps the
// cookie, and the browser asks again.
func signedOut(r *http.Request, s borgo.SessionInfo) error {
	var me Me
	if json.Unmarshal(s.Data, &me) != nil {
		// a cookie piazza signed always holds a Me: there is nothing to end
		return nil
	}
	forgetPushOf(r.Context(), me)
	return endSession(r.Context(), me)
}

// endSession closes one browser's session where it is kept: its row, and
// the sockets it holds open
func endSession(ctx context.Context, me Me) error {
	if me.SID == "" {
		return nil
	}
	if _, err := db.DB.ExecContext(ctx,
		// a browser that never had its row written gets one, closed: the
		// next request of a copy would otherwise write it open
		`insert into sessions (id, user_id, revoked_at) values ($1, $2, now())
		 on conflict (id) do update set revoked_at = coalesce(sessions.revoked_at, now()) where sessions.user_id = $2`, me.SID, me.UserID); err != nil {
		return fmt.Errorf("sign out: the session row: %w", err)
	}
	borgo.Disconnect(func(held Me, _ []string) bool { return held.UserID == me.UserID && held.SID == me.SID })
	return nil
}

const signupRefused = "no account could be made with that address: if it is yours, sign in, or ask for a new password"

// tellAddressTaken writes to an address that has an account, that somebody
// tried to make another with it: once a day at most
func tellAddressTaken(ctx context.Context, address string) {
	address = strings.ToLower(strings.TrimSpace(address))
	if !mailEnabled() {
		return
	}
	var code string
	db.DB.QueryRowContext(ctx, `select `+tongueOf("users")+` from users where email = $1`, address).Scan(&code)
	l := addressTakenLetter(code, link("/forgot"))
	if err := sendMail(ctx, db.DB, "email-taken:"+tokenHash(address)[:16]+":"+time.Now().UTC().Format("2006-01-02"), address, l.Subject, l.Body); err != nil {
		borgo.LogContext(ctx).Error("signup: the letter to the address's owner was not written", "err", err)
		return
	}
	wakeWork()
}

func isUnique(err error, constraint string) bool {
	return err != nil && strings.Contains(err.Error(), constraint)
}
