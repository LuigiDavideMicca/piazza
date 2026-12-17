package api

import (
	"context"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/secondstep"
)

// What an instance decides about the second step, kept: REQUIRE_TWO_STEP
// holds an account that owes one at the door until it has set it up, and
// SSO_SECOND_STEP says whose step it is for somebody the identity provider
// signed in. The deciding is in piazza/secondstep, where it needs no
// database to be tested; what is here asks the database and answers.

const secondStepOwed = "this server asks for a second step at sign-in: set yours up to go on"

// secondStepPending says whether whoever is signed in is held until a second
// step is set up. Read per request, like a role and for the same reason: an
// admin made today is asked today, and a step turned off is owed again.
func secondStepPending(ctx context.Context, me Me) bool {
	// a person's own token is the person, and owes what they owe: only a
	// bot's is a script with no phone. Which door the person came through
	// is not in a token; it is read below, from whether the account has a
	// password at all
	who := secondstep.Account{ThroughProvider: me.SSO, Script: me.Script && !me.Personal}
	// the database is asked only where its answer could be yes: with the
	// policy off, or for the provider's people where the step is the
	// provider's, nothing is read
	who.Admin = true
	if !secondstep.MustEnrol(instance.requireTwoStep, instance.ssoSecondStep, who) {
		return false
	}
	var username string
	var providerOnly bool
	if err := db.DB.QueryRowContext(ctx,
		`select totp_enabled_at is not null or exists (select 1 from passkeys p where p.user_id = users.id), instance_admin, username,
		        hash = '!' and exists (select 1 from user_identities i where i.user_id = users.id)
		   from users where id = $1`, me.UserID,
	).Scan(&who.Enrolled, &who.Admin, &username, &providerOnly); err != nil {
		// a database that does not answer opens no door
		return true
	}
	who.Admin = who.Admin || instance.admins[username]
	// a person's token, of an account that has no password and signs in
	// through the provider alone: the provider's people, as in a browser
	if me.Personal && providerOnly {
		who.ThroughProvider = true
	}
	return secondstep.MustEnrol(instance.requireTwoStep, instance.ssoSecondStep, who)
}

// secondStepGate is the first thing the api's middleware asks, after a token
// was turned into its bot. It returns false having already answered 403: for
// an account that owes a second step, to everything but setting it up,
// reading who it is, and leaving.
func secondStepGate(w http.ResponseWriter, r *http.Request) bool {
	if instance.requireTwoStep == secondstep.Off || secondstep.Open(r.Method, r.URL.Path) {
		return true
	}
	me, ok := borgo.GetSession[Me](r)
	if !ok || !secondStepPending(r.Context(), me) {
		return true
	}
	fail(w, http.StatusForbidden, secondStepOwed)
	return false
}

// SecondStepPending is the render service's question before a page that
// needs somebody signed in: is this account to be taken to set its second
// step up instead. throughProvider is what the session says of how this
// browser was signed in.
//
//borgo:export
func SecondStepPending(ctx context.Context, userID int64, throughProvider bool) (bool, error) {
	return secondStepPending(ctx, Me{UserID: userID, SSO: throughProvider}), nil
}

// ---------------------------------------------------------------------------
// piazza's own code, asked after the identity provider

// What the password sign-in learns of an account's second step, learned the
// same way: auth.Lookup is the one place the secret is read, and it notes
// what it found for whoever is listening. No secret means no second step.
func twoStepOf(ctx context.Context, username string) (*loginProbe, error) {
	probe := &loginProbe{}
	_, _, err := auth.Lookup(context.WithValue(ctx, probeKey{}, probe), username)
	return probe, err
}

const (
	ssoStepCookie = "piazza_sso_step"
	ssoStepWait   = 5 * time.Minute
)

// somebody the provider vouched for, who has not yet shown piazza's code:
// who they will be, and where they were going
type ssoWaiter struct {
	me   Me
	next string
	// the provider's session they signed in with, "" for none
	providerSession string
	until           time.Time
}

// Held in this process, like the attempt limits and for as long: five
// minutes, and a restart sends whoever was between the two steps back to
// the provider. The browser holds only a random name for its place here.
var ssoWaiting = struct {
	sync.Mutex
	byToken map[string]ssoWaiter
}{byToken: map[string]ssoWaiter{}}

func ssoWait(me Me, next, providerSession string) string {
	token := randomHex(24)
	now := time.Now()
	ssoWaiting.Lock()
	defer ssoWaiting.Unlock()
	for t, w := range ssoWaiting.byToken {
		if now.After(w.until) {
			delete(ssoWaiting.byToken, t)
		}
	}
	ssoWaiting.byToken[token] = ssoWaiter{me: me, next: next, providerSession: providerSession, until: now.Add(ssoStepWait)}
	return token
}

// forgetWaiting drops the sign-ins held for the second step that the
// provider has since signed out (api/backchannel.go)
func forgetWaiting(gone func(ssoWaiter) bool) {
	ssoWaiting.Lock()
	defer ssoWaiting.Unlock()
	for t, w := range ssoWaiting.byToken {
		if gone(w) {
			delete(ssoWaiting.byToken, t)
		}
	}
}

func ssoWaiterOf(token string) (ssoWaiter, bool) {
	ssoWaiting.Lock()
	defer ssoWaiting.Unlock()
	w, ok := ssoWaiting.byToken[token]
	if !ok || time.Now().After(w.until) {
		delete(ssoWaiting.byToken, token)
		return ssoWaiter{}, false
	}
	return w, true
}

// true for the one request that takes the place: two with one code, one signs in
func ssoWaitOver(token string) bool {
	ssoWaiting.Lock()
	defer ssoWaiting.Unlock()
	_, ok := ssoWaiting.byToken[token]
	delete(ssoWaiting.byToken, token)
	return ok
}

// the cookie lives where the page that asks for the code is, and its
// action hands it on with the code
func ssoStepSet(w http.ResponseWriter, token string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name: ssoStepCookie, Value: token, Path: "/login", MaxAge: maxAge,
		HttpOnly: true, SameSite: http.SameSiteLaxMode, Secure: strings.HasPrefix(instance.publicURL, "https://"),
	})
}

// ssoHeld is asked by the callback once the provider has said who somebody
// is. Where the second step is piazza's and this account has one, nobody is
// signed in yet: it returns true having sent the browser to be asked for the
// code. An error is the account not being readable, and signs nobody in.
func ssoHeld(w http.ResponseWriter, r *http.Request, me Me, next, providerSession string) (bool, error) {
	held, err := ssoHold(w, r, me, next, providerSession)
	if held {
		http.Redirect(w, r, "/login/code", http.StatusSeeOther)
	}
	return held, err
}

// ssoHold is ssoHeld for whichever provider: it holds the sign-in and sets
// the cookie that names it, and the caller sends the browser to /login/code
// - by a redirect, or by saying so to the page that asked (api/ldap.go)
func ssoHold(w http.ResponseWriter, r *http.Request, me Me, next, providerSession string) (bool, error) {
	if instance.ssoSecondStep != secondstep.Piazza {
		return false, nil
	}
	probe, err := twoStepOf(r.Context(), me.Username)
	if err != nil {
		return false, err
	}
	// wanted, not "has a secret that opened": a secret that no longer opens
	// leaves the step wanted and answerable by a recovery code only - the
	// door stays shut, as after a password
	if !secondstep.AsksAfterProvider(instance.ssoSecondStep, probe.wanted) {
		return false, nil
	}
	ssoStepSet(w, ssoWait(me, next, providerSession), int(ssoStepWait/time.Second))
	return true, nil
}

// the session of somebody the provider signed in, and its row among the
// browsers they are signed in with. providerSession is the provider's
// session it came from, which a back-channel logout names: "" for none
func ssoSignIn(w http.ResponseWriter, r *http.Request, me Me, providerSession string) error {
	me.SID = randomHex(16)
	me.SSO = true
	if err := borgo.SetSession(w, me, auth.MaxAge); err != nil {
		return err
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`insert into sessions (id, user_id, user_agent, ip, provider_session) values ($1, $2, $3, $4, nullif($5, '')) on conflict (id) do nothing`,
		me.SID, me.UserID, cutTo(r.UserAgent(), 200), borgo.ClientIP(r), cutTo(providerSession, 200)); err != nil {
		borgo.Log(r).Error("session row", "err", err)
	}
	return nil
}

type SSOSecondStep struct {
	Code string `json:"code"`
	// in place of the code: a passkey's answer to GET /api/sso/second-step/passkey
	Passkey *PasskeyCredential `json:"passkey,omitempty"`
}

type SSOSignedIn struct {
	// where they were going when they were sent to the provider
	Next string `json:"next"`
}

// The second half of a sign-in through the provider, where SSO_SECOND_STEP
// is "piazza": the six digits, or a recovery code, of the account the
// provider named. The same limit as after a password, counted on the same
// account: the two doors share the guesses.
//
//borgo:route POST /api/sso/second-step
func ssoSecondStep(w http.ResponseWriter, r *http.Request) {
	if !anyProvider() {
		fail(w, http.StatusNotFound, "this server signs nobody in that way")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	in, err := borgo.Bind[SSOSecondStep](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	var token string
	if c, err := r.Cookie(ssoStepCookie); err == nil {
		token = c.Value
	}
	waiting, ok := ssoWaiterOf(token)
	if !ok {
		ssoStepSet(w, "", -1)
		fail(w, http.StatusUnauthorized, "that sign-in ran out of time: begin it again")
		return
	}
	if ok, wait := limits.allow("second-step|user|"+strconv.FormatInt(waiting.me.UserID, 10), 6, 5*time.Minute); !ok {
		audit(r, Event{Kind: "signin.second-step", Failed: true, Reason: "too many codes", Nobody: true, Subject: waiting.me.UserID, Target: "provider"})
		w.Header().Set("Retry-After", strconv.Itoa(int(wait/time.Second)+1))
		fail(w, http.StatusTooManyRequests, "too many codes tried: wait a few minutes")
		return
	}
	// read again now: suspended since, and there is no account; the second
	// step taken off since by an admin, and there is no code to ask
	probe, err := twoStepOf(r.Context(), waiting.me.Username)
	if err != nil || (probe.wanted && probe.userID != waiting.me.UserID) {
		ssoWaitOver(token)
		ssoStepSet(w, "", -1)
		fail(w, http.StatusUnauthorized, "that sign-in ran out of time: begin it again")
		return
	}
	viaPasskey := false
	if in.Passkey != nil {
		// a passkey in place of the code, for the challenge this page was given
		if why := passkeyAfterProvider(r, *in.Passkey, waiting.me.UserID); why != "" {
			audit(r, Event{Kind: "signin.passkey", Failed: true, Reason: why, Nobody: true, Subject: waiting.me.UserID, Target: "provider"})
			refuse(w, http.StatusUnauthorized, ErrorBody{Error: "that passkey did not sign you in", Field: "code"})
			return
		}
		viaPasskey = true
	} else if probe.wanted {
		probe.code = strings.TrimSpace(in.Code)
		if codesHeldBack(w, r, waiting.me.UserID, "provider") {
			return
		}
		if probe.code == "" || !secondStep(r.Context(), probe) {
			audit(r, Event{Kind: "signin.second-step", Failed: true, Reason: "wrong code", Nobody: true, Subject: waiting.me.UserID, Target: "provider"})
			if probe.code != "" {
				codeMissed(r, waiting.me.UserID)
			}
			refuse(w, http.StatusUnauthorized, ErrorBody{Error: "that code is not right, or was already used", Field: "code"})
			return
		}
		codeRight(r.Context(), waiting.me.UserID)
	}
	if !ssoWaitOver(token) {
		fail(w, http.StatusUnauthorized, "that sign-in ran out of time: begin it again")
		return
	}
	ssoStepSet(w, "", -1)
	if err := ssoSignIn(w, r, waiting.me, waiting.providerSession); err != nil {
		fail(w, http.StatusInternalServerError, "could not sign you in")
		return
	}
	probe.userID = waiting.me.UserID
	if viaPasskey {
		audit(r, Event{Kind: "signin.passkey", Actor: probe.userID, Target: "provider"})
	} else {
		signedInWithCode(r, probe, "provider")
	}
	borgo.JSON(w, http.StatusOK, SSOSignedIn{Next: safeNextPath(waiting.next)})
}
