package api

import (
	"context"
	"net/http"
	"testing"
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

var _ = http.StatusOK
