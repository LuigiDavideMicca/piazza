package api

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/binary"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync"
	"testing"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/passkey"
	"piazza/policy"
	"piazza/secondstep"
)

// Against a database, as the security log's tests are:
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run Passkey -v

const passkeyOrigin = "https://chat.example.test"

// the server under test answers to a name of its own, whatever .env says
func passkeyServer(t *testing.T) {
	t.Helper()
	openForLog(t)
	was, wasRequire, wasUse := instance.publicURL, instance.requireTwoStep, instance.passkeys
	instance.publicURL = passkeyOrigin
	partyOnce = sync.OnceValues(func() (passkey.Party, error) { return passkey.PartyOf(instance.publicURL) })
	t.Cleanup(func() {
		instance.publicURL, instance.requireTwoStep, instance.passkeys = was, wasRequire, wasUse
		partyOnce = sync.OnceValues(func() (passkey.Party, error) { return passkey.PartyOf(instance.publicURL) })
	})
}

// a phone in a test: a P-256 key, and the bytes a browser around it sends
type testDevice struct {
	t      *testing.T
	key    *ecdsa.PrivateKey
	id     []byte
	handle []byte
	count  uint32
	flags  byte
	origin string
}

func newTestDevice(t *testing.T) *testDevice {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	id := make([]byte, 32)
	rand.Read(id)
	return &testDevice{t: t, key: key, id: id, flags: 0x01 | 0x04, origin: passkeyOrigin}
}

func (d *testDevice) authData(attested bool) []byte {
	rp := sha256.Sum256([]byte("chat.example.test"))
	out := append([]byte(nil), rp[:]...)
	flags := d.flags
	if attested {
		flags |= 0x40
	}
	out = append(out, flags)
	out = binary.BigEndian.AppendUint32(out, d.count)
	if attested {
		out = append(out, make([]byte, 16)...)
		out = binary.BigEndian.AppendUint16(out, uint16(len(d.id)))
		out = append(out, d.id...)
		x, y := make([]byte, 32), make([]byte, 32)
		d.key.X.FillBytes(x)
		d.key.Y.FillBytes(y)
		out = append(out, 0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20)
		out = append(out, x...)
		out = append(out, 0x22, 0x58, 0x20)
		out = append(out, y...)
	}
	return out
}

func (d *testDevice) client(kind, challenge string) []byte {
	raw, _ := json.Marshal(map[string]any{"type": kind, "challenge": challenge, "origin": d.origin})
	return raw
}

func (d *testDevice) make(options PasskeyOptions) PasskeyCredential {
	d.handle, _ = passkey.Decode(options.UserID)
	der, _ := x509.MarshalPKIXPublicKey(&d.key.PublicKey)
	enc := passkey.Encoding.EncodeToString
	return PasskeyCredential{
		ID: enc(d.id), ClientDataJSON: enc(d.client("webauthn.create", options.Challenge)), AuthenticatorData: enc(d.authData(true)),
		PublicKey: enc(der), Algorithm: passkey.ES256, Transports: []string{"internal", "hybrid"},
	}
}

func (d *testDevice) sign(options PasskeyOptions) PasskeyCredential {
	d.count++
	data := d.authData(false)
	client := d.client("webauthn.get", options.Challenge)
	sum := sha256.Sum256(client)
	digest := sha256.Sum256(append(append([]byte(nil), data...), sum[:]...))
	sig, err := ecdsa.SignASN1(rand.Reader, d.key, digest[:])
	if err != nil {
		d.t.Fatal(err)
	}
	enc := passkey.Encoding.EncodeToString
	return PasskeyCredential{
		ID: enc(d.id), ClientDataJSON: enc(client), AuthenticatorData: enc(data), Signature: enc(sig), UserHandle: enc(d.handle),
	}
}

// a request to a handler, as somebody signed in (or nobody, for me.UserID 0)
func call(t *testing.T, handler http.HandlerFunc, method, path string, me Me, body any) *httptest.ResponseRecorder {
	t.Helper()
	var raw []byte
	if body != nil {
		raw, _ = json.Marshal(body)
	}
	r := httptest.NewRequest(method, path, bytes.NewReader(raw))
	r.Header.Set("Content-Type", "application/json")
	// an address of its own for each test: the limits count by it
	r.RemoteAddr = "198.51.100." + strconv.Itoa(int(me.UserID%250)+1) + ":4000"
	if me.UserID == 0 {
		var b [2]byte
		rand.Read(b[:])
		r.RemoteAddr = "203.0." + strconv.Itoa(int(b[0])) + "." + strconv.Itoa(int(b[1])) + ":4000"
	}
	if me.UserID != 0 {
		r = borgo.WithSession(r, me)
	}
	// the path's values, as the mux would set them
	mux := http.NewServeMux()
	pattern := method + " " + path
	switch {
	case bytes.Contains([]byte(path), []byte("/remove")):
		pattern = method + " /api/profile/passkeys/{id}/remove"
	case method == "PATCH":
		pattern = method + " /api/profile/passkeys/{id}"
	case bytes.Contains([]byte(path), []byte("/two-step-off")):
		pattern = method + " /api/admin/users/{user}/two-step-off"
	}
	mux.HandleFunc(pattern, handler)
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, r)
	return w
}

func decode[T any](t *testing.T, w *httptest.ResponseRecorder) T {
	t.Helper()
	var v T
	if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil {
		t.Fatalf("%d %s: %v", w.Code, w.Body.String(), err)
	}
	return v
}

const testPassword = "correct horse battery staple"

// somebody with a password, and the session of a browser of theirs
func (w *world) withPassword(name string) Me {
	id := w.user(name, false)
	hash, err := borgo.DefaultHasher().Hash(testPassword)
	if err != nil {
		w.t.Fatal(err)
	}
	w.exec(`update users set hash = $1 where id = $2`, hash, id)
	me := Me{UserID: id, SID: randomHex(16), DisplayName: name}
	db.DB.QueryRowContext(w.ctx, `select username from users where id = $1`, id).Scan(&me.Username)
	w.exec(`insert into sessions (id, user_id) values ($1, $2)`, me.SID, id)
	return me
}

func (w *world) addPasskey(me Me, d *testDevice) PasskeyAdded {
	begun := call(w.t, beginPasskey, "POST", "/api/profile/passkeys/begin", me, PasskeyBegin{Password: testPassword})
	if begun.Code != http.StatusOK {
		w.t.Fatalf("begin: %d %s", begun.Code, begun.Body)
	}
	options := decode[PasskeyOptions](w.t, begun)
	made := call(w.t, addPasskey, "POST", "/api/profile/passkeys", me, PasskeyMade{Name: "  the  phone\n", Credential: d.make(options)})
	if made.Code != http.StatusCreated {
		w.t.Fatalf("made: %d %s", made.Code, made.Body)
	}
	return decode[PasskeyAdded](w.t, made)
}

func countOf(t *testing.T, q string, args ...any) int {
	var n int
	if err := db.DB.QueryRowContext(context.Background(), q, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// A passkey is made with the password, is the account's second step and
// brings its codes, and signs its person in by itself, once per challenge.
func TestPasskeyIsMadeAndSignsIn(t *testing.T) {
	passkeyServer(t)
	w := &world{t: t, ctx: context.Background()}
	t.Cleanup(w.cleanup)
	ada := w.withPassword("Ada")
	phone := newTestDevice(t)

	// not without the password
	wrong := call(t, beginPasskey, "POST", "/api/profile/passkeys/begin", ada, PasskeyBegin{Password: "not it"})
	if wrong.Code != http.StatusForbidden {
		t.Errorf("a wrong password began a passkey: %d", wrong.Code)
	}
	added := w.addPasskey(ada, phone)
	if added.Passkey.Name != "the phone" || len(added.Codes) != 10 {
		t.Errorf("added %+v", added)
	}
	if n := countOf(t, `select count(*) from recovery_codes where user_id = $1`, ada.UserID); n != 10 {
		t.Errorf("%d recovery codes kept", n)
	}
	// a second passkey makes no new codes, and the same device is not kept twice
	again := w.addPasskey(ada, newTestDevice(t))
	if len(again.Codes) != 0 {
		t.Error("a second passkey made new codes")
	}
	begun := decode[PasskeyOptions](t, call(t, beginPasskey, "POST", "/api/profile/passkeys/begin", ada, PasskeyBegin{Password: testPassword}))
	if len(begun.Credentials) != 2 || string(begun.UserID) != passkey.Encoding.EncodeToString(phone.handle) {
		t.Errorf("a third is not told of the two, or names the account otherwise: %+v", begun)
	}
	if dup := call(t, addPasskey, "POST", "/api/profile/passkeys", ada, PasskeyMade{Name: "again", Credential: phone.make(begun)}); dup.Code != http.StatusConflict {
		t.Errorf("the same passkey kept twice: %d", dup.Code)
	}

	// the account owes no second step where every account owes one
	instance.requireTwoStep = secondstep.Everyone
	if secondStepPending(context.Background(), ada) {
		t.Error("an account with a passkey still owes a second step")
	}

	// signed in by the passkey alone
	options := decode[PasskeyOptions](t, call(t, beginPasskeySignIn, "POST", "/api/login/passkey/begin", Me{}, nil))
	if len(options.Credentials) != 0 || options.UserVerification != "required" {
		t.Errorf("a sign-in by passkey alone names passkeys, or asks no PIN: %+v", options)
	}
	answer := phone.sign(options)
	in := call(t, passkeySignIn, "POST", "/api/login/passkey", Me{}, PasskeySignIn{Credential: answer})
	if in.Code != http.StatusOK || len(in.Result().Cookies()) == 0 {
		t.Fatalf("not signed in: %d %s", in.Code, in.Body)
	}
	signed := decode[Me](t, in)
	if signed.UserID != ada.UserID || signed.SID == "" {
		t.Errorf("signed in as %+v", signed)
	}
	if n := countOf(t, `select count(*) from sessions where id = $1 and user_id = $2`, signed.SID, ada.UserID); n != 1 {
		t.Error("the browser it signed in is not listed")
	}
	if n := countOf(t, `select count(*) from security_events where kind = 'signin.passkey' and outcome = 'ok' and actor_id = $1`, ada.UserID); n != 1 {
		t.Errorf("%d lines of the sign-in in the security log", n)
	}
	// the same answer twice is one sign-in
	if replay := call(t, passkeySignIn, "POST", "/api/login/passkey", Me{}, PasskeySignIn{Credential: answer}); replay.Code != http.StatusUnauthorized {
		t.Errorf("an answer played again: %d", replay.Code)
	}

	// listed, and in the copy of the account, with no key in it
	list := decode[PasskeyList](t, call(t, readPasskeys, "GET", "/api/profile/passkeys", ada, nil))
	if len(list.Passkeys) != 2 || !list.Password || !list.On || list.Passkeys[0].LastUsed == nil {
		t.Errorf("listed %+v", list)
	}
	exported, err := exportPasskeys(context.Background(), ada.UserID)
	if raw, _ := json.Marshal(exported); err != nil || len(exported) != 2 || bytes.Contains(raw, []byte(passkey.Encoding.EncodeToString(phone.id))) {
		t.Errorf("exported %s %v", raw, err)
	}
}

// What a sign-in by passkey refuses, and says in the security log.
func TestPasskeySignInRefuses(t *testing.T) {
	passkeyServer(t)
	w := &world{t: t, ctx: context.Background()}
	t.Cleanup(w.cleanup)
	ada := w.withPassword("Ada")
	phone := newTestDevice(t)
	w.addPasskey(ada, phone)
	begin := func() PasskeyOptions {
		return decode[PasskeyOptions](t, call(t, beginPasskeySignIn, "POST", "/api/login/passkey/begin", Me{}, nil))
	}
	refused := func(what string, c PasskeyCredential, reason string) {
		t.Helper()
		if r := call(t, passkeySignIn, "POST", "/api/login/passkey", Me{}, PasskeySignIn{Credential: c}); r.Code != http.StatusUnauthorized {
			t.Errorf("%s: %d %s", what, r.Code, r.Body)
		}
		if reason != "" && countOf(t, `select count(*) from security_events where kind = 'signin.passkey' and outcome = 'failed' and reason = $1 and subject_id = $2`, reason, ada.UserID) == 0 {
			t.Errorf("%s: no line says %q", what, reason)
		}
	}

	// without a PIN or a fingerprint, a passkey is not the whole sign-in
	phone.flags = 0x01
	refused("nobody verified", phone.sign(begin()), "wrong signature")
	phone.flags = 0x01 | 0x04
	// asked from another site
	phone.origin = "https://chat.example.test.evil.test"
	refused("another site", phone.sign(begin()), "wrong signature")
	phone.origin = passkeyOrigin
	// naming another account than the one it was made for
	other := phone.sign(begin())
	other.UserHandle = passkey.Encoding.EncodeToString(make([]byte, 32))
	refused("another account named", other, "another account's passkey")
	// a copy, whose counter went back: the original has signed ten times
	phone.count = 9
	if ok := call(t, passkeySignIn, "POST", "/api/login/passkey", Me{}, PasskeySignIn{Credential: phone.sign(begin())}); ok.Code != http.StatusOK {
		t.Fatalf("signed in: %d %s", ok.Code, ok.Body)
	}
	phone.count = 3
	refused("a copy", phone.sign(begin()), "counter went back")
	phone.count = 100
	// a challenge nobody gave
	refused("a challenge nobody gave", phone.sign(PasskeyOptions{Challenge: passkey.Encoding.EncodeToString(passkey.Challenge())}), "")
	// a suspended account is signed in by nothing
	w.exec(`update users set suspended_at = now() where id = $1`, ada.UserID)
	refused("suspended", phone.sign(begin()), "suspended")
	w.exec(`update users set suspended_at = null where id = $1`, ada.UserID)
	if ok := call(t, passkeySignIn, "POST", "/api/login/passkey", Me{}, PasskeySignIn{Credential: phone.sign(begin())}); ok.Code != http.StatusOK {
		t.Errorf("back in: %d %s", ok.Code, ok.Body)
	}
}

// After a right password an account with passkeys is handed the challenge
// for one of them: only its own passkeys answer it, and it signs nobody in
// by passkey alone.
func TestPasskeyIsTheSecondStepAfterThePassword(t *testing.T) {
	passkeyServer(t)
	w := &world{t: t, ctx: context.Background()}
	t.Cleanup(w.cleanup)
	ada, bruno := w.withPassword("Ada"), w.withPassword("Bruno")
	adaPhone, brunoPhone := newTestDevice(t), newTestDevice(t)
	w.addPasskey(ada, adaPhone)
	w.addPasskey(bruno, brunoPhone)

	door := call(t, login, "POST", "/api/login", Me{}, map[string]string{"username": ada.Username, "password": testPassword})
	if door.Code != http.StatusUnauthorized {
		t.Fatalf("the password alone opened: %d %s", door.Code, door.Body)
	}
	wanted := decode[SecondStepWanted](t, door)
	if wanted.Field != "code" || wanted.Passkey == nil || len(wanted.Passkey.Credentials) != 1 {
		t.Fatalf("no passkey asked: %+v", wanted)
	}
	if len(door.Result().Cookies()) != 0 {
		t.Error("a cookie was sent before the second step")
	}
	// somebody else's passkey does not answer for her
	brunoPhone.handle = nil
	if r := call(t, passkeySignIn, "POST", "/api/login/passkey", Me{}, PasskeySignIn{Credential: brunoPhone.sign(*wanted.Passkey)}); r.Code != http.StatusUnauthorized {
		t.Errorf("another account's passkey answered: %d", r.Code)
	}
	wanted = decode[SecondStepWanted](t, call(t, login, "POST", "/api/login", Me{}, map[string]string{"username": ada.Username, "password": testPassword}))
	// a presence alone, no PIN, is a second step
	adaPhone.flags = 0x01
	in := call(t, passkeySignIn, "POST", "/api/login/passkey", Me{}, PasskeySignIn{Credential: adaPhone.sign(*wanted.Passkey)})
	if in.Code != http.StatusOK || decode[Me](t, in).UserID != ada.UserID {
		t.Fatalf("the second step did not sign her in: %d %s", in.Code, in.Body)
	}
	if countOf(t, `select count(*) from security_events where kind = 'signin.passkey' and outcome = 'ok' and actor_id = $1 and target = 'password'`, ada.UserID) != 1 {
		t.Error("the security log does not say it came after the password")
	}
	// a code kept for a lost device still opens, after the password
	carla := w.withPassword("Carla")
	codes := w.addPasskey(carla, newTestDevice(t)).Codes
	code := call(t, login, "POST", "/api/login", Me{}, map[string]string{"username": carla.Username, "password": testPassword, "code": codes[0]})
	if code.Code != http.StatusOK {
		t.Errorf("a recovery code did not open: %d %s", code.Code, code.Body)
	}
}

// What another account, a script, or a browser left open may do to
// somebody's passkeys: nothing.
func TestPasskeysAreTheirPersonsOwn(t *testing.T) {
	passkeyServer(t)
	w := &world{t: t, ctx: context.Background()}
	t.Cleanup(w.cleanup)
	ada, bruno := w.withPassword("Ada"), w.withPassword("Bruno")
	added := w.addPasskey(ada, newTestDevice(t))
	id := strconv.FormatInt(added.Passkey.ID, 10)
	if r := call(t, renamePasskey, "PATCH", "/api/profile/passkeys/"+id, bruno, PasskeyName{Name: "mine now"}); r.Code != http.StatusNotFound {
		t.Errorf("renamed by another: %d", r.Code)
	}
	if r := call(t, removePasskey, "POST", "/api/profile/passkeys/"+id+"/remove", bruno, PasskeyRemove{Password: testPassword}); r.Code != http.StatusNotFound {
		t.Errorf("taken away by another: %d", r.Code)
	}
	// a browser left open takes nothing away without the password
	if r := call(t, removePasskey, "POST", "/api/profile/passkeys/"+id+"/remove", ada, PasskeyRemove{Password: "guess"}); r.Code != http.StatusForbidden {
		t.Errorf("taken away without the password: %d", r.Code)
	}
	// a challenge made for one account makes nothing for another
	options := decode[PasskeyOptions](t, call(t, beginPasskey, "POST", "/api/profile/passkeys/begin", ada, PasskeyBegin{Password: testPassword}))
	if r := call(t, addPasskey, "POST", "/api/profile/passkeys", bruno, PasskeyMade{Name: "x", Credential: newTestDevice(t).make(options)}); r.Code != http.StatusConflict {
		t.Errorf("a passkey made on another's challenge: %d", r.Code)
	}
	// nor does a sign-in's challenge make a passkey
	signin := decode[PasskeyOptions](t, call(t, beginPasskeySignIn, "POST", "/api/login/passkey/begin", Me{}, nil))
	if r := call(t, addPasskey, "POST", "/api/profile/passkeys", ada, PasskeyMade{Name: "x", Credential: newTestDevice(t).make(signin)}); r.Code != http.StatusConflict {
		t.Errorf("a passkey made on a sign-in's challenge: %d", r.Code)
	}
	if r := call(t, renamePasskey, "PATCH", "/api/profile/passkeys/"+id, ada, PasskeyName{Name: "  "}); r.Code != http.StatusBadRequest {
		t.Errorf("an empty name: %d", r.Code)
	}
	// every route is closed to tokens
	for _, route := range []string{"GET /api/profile/passkeys", "POST /api/profile/passkeys", "POST /api/profile/passkeys/begin",
		"PATCH /api/profile/passkeys/{id}", "POST /api/profile/passkeys/{id}/remove", "POST /api/login/passkey", "POST /api/login/passkey/begin",
		"GET /api/sso/second-step/passkey"} {
		if need, ok := tokenRoutes[route]; !ok || need != tokenNever {
			t.Errorf("%s is open to tokens", route)
		}
	}
}

// The last second step taken away takes its codes; the app's code turned
// off leaves the passkeys theirs; an admin helping somebody who lost every
// device takes everything.
func TestPasskeysAndTheCodesForALostDevice(t *testing.T) {
	passkeyServer(t)
	w := &world{t: t, ctx: context.Background()}
	t.Cleanup(w.cleanup)
	ada := w.withPassword("Ada")
	first := w.addPasskey(ada, newTestDevice(t))
	second := w.addPasskey(ada, newTestDevice(t))
	codes := func() int { return countOf(t, `select count(*) from recovery_codes where user_id = $1`, ada.UserID) }
	remove := func(id int64) {
		t.Helper()
		if r := call(t, removePasskey, "POST", "/api/profile/passkeys/"+strconv.FormatInt(id, 10)+"/remove", ada, PasskeyRemove{Password: testPassword}); r.Code != http.StatusOK {
			t.Fatalf("remove: %d %s", r.Code, r.Body)
		}
	}
	remove(first.Passkey.ID)
	if codes() != 10 {
		t.Error("the codes went with a passkey that was not the last")
	}
	// the app's code turned off leaves the codes to the passkey
	if err := clearTwoStep(context.Background(), ada.UserID, false); err != nil || codes() != 10 {
		t.Errorf("turning the app's code off took the codes: %v %d", err, codes())
	}
	remove(second.Passkey.ID)
	if codes() != 0 {
		t.Error("the codes stayed after the last second step went")
	}
	instance.requireTwoStep = secondstep.Everyone
	if !secondStepPending(context.Background(), ada) {
		t.Error("an account with no second step left owes none")
	}
	w.addPasskey(ada, newTestDevice(t))
	if err := clearTwoStep(context.Background(), ada.UserID, true); err != nil {
		t.Fatal(err)
	}
	if countOf(t, `select count(*) from passkeys where user_id = $1`, ada.UserID) != 0 || codes() != 0 {
		t.Error("an admin's taking the second step off left a passkey or its codes")
	}
	if countOf(t, `select count(*) from security_events where kind = 'passkey.removed' and actor_id = $1`, ada.UserID) != 2 {
		t.Error("the security log does not say each passkey went")
	}
}

// No PUBLIC_URL, no passkeys: nothing is offered, and nothing is made.
func TestNoPasskeysWithoutAName(t *testing.T) {
	passkeyServer(t)
	instance.publicURL = "http://10.0.0.5:8080"
	partyOnce = sync.OnceValues(func() (passkey.Party, error) { return passkey.PartyOf(instance.publicURL) })
	if passkeysOn() {
		t.Error("passkeys for an address with no name")
	}
	if r := call(t, beginPasskeySignIn, "POST", "/api/login/passkey/begin", Me{}, nil); r.Code != http.StatusNotFound {
		t.Errorf("a sign-in by passkey began: %d", r.Code)
	}
}

// PASSKEYS=second-step: a passkey is the step after the password and never
// the whole sign-in. No challenge is handed out for a sign-in by passkey
// alone, one handed out before the switch was turned opens nothing, the
// page is told not to offer it, and the second step goes on working.
func TestPasskeysOnlyAsTheSecondStep(t *testing.T) {
	passkeyServer(t)
	w := &world{t: t, ctx: context.Background()}
	t.Cleanup(w.cleanup)
	ada := w.withPassword("Ada")
	phone := newTestDevice(t)
	w.addPasskey(ada, phone)

	// a challenge taken while a passkey still signed in by itself
	before := decode[PasskeyOptions](t, call(t, beginPasskeySignIn, "POST", "/api/login/passkey/begin", Me{}, nil))
	instance.passkeys = policy.PasskeySecondStep

	if r := call(t, beginPasskeySignIn, "POST", "/api/login/passkey/begin", Me{}, nil); r.Code != http.StatusForbidden {
		t.Errorf("a challenge for a sign-in by passkey alone was handed out: %d %s", r.Code, r.Body)
	}
	if r := call(t, passkeySignIn, "POST", "/api/login/passkey", Me{}, PasskeySignIn{Credential: phone.sign(before)}); r.Code != http.StatusForbidden || len(r.Result().Cookies()) != 0 {
		t.Errorf("a passkey alone signed in past PASSKEYS=second-step: %d %s", r.Code, r.Body)
	}
	if countOf(t, `select count(*) from security_events where kind = 'signin.passkey' and outcome = 'failed' and reason = 'passkey alone refused'`) == 0 {
		t.Error("the refusal is not in the security log")
	}
	info := decode[Instance](t, call(t, readInstanceInfo, "GET", "/api/instance", Me{}, nil))
	if !info.Passkeys || info.PasskeySignIn {
		t.Errorf("the instance says passkeys %v, alone %v", info.Passkeys, info.PasskeySignIn)
	}

	// the step after the password is what a passkey is here, and it works
	door := call(t, login, "POST", "/api/login", Me{}, map[string]string{"username": ada.Username, "password": testPassword})
	wanted := decode[SecondStepWanted](t, door)
	if door.Code != http.StatusUnauthorized || wanted.Passkey == nil {
		t.Fatalf("no passkey asked after the password: %d %s", door.Code, door.Body)
	}
	in := call(t, passkeySignIn, "POST", "/api/login/passkey", Me{}, PasskeySignIn{Credential: phone.sign(*wanted.Passkey)})
	if in.Code != http.StatusOK || decode[Me](t, in).UserID != ada.UserID {
		t.Fatalf("the second step did not sign her in: %d %s", in.Code, in.Body)
	}

	// back to "sign-in", and a passkey is the whole sign-in again
	instance.passkeys = policy.PasskeySignIn
	options := decode[PasskeyOptions](t, call(t, beginPasskeySignIn, "POST", "/api/login/passkey/begin", Me{}, nil))
	if r := call(t, passkeySignIn, "POST", "/api/login/passkey", Me{}, PasskeySignIn{Credential: phone.sign(options)}); r.Code != http.StatusOK {
		t.Errorf("a passkey alone did not sign in once allowed again: %d %s", r.Code, r.Body)
	}
}
