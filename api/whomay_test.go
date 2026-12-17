package api

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"piazza/secondstep"
)

// The attack round on 0.8 (December 2026): who may do what. Each test is one
// finding of the round's report, A1 to A16, as it was reproduced there, and
// what is answered now. Against a database:
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run WhoMay -v

// A2: signing out ends the session where it is kept, not only the cookie:
// a copy of the cookie taken before opens nothing after.
func TestWhoMaySignOutEndsTheSession(t *testing.T) {
	passkeyServer(t)
	w := &world{t: t, ctx: context.Background()}
	t.Cleanup(w.cleanup)
	bob := w.withPassword("Bob")
	other := Me{UserID: bob.UserID, Username: bob.Username, SID: randomHex(16)}
	w.exec(`insert into sessions (id, user_id) values ($1, $2)`, other.SID, bob.UserID)

	if out := call(t, logout, "POST", "/api/logout", bob, nil); out.Code >= 300 {
		t.Fatalf("sign out: %d %s", out.Code, out.Body)
	}
	if n := countOf(t, `select count(*) from sessions where id = $1 and revoked_at is not null`, bob.SID); n != 1 {
		t.Error("the browser that signed out is still signed in on the server")
	}
	if n := countOf(t, `select count(*) from sessions where id = $1 and revoked_at is null`, other.SID); n != 1 {
		t.Error("signing out of one browser signed another out")
	}

	// a cookie whose row was never written is written closed
	ghost := Me{UserID: bob.UserID, Username: bob.Username, SID: randomHex(16)}
	if out := call(t, logout, "POST", "/api/logout", ghost, nil); out.Code >= 300 {
		t.Fatalf("sign out: %d", out.Code)
	}
	if n := countOf(t, `select count(*) from sessions where id = $1 and revoked_at is not null`, ghost.SID); n != 1 {
		t.Error("a browser with no row is not closed on the server")
	}
}

// A11: a person's own token is held by REQUIRE_TWO_STEP as its person is;
// a bot's is not, and somebody the provider alone signs in is the
// provider's to ask, as in a browser.
func TestWhoMayPersonalTokensOweTheSecondStep(t *testing.T) {
	passkeyServer(t)
	w := &world{t: t, ctx: context.Background()}
	t.Cleanup(w.cleanup)
	instance.requireTwoStep = secondstep.Everyone
	alice := w.withPassword("Alice")
	token := Me{UserID: alice.UserID, Username: alice.Username, Script: true, Personal: true}
	if !secondStepPending(w.ctx, token) {
		t.Error("the token of a person who owes a second step is let past it")
	}
	if secondStepPending(w.ctx, Me{UserID: alice.UserID, Script: true}) {
		t.Error("a bot's token is asked for a second step")
	}
	// enrolled, the token goes on
	w.exec(`update users set totp_secret = 'x', totp_enabled_at = now() where id = $1`, alice.UserID)
	if secondStepPending(w.ctx, token) {
		t.Error("the token of a person with a second step is held")
	}
	// the provider's people, where the step is the provider's
	carol := w.user("Carol", false)
	w.exec(`insert into user_identities (issuer, subject, user_id) values ('https://idp.example.test', $1, $2)`, randomHex(6), carol)
	if secondStepPending(w.ctx, Me{UserID: carol, Script: true, Personal: true}) {
		t.Error("the token of somebody the provider alone signs in is asked piazza's second step")
	}
}

// A15: after the provider, a TOTP secret that no longer opens leaves the
// second step wanted: the browser is asked for a code (a recovery code is
// all that can answer it), never let in without one.
func TestWhoMaySSOSecondStepFailsClosed(t *testing.T) {
	passkeyServer(t)
	w := &world{t: t, ctx: context.Background()}
	t.Cleanup(w.cleanup)
	was := instance.ssoSecondStep
	instance.ssoSecondStep = secondstep.Piazza
	t.Cleanup(func() { instance.ssoSecondStep = was })
	dave := w.withPassword("Dave")
	w.exec(`update users set totp_secret = 'enc:v1:nokey:AAAA', totp_enabled_at = now() where id = $1`, dave.UserID)
	rec := httptest.NewRecorder()
	held, err := ssoHeld(rec, httptest.NewRequest("GET", "/api/sso/callback", nil), dave, "/app")
	if err != nil {
		t.Fatal(err)
	}
	if !held || rec.Code != http.StatusSeeOther || rec.Header().Get("Location") != "/login/code" {
		t.Errorf("an unreadable secret let the provider's sign-in through: held %v, %d %s", held, rec.Code, rec.Header().Get("Location"))
	}
}
