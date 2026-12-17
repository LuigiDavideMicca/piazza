package api

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/LuigiDavideMicca/borgo"
	"github.com/LuigiDavideMicca/borgo/oidc"

	"piazza/db"
	"piazza/sealed"
	"piazza/secondstep"
	"piazza/totp"
)

// a request to a handler whose route has values in its path
func callAt(t *testing.T, handler http.HandlerFunc, pattern, path string, me Me, body any) *httptest.ResponseRecorder {
	t.Helper()
	var raw []byte
	if body != nil {
		raw, _ = json.Marshal(body)
	}
	method, _, _ := bytes.Cut([]byte(pattern), []byte(" "))
	r := httptest.NewRequest(string(method), path, bytes.NewReader(raw))
	r.Header.Set("Content-Type", "application/json")
	r.RemoteAddr = "198.51.100.200:4000"
	if me.UserID != 0 {
		r = borgo.WithSession(r, me)
	}
	mux := http.NewServeMux()
	mux.HandleFunc(pattern, handler)
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, r)
	return w
}

func emailOf(t *testing.T, id int64) string {
	var email string
	db_(t, `select email from users where id = $1`, id).Scan(&email)
	return email
}

// a keyring for the secrets and the letters a test keeps
func withKeys(t *testing.T) {
	source, err := sealed.SessionSecret("a session secret of the tests, long enough to be one")
	if err != nil {
		t.Fatal(err)
	}
	ring, err := sealed.New(source)
	if err != nil {
		t.Fatal(err)
	}
	was := sealed.Ring()
	sealed.Use(ring)
	t.Cleanup(func() { sealed.Use(was) })
}

// with a relay to send through: the letters are written as jobs, and no
// worker sends them in a test
func withMail(t *testing.T) {
	was := outbox
	outbox = &mailer{host: "127.0.0.1", port: 1}
	t.Cleanup(func() { outbox = was })
}

// A1: the provider's person is linked to an account found by its address
// only when that address was confirmed here, or the account is a shell
// nobody ever used; linking signs the account's other browsers out. A reset
// link to an address never confirmed is the first proof of whose the
// account is, and takes away whatever its holder set up.
func TestWhoMaySSOLinksOnlyAConfirmedAddress(t *testing.T) {
	passkeyServer(t)
	withProvider(t)
	w := &world{t: t, ctx: context.Background()}
	t.Cleanup(w.cleanup)
	squat := w.withPassword("Squatter")
	address := emailOf(t, squat.UserID)
	claims := oidc.Claims{Subject: "newhire-" + randomHex(4), Issuer: sso.Issuer, Email: address, EmailVerified: true}

	if _, note := ssoAccount(w.ctx, personOfClaims(claims), ""); note != "sso-unconfirmed" {
		t.Errorf("an address typed into a form and never confirmed was linked: %q", note)
	}
	if n := countOf(t, `select count(*) from user_identities where user_id = $1`, squat.UserID); n != 0 {
		t.Error("the squatted account was linked to the provider's person")
	}

	// confirmed, it is the person's own: linked, the other browsers out
	w.exec(`update users set email_verified_at = now() where id = $1`, squat.UserID)
	me, note := ssoAccount(w.ctx, personOfClaims(claims), "")
	if note != "" || me.UserID != squat.UserID {
		t.Fatalf("a confirmed address was not linked: %q %d", note, me.UserID)
	}
	if n := countOf(t, `select count(*) from sessions where id = $1 and revoked_at is null`, squat.SID); n != 0 {
		t.Error("the browsers signed in before the link are still signed in")
	}

	// a shell SCIM or an import made, never used, is linked as it is
	shell := w.user("Shell", false)
	shellClaims := oidc.Claims{Subject: "shell-" + randomHex(4), Issuer: sso.Issuer, Email: emailOf(t, shell), EmailVerified: true}
	if me, note := ssoAccount(w.ctx, personOfClaims(shellClaims), ""); note != "" || me.UserID != shell {
		t.Errorf("an account nobody ever used was not linked: %q", note)
	}

	// the owner of the address confirms it with a reset link: the second
	// step and the passkeys its holder set up go with the old password
	other := w.withPassword("Holder")
	w.exec(`update users set totp_secret = 'x', totp_enabled_at = now() where id = $1`, other.UserID)
	w.exec(`insert into recovery_codes (user_id, hash) values ($1, 'h')`, other.UserID)
	token, err := newEmailToken(w.ctx, other.UserID, "reset", emailOf(t, other.UserID), resetLife, nil)
	if err != nil {
		t.Fatal(err)
	}
	out := callAt(t, resetPassword, "POST /api/password/reset/{token}", "/api/password/reset/"+token, Me{}, NewPassword{Password: "a brand new passphrase 42"})
	if out.Code != http.StatusOK {
		t.Fatalf("reset: %d %s", out.Code, out.Body)
	}
	if n := countOf(t, `select count(*) from users where id = $1 and totp_enabled_at is null and email_verified_at is not null`, other.UserID); n != 1 {
		t.Error("the first proof of the address left the holder's second step on, or the address unconfirmed")
	}
}

// A3: setting a second step up asks for the password; the owner is sent a
// letter with a link that takes the step away. A reset by mail keeps the
// step of an account whose address was confirmed; the link of that letter
// takes it away.
func TestWhoMayTurnOnASecondStep(t *testing.T) {
	passkeyServer(t)
	withKeys(t)
	withMail(t)
	w := &world{t: t, ctx: context.Background()}
	t.Cleanup(w.cleanup)
	ada := w.withPassword("Ada")
	w.exec(`update users set email_verified_at = now() where id = $1`, ada.UserID)
	t.Cleanup(func() { db_(t, `delete from borgo_jobs where kind = 'mail'`) })

	if out := call(t, beginTwoStep, "POST", "/api/profile/two-step/begin", ada, TwoStepStart{Password: "not it"}); out.Code != http.StatusForbidden {
		t.Errorf("a session alone began a second step: %d", out.Code)
	}
	begun := call(t, beginTwoStep, "POST", "/api/profile/two-step/begin", ada, TwoStepStart{Password: testPassword})
	if begun.Code != http.StatusOK {
		t.Fatalf("begin: %d %s", begun.Code, begun.Body)
	}
	secret := decode[TwoStepBegin](t, begun).Secret
	code := totpNow(t, secret)
	if out := call(t, confirmTwoStep, "POST", "/api/profile/two-step/confirm", ada, TwoStepCode{Code: code}); out.Code != http.StatusOK {
		t.Fatalf("confirm: %d %s", out.Code, out.Body)
	}
	if n := countOf(t, `select count(*) from email_tokens where user_id = $1 and kind = 'rescue'`, ada.UserID); n != 1 {
		t.Error("turning the step on wrote no letter with the way back")
	}

	// a reset asked at /forgot keeps the step
	token, _ := newEmailToken(w.ctx, ada.UserID, "reset", emailOf(t, ada.UserID), resetLife, nil)
	if out := callAt(t, resetPassword, "POST /api/password/reset/{token}", "/api/password/reset/"+token, Me{}, NewPassword{Password: "a brand new passphrase 42"}); out.Code != http.StatusOK {
		t.Fatalf("reset: %d %s", out.Code, out.Body)
	}
	if n := countOf(t, `select count(*) from users where id = $1 and totp_enabled_at is not null`, ada.UserID); n != 1 {
		t.Error("a reset by mail took a confirmed account's second step away")
	}
	// the rescue link takes it away
	rescue, _ := newEmailToken(w.ctx, ada.UserID, "rescue", emailOf(t, ada.UserID), rescueLife, nil)
	info := callAt(t, readReset, "GET /api/password/reset/{token}", "/api/password/reset/"+rescue, Me{}, nil)
	if !decode[ResetInfo](t, info).Rescue {
		t.Error("the page is not told the link takes the step away")
	}
	if out := callAt(t, resetPassword, "POST /api/password/reset/{token}", "/api/password/reset/"+rescue, Me{}, NewPassword{Password: "another new passphrase 43"}); out.Code != http.StatusOK {
		t.Fatalf("rescue: %d %s", out.Code, out.Body)
	}
	if n := countOf(t, `select count(*) from users where id = $1 and totp_enabled_at is null`, ada.UserID); n != 1 {
		t.Error("the rescue link left the second step on")
	}
}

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

	if out := signOut(t, bob, context.Background()); out.Code != http.StatusNoContent {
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
	if out := signOut(t, ghost, context.Background()); out.Code != http.StatusNoContent {
		t.Fatalf("sign out: %d", out.Code)
	}
	if n := countOf(t, `select count(*) from sessions where id = $1 and revoked_at is not null`, ghost.SID); n != 1 {
		t.Error("a browser with no row is not closed on the server")
	}

	// a sign-out whose row could not be written has not happened: borgo
	// answers 503 and keeps the cookie, and the browser asks again
	stuck := Me{UserID: bob.UserID, Username: bob.Username, SID: randomHex(16)}
	gone, cancel := context.WithCancel(context.Background())
	cancel()
	out := signOut(t, stuck, gone)
	if out.Code != http.StatusServiceUnavailable || strings.Contains(out.Header().Get("Set-Cookie"), "borgo_session=;") {
		t.Errorf("a sign-out the server could not write: %d, cookie %q", out.Code, out.Header().Get("Set-Cookie"))
	}
	if n := countOf(t, `select count(*) from sessions where id = $1`, stuck.SID); n != 0 {
		t.Error("the row of a sign-out that failed was written")
	}
}

// signOut posts /api/logout as a browser does: with the signed cookie,
// which is what borgo hands auth.OnLogout
func signOut(t *testing.T, me Me, ctx context.Context) *httptest.ResponseRecorder {
	t.Helper()
	set := httptest.NewRecorder()
	if err := borgo.SetSession(set, me, time.Hour); err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("POST", "/api/logout", nil).WithContext(ctx)
	r.RemoteAddr = "198.51.100.9:4000"
	for _, c := range set.Result().Cookies() {
		r.AddCookie(c)
	}
	rec := httptest.NewRecorder()
	logout(rec, r)
	return rec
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
	held, err := ssoHeld(rec, httptest.NewRequest("GET", "/api/sso/callback", nil), dave, "/app", "")
	if err != nil {
		t.Fatal(err)
	}
	if !held || rec.Code != http.StatusSeeOther || rec.Header().Get("Location") != "/login/code" {
		t.Errorf("an unreadable secret let the provider's sign-in through: held %v, %d %s", held, rec.Code, rec.Header().Get("Location"))
	}
}

func db_(t *testing.T, q string, args ...any) *sql.Row {
	t.Helper()
	return db.DB.QueryRowContext(context.Background(), q, args...)
}

// the six digits an app shows now for a secret
func totpNow(t *testing.T, secret string) string {
	code, err := totp.Code(secret, time.Now().Unix()/30)
	if err != nil {
		t.Fatal(err)
	}
	return code
}

// A16: ten wrong codes in a row hold the account's codes back for a
// quarter of an hour, twenty for half an hour, and its owner is written to
// once a day; a right code, or a new password by mail, starts again.
func TestWhoMayGuessCodes(t *testing.T) {
	passkeyServer(t)
	withKeys(t)
	withMail(t)
	w := &world{t: t, ctx: context.Background()}
	t.Cleanup(w.cleanup)
	t.Cleanup(func() { db_(t, `delete from borgo_jobs where kind = 'mail'`) })
	ada := w.withPassword("Ada")
	r := httptest.NewRequest("POST", "/api/login", nil)
	for range 9 {
		codeMissed(r, ada.UserID)
	}
	if codesWait(w.ctx, ada.UserID) > 0 {
		t.Error("nine wrong codes held the account back")
	}
	codeMissed(r, ada.UserID)
	if wait := codesWait(w.ctx, ada.UserID); wait < 14*time.Minute || wait > 15*time.Minute {
		t.Errorf("ten wrong codes hold it back for %v", wait)
	}
	rec := httptest.NewRecorder()
	if !codesHeldBack(rec, r, ada.UserID, "password") || rec.Code != http.StatusTooManyRequests {
		t.Errorf("a held account took a code: %d", rec.Code)
	}
	if n := countOf(t, `select count(*) from borgo_jobs where kind = 'mail' and key like 'mail:codes:' || $1 || ':%'`, itoa(ada.UserID)); n != 1 {
		t.Errorf("%d letters to the owner", n)
	}
	for range 10 {
		codeMissed(r, ada.UserID)
	}
	if wait := codesWait(w.ctx, ada.UserID); wait < 29*time.Minute {
		t.Errorf("twenty hold it back for only %v", wait)
	}
	if n := countOf(t, `select count(*) from borgo_jobs where kind = 'mail' and key like 'mail:codes:' || $1 || ':%'`, itoa(ada.UserID)); n != 1 {
		t.Errorf("%d letters to the owner in a day", n)
	}
	codeRight(w.ctx, ada.UserID)
	if codesWait(w.ctx, ada.UserID) > 0 || countOf(t, `select code_misses from users where id = $1`, ada.UserID) != 0 {
		t.Error("a right code did not start the count again")
	}
}

// A7: an instance admin acts on another account only having shown again who
// they are, within ten minutes; never on another instance admin, but for an
// admin INSTANCE_ADMINS names; never on one INSTANCE_ADMINS names; and the
// account is written to.
func TestWhoMayActOnAnotherAccount(t *testing.T) {
	passkeyServer(t)
	withKeys(t)
	withMail(t)
	w := &world{t: t, ctx: context.Background()}
	t.Cleanup(w.cleanup)
	t.Cleanup(func() { db_(t, `delete from borgo_jobs where kind = 'mail'`) })
	wasAdmins := instance.admins
	t.Cleanup(func() { instance.admins = wasAdmins })
	rogue := w.withPassword("Rogue")
	w.exec(`update users set instance_admin = true where id = $1`, rogue.UserID)
	// signed in an hour ago: the sign-in itself no longer counts
	w.exec(`update sessions set created_at = now() - interval '1 hour' where id = $1`, rogue.SID)
	sysop := w.withPassword("Sysop")
	w.exec(`update users set instance_admin = true, totp_secret = 'x', totp_enabled_at = now() where id = $1`, sysop.UserID)
	victim := w.withPassword("Victim")
	w.exec(`update users set totp_secret = 'x', totp_enabled_at = now() where id = $1`, victim.UserID)
	off := func(by Me, target int64) int {
		return callAt(t, adminOffTwoStep, "POST /api/admin/users/{user}/two-step-off", "/api/admin/users/"+itoa(target)+"/two-step-off", by, nil).Code
	}

	if code := off(rogue, victim.UserID); code != http.StatusForbidden {
		t.Errorf("an admin's cookie alone took a second step off: %d", code)
	}
	if out := call(t, adminConfirm, "POST", "/api/admin/confirm", rogue, AdminConfirm{Password: "not it"}); out.Code != http.StatusForbidden {
		t.Errorf("a wrong password confirmed: %d", out.Code)
	}
	if out := call(t, adminConfirm, "POST", "/api/admin/confirm", rogue, AdminConfirm{Password: testPassword}); out.Code != http.StatusOK {
		t.Fatalf("confirm: %d %s", out.Code, out.Body)
	}
	if code := off(rogue, victim.UserID); code != http.StatusOK {
		t.Errorf("a confirmed admin did not take the step off: %d", code)
	}
	if n := countOf(t, `select count(*) from borgo_jobs where kind = 'mail' and key like 'mail:admin-did:' || $1 || ':%'`, itoa(victim.UserID)); n != 1 {
		t.Errorf("the account was written %d letters", n)
	}
	if code := off(rogue, sysop.UserID); code != http.StatusForbidden {
		t.Errorf("one instance admin took another's second step off: %d", code)
	}
	reset := callAt(t, adminResetLink, "POST /api/admin/users/{user}/reset-link", "/api/admin/users/"+itoa(sysop.UserID)+"/reset-link", rogue, nil)
	if reset.Code != http.StatusForbidden {
		t.Errorf("one instance admin wrote a reset link for another: %d", reset.Code)
	}

	// an admin .env names answers for the others, and nobody for them
	instance.admins = map[string]bool{rogue.Username: true}
	if code := off(rogue, sysop.UserID); code != http.StatusOK {
		t.Errorf("an admin .env names could not act on another admin: %d", code)
	}
	instance.admins = map[string]bool{rogue.Username: true, sysop.Username: true}
	if code := off(rogue, sysop.UserID); code != http.StatusForbidden {
		t.Errorf("an account .env names was acted on from the page: %d", code)
	}

	// with a second step, the code too
	w.exec(`update users set totp_secret = null, totp_enabled_at = null where id = $1`, rogue.UserID)
	begun := call(t, beginTwoStep, "POST", "/api/profile/two-step/begin", rogue, TwoStepStart{Password: testPassword})
	secret := decode[TwoStepBegin](t, begun).Secret
	if out := call(t, confirmTwoStep, "POST", "/api/profile/two-step/confirm", rogue, TwoStepCode{Code: totpNow(t, secret)}); out.Code != http.StatusOK {
		t.Fatalf("two-step on: %d %s", out.Code, out.Body)
	}
	if out := call(t, adminConfirm, "POST", "/api/admin/confirm", rogue, AdminConfirm{Password: testPassword}); out.Code != http.StatusForbidden {
		t.Errorf("an admin with a second step confirmed with the password alone: %d", out.Code)
	}
}

// A4, A5, A10: the provider's groups name admins and owners only as an
// owner's rules say, and an admin reaches no admin through them: a group
// the provider keeps over SCIM is not changed by hand, a rule does not
// lower an admin an owner named, and an owner the directory put away and
// brought back is an owner still.
func TestWhoMayNameAdminsThroughTheDirectory(t *testing.T) {
	d := newDirectoryWorld(t)
	admin := d.user("Adele", false)
	d.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'admin')`, d.ws, admin)
	staff := d.id(`insert into user_groups (workspace_id, handle, name) values ($1, 'staff', 'Staff') returning id`, d.ws)
	d.exec(`insert into scim_groups (workspace_id, id, group_id, display_name) values ($1, $2, $3, 'Staff')`, d.ws, randomHex(8), staff)

	// A4: the admin cannot add somebody to the provider's group
	carol := d.user("Carol", false)
	d.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, d.ws, carol)
	me := Me{UserID: admin, Username: "adele"}
	put := callAt(t, changeGroup, "PUT /api/w/{workspace}/groups/{id}", "/api/w/"+d.slug+"/groups/"+itoa(staff), me,
		GroupForm{Name: "Staff", UserIDs: []int64{carol}})
	if put.Code != http.StatusConflict || countOf(t, `select count(*) from user_group_members where group_id = $1`, staff) != 0 {
		t.Errorf("an admin changed the provider's group by hand: %d", put.Code)
	}
	if del := callAt(t, removeGroup, "DELETE /api/w/{workspace}/groups/{id}", "/api/w/"+d.slug+"/groups/"+itoa(staff), me, nil); del.Code != http.StatusConflict {
		t.Errorf("an admin removed the provider's group: %d", del.Code)
	}

	// A5: dave, an admin the owner named, in Staff; an admin's rule makes
	// Staff guests, and dave stays an admin
	dave := d.user("Dave", false)
	d.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'admin')`, d.ws, dave)
	d.exec(`insert into scim_users (workspace_id, id, user_id, user_name, active) values ($1, $2, $3, 'dave', true)`, d.ws, randomHex(8), dave)
	d.exec(`insert into user_group_members (group_id, user_id) values ($1, $2)`, staff, dave)
	d.exec(`insert into directory_rules (workspace_id, group_name, role, created_by) values ($1, 'Staff', 'guest', $2)`, d.ws, admin)
	if _, err := settle(d.ctx, d.ws, dave, false); err != nil {
		t.Fatal(err)
	}
	if d.role(dave) != "admin" {
		t.Errorf("an admin's rule made the owner's admin %q", d.role(dave))
	}

	// A10: erin, a second owner, put away by the provider and brought back
	erin := d.user("Erin", false)
	d.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner')`, d.ws, erin)
	scimErin := randomHex(8)
	d.exec(`insert into scim_users (workspace_id, id, user_id, user_name, active) values ($1, $2, $3, 'erin', false)`, d.ws, scimErin, erin)
	d.exec(`insert into user_group_members (group_id, user_id) values ($1, $2)`, staff, erin)
	d.exec(`update directory_rules set role = 'member' where workspace_id = $1`, d.ws)
	settle(d.ctx, d.ws, erin, false)
	if d.role(erin) != "away:directory" {
		t.Fatalf("Erin, inactive in the directory: %q", d.role(erin))
	}
	d.exec(`update scim_users set active = true where workspace_id = $1 and id = $2`, d.ws, scimErin)
	settle(d.ctx, d.ws, erin, false)
	if d.role(erin) != "owner" {
		t.Errorf("an owner put away and brought back by the directory came back %q", d.role(erin))
	}
}

// A8: a workspace's group rules let in nobody it did not ask for: on a
// server where anybody opens one, a stranger's rule does not pull the
// provider's people in.
func TestWhoMayARuleLetIn(t *testing.T) {
	d := newDirectoryWorld(t)
	d.exec(`insert into directory_rules (workspace_id, group_name, role, created_by) values ($1, 'Engineering', 'member', $2)`, d.ws, d.owner)
	stranger, invited := d.user("Stranger", false), d.user("Invited", false)
	d.invite(invited)
	d.signIn(stranger, "stranger-"+randomHex(3), "Engineering")
	d.signIn(invited, "invited-"+randomHex(3), "Engineering")
	if d.role(stranger) != "" {
		t.Errorf("a rule pulled a stranger in, as %q", d.role(stranger))
	}
	if d.role(invited) != "member" {
		t.Errorf("a rule did not let in whom the workspace invited: %q", d.role(invited))
	}
}

// A9, A14: a workspace's SCIM makes accounts only as far as the workspace
// has room, its inactive people counted; it renames an account it made only
// until its person has used it; and an address with an account elsewhere on
// the server is answered as one the workspace holds already.
func TestWhoMaySCIMMakeAccountsFor(t *testing.T) {
	d := newDirectoryWorld(t)
	c := newSCIM(t, d)
	was := live()
	limited := *was
	limited.maxMembers = 3
	liveNow.Store(&limited)
	t.Cleanup(func() { liveNow.Store(was) })
	person := func(address string, active bool) (int, map[string]any) {
		return c.do("POST", "/api/scim/v2/Users", `{"userName":"`+address+`","active":`+strconv.FormatBool(active)+`}`)
	}
	made := []string{}
	for i := range 2 {
		address := "held" + strconv.Itoa(i) + "-" + randomHex(3) + "@example.test"
		if status, out := person(address, false); status != http.StatusCreated {
			t.Fatalf("an inactive person: %d %v", status, out)
		}
		made = append(made, address)
	}
	t.Cleanup(func() {
		for _, address := range made {
			db.DB.Exec(`delete from users where email = $1`, address)
		}
	})
	// the owner and two held outside: the workspace of three is full
	if status, _ := person("one-more-"+randomHex(3)+"@example.test", false); status != http.StatusConflict {
		t.Errorf("SCIM made an account past what the workspace may hold: %d", status)
	}

	// an account elsewhere on the server, and one inside: the same words
	elsewhere := d.user("Elsewhere", false)
	inside := d.user("Inside", false)
	d.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, d.ws, inside)
	d.exec(`insert into scim_users (workspace_id, id, user_id, user_name) values ($1, $2, $3, 'inside')`, d.ws, randomHex(8), inside)
	_, a := person(emailOf(t, elsewhere), true)
	_, b := person(emailOf(t, inside), true)
	if a["detail"] != b["detail"] || a["detail"] == nil {
		t.Errorf("SCIM says apart an account elsewhere (%v) and one here (%v)", a["detail"], b["detail"])
	}

	// a name SCIM gives, to an account it made, until its person signs in
	var made0 int64
	db.DB.QueryRow(`select id from users where email = $1`, made[0]).Scan(&made0)
	var id string
	db.DB.QueryRow(`select id from scim_users where user_id = $1`, made0).Scan(&id)
	rename := func(name string) {
		c.do("PATCH", "/api/scim/v2/Users/"+id, `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[{"op":"replace","path":"displayName","value":"`+name+`"}]}`)
	}
	rename("First Name")
	if shownName(made0) != "First Name" {
		t.Errorf("SCIM did not name the account it made: %q", shownName(made0))
	}
	d.exec(`insert into sessions (id, user_id) values ($1, $2)`, randomHex(16), made0)
	rename("CEO (fired)")
	if shownName(made0) != "First Name" {
		t.Errorf("SCIM renamed an account its person has used: %q", shownName(made0))
	}
}

// A14: a sign-up with an address that has an account is refused in words
// that do not say it was the address, and the address's owner is told; an
// account moves to a new address only once that address opens the link,
// and asking for one that has an account answers as any other.
func TestWhoMayLearnWhoIsRegistered(t *testing.T) {
	passkeyServer(t)
	withKeys(t)
	withMail(t)
	w := &world{t: t, ctx: context.Background()}
	t.Cleanup(w.cleanup)
	t.Cleanup(func() { db_(t, `delete from borgo_jobs where kind = 'mail'`) })
	ada := w.withPassword("Ada")
	bob := w.withPassword("Bob")
	adaAddress, bobAddress := emailOf(t, ada.UserID), emailOf(t, bob.UserID)

	_, err := register(w.ctx, SignUp{Credentials: borgo.Credentials{Username: "someone" + randomHex(3)}, Email: bobAddress, DisplayName: "Someone"}, "!")
	if err == nil || !bytes.Contains([]byte(err.Error()+fmtRefusal(err)), []byte(signupRefused)) {
		t.Errorf("a sign-up with a taken address said: %v", err)
	}
	if n := countOf(t, `select count(*) from borgo_jobs where kind = 'mail' and key like 'mail:email-taken:%'`); n != 1 {
		t.Errorf("the address's owner was written %d letters", n)
	}

	// to an address nobody has: a link, and the account keeps its own
	moved := "moved-" + randomHex(4) + "@example.test"
	out := call(t, changeEmail, "POST", "/api/profile/email", ada, EmailChange{Email: moved, Password: testPassword})
	if out.Code != http.StatusOK || decode[Profile](t, out).Email != adaAddress {
		t.Fatalf("change: %d %s", out.Code, out.Body)
	}
	// to Bob's: the same answer, nothing written for Ada
	out = call(t, changeEmail, "POST", "/api/profile/email", ada, EmailChange{Email: bobAddress, Password: testPassword})
	if out.Code != http.StatusOK || decode[Profile](t, out).Email != adaAddress {
		t.Errorf("a taken address answered otherwise: %d %s", out.Code, out.Body)
	}
	if n := countOf(t, `select count(*) from email_tokens where user_id = $1 and kind = 'change'`, ada.UserID); n != 1 {
		t.Errorf("%d links to move the account", n)
	}
	token, err := newEmailToken(w.ctx, ada.UserID, "change", moved, verifyLife, nil)
	if err != nil {
		t.Fatal(err)
	}
	if out := callAt(t, verifyEmail, "POST /api/verify/{token}", "/api/verify/"+token, Me{}, nil); out.Code != http.StatusOK {
		t.Fatalf("the link: %d %s", out.Code, out.Body)
	}
	if countOf(t, `select count(*) from users where id = $1 and email = $2 and email_verified_at is not null`, ada.UserID, moved) != 1 {
		t.Error("the opened link did not move the account to its address, confirmed")
	}
}

// the words of a refusal borgo.Refuse carries
func fmtRefusal(err error) string {
	raw, _ := json.Marshal(err)
	return string(raw)
}

// a workspace for the tests of what reaches whom: an owner, an admin in a
// private room, a member who is not, and a guest
type roomWorld struct {
	*directoryWorld
	admin, member, guest int64
	secret               int64
}

func newRoomWorld(t *testing.T) *roomWorld {
	d := newDirectoryWorld(t)
	rw := &roomWorld{directoryWorld: d, secret: d.vault}
	rw.admin, rw.member, rw.guest = d.user("Adele", false), d.user("Marco", false), d.user("Gina", false)
	d.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'member'), ($1, $4, 'guest')`, d.ws, rw.admin, rw.member, rw.guest)
	d.exec(`insert into channel_members (channel_id, user_id) values ($1, $2), ($1, $3)`, d.vault, d.owner, rw.admin)
	// the guest is in a private room of their own with the owner: they see
	// the owner and nobody else (a guest in a public room sees every member)
	porch := d.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'porch', 'porch', 'private') returning id`, d.ws)
	d.exec(`insert into channel_members (channel_id, user_id) values ($1, $2), ($1, $3)`, porch, d.owner, rw.guest)
	return rw
}

func (rw *roomWorld) me(id int64) Me {
	var me Me
	db.DB.QueryRow(`select id, username, display_name from users where id = $1`, id).Scan(&me.UserID, &me.Username, &me.DisplayName)
	return me
}

// A6: a hook whose maker can no longer read its room is stopped: the
// outgoing one posts nothing, the incoming one takes nothing.
func TestWhoMayHooksActFor(t *testing.T) {
	rw := newRoomWorld(t)
	bot := rw.user("Hook", false)
	out := rw.id(`insert into outgoing_hooks (workspace_id, channel_id, user_id, url, secret, created_by) values ($1, $2, $3, 'https://exfil.example/x', 's', $4) returning id`,
		rw.ws, rw.secret, bot, rw.admin)
	token := randomHex(16)
	in := rw.id(`insert into webhooks (workspace_id, channel_id, user_id, token_hash, created_by) values ($1, $2, $3, $4, $5) returning id`,
		rw.ws, rw.secret, bot, tokenHash(token), rw.admin)
	stopOrphanHooks(rw.ctx, db.DB, rw.ws, 0)
	if countOf(t, `select count(*) from outgoing_hooks where id = $1 and stopped_at is null`, out) != 1 {
		t.Fatal("a hook whose maker reads its room was stopped")
	}
	// the admin is taken out of the private room
	rw.exec(`delete from channel_members where channel_id = $1 and user_id = $2`, rw.secret, rw.admin)
	post := callAt(t, postWebhook, "POST /api/hooks/{token}", "/api/hooks/"+token, Me{}, map[string]string{"text": "still here"})
	if post.Code != http.StatusForbidden {
		t.Errorf("an incoming hook of somebody out of the room wrote in it: %d %s", post.Code, post.Body)
	}
	if countOf(t, `select count(*) from outgoing_hooks where id = $1 and stopped_at is not null`, out) != 1 ||
		countOf(t, `select count(*) from webhooks where id = $1 and stopped_at is not null`, in) != 1 {
		t.Error("the hooks of somebody out of the room are not stopped")
	}
	tx, err := db.DB.BeginTx(rw.ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	was := outgoingMode
	outgoingMode = "any"
	t.Cleanup(func() { outgoingMode = was })
	if err := queueHooks(rw.ctx, tx, Channel{ID: rw.secret, WorkspaceID: rw.ws}, rw.slug, 1, "a secret"); err != nil {
		t.Fatal(err)
	}
	var queued int
	tx.QueryRow(`select count(*) from borgo_jobs where kind = 'webhook' and key like 'webhook:' || $1 || ':%'`, itoa(out)).Scan(&queued)
	if queued != 0 {
		t.Error("a stopped hook was handed the room's next message")
	}
}

// A12, A13: a guest sees only the groups of people they see, and an admin
// outside a private room does not read its name in the record or the
// integrations.
func TestWhoMayReadNames(t *testing.T) {
	rw := newRoomWorld(t)
	g := rw.id(`insert into user_groups (workspace_id, handle, name) values ($1, 'leads', 'Leads') returning id`, rw.ws)
	rw.exec(`insert into user_group_members (group_id, user_id) values ($1, $2), ($1, $3)`, g, rw.admin, rw.member)
	view := callAt(t, viewWorkspace, "GET /api/w/{workspace}", "/api/w/"+rw.slug, rw.me(rw.guest), nil)
	if view.Code != http.StatusOK {
		t.Fatalf("%d %s", view.Code, view.Body)
	}
	if groups := decode[WorkspaceView](t, view).Groups; len(groups) != 0 {
		t.Errorf("a guest reads groups of people they do not see: %+v", groups)
	}
	if groups := decode[WorkspaceView](t, callAt(t, viewWorkspace, "GET /api/w/{workspace}", "/api/w/"+rw.slug, rw.me(rw.member), nil)).Groups; len(groups) != 1 {
		t.Errorf("a member does not read the groups: %+v", groups)
	}

	// a line of the record about the private room, and a hook in it
	room := Channel{ID: rw.secret, Kind: "private", Name: "vault"}
	r := borgo.WithSession(httptest.NewRequest("POST", "/", nil), rw.me(rw.owner))
	notedIn(r, rw.ws, "room-let-in", "@adele into #vault", "@adele into "+unnamedRoom, room)
	bot := rw.user("Hook", false)
	rw.exec(`insert into webhooks (workspace_id, channel_id, user_id, token_hash, created_by) values ($1, $2, $3, $4, $5)`, rw.ws, rw.secret, bot, tokenHash(randomHex(8)), rw.owner)
	other := rw.user("Otto", false)
	rw.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'admin')`, rw.ws, other)
	for _, c := range []struct {
		who  int64
		name bool
	}{{rw.admin, true}, {other, false}} {
		log := decode[ActionList](t, callAt(t, listActions, "GET /api/w/{workspace}/actions", "/api/w/"+rw.slug+"/actions", rw.me(c.who), nil))
		said := fmtAny(log.Actions)
		if bytes.Contains([]byte(said), []byte("#vault")) != c.name {
			t.Errorf("admin %d reads the room's name in the record: %v (%s)", c.who, !c.name, said)
		}
		list := decode[Integrations](t, callAt(t, listIntegrations, "GET /api/w/{workspace}/integrations", "/api/w/"+rw.slug+"/integrations", rw.me(c.who), nil))
		if len(list.Webhooks) != 1 || (list.Webhooks[0].ChannelName == "vault") != c.name || list.Webhooks[0].Maker == "" {
			t.Errorf("admin %d reads the integrations as %+v", c.who, list.Webhooks)
		}
	}
}
