package api

import (
	"context"
	"crypto/subtle"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/lang"
	"piazza/passkey"
	"piazza/policy"
)

// Passkeys: a key a phone, a computer or a security key makes for this
// server and keeps, and signs with when asked. One is a second step beside
// the authenticator app's six digits, counted as one by REQUIRE_TWO_STEP,
// and, with a fingerprint or a PIN asked by the device, a whole sign-in of
// its own. What the server checks is in piazza/passkey; what is here keeps
// them, hands out the challenges and signs people in.
//
// A passkey is made for a name, the host of PUBLIC_URL: a server with no
// PUBLIC_URL offers none, and says so.

const (
	// how long a browser has to answer a challenge
	passkeyWait = 5 * time.Minute
	// the most passkeys one account keeps
	passkeysMost = 20
)

var partyOnce = sync.OnceValues(func() (passkey.Party, error) {
	return passkey.PartyOf(instance.publicURL)
})

// passkeysOn says whether this server can make passkeys at all: it has a
// public address with a name in it
func passkeysOn() bool {
	_, err := partyOnce()
	return err == nil
}

const passkeysOff = "this server makes no passkeys: it needs a PUBLIC_URL with a name in it"

// passkeysAlone says whether a passkey signs somebody in by itself here.
// PASSKEYS=second-step keeps it to the step after a password: the sign-in
// page then offers no passkey before the password, fills none in as the
// name is typed, and the api refuses the challenge for one and the answer
// to one that somebody kept from before the switch was turned.
func passkeysAlone() bool {
	return passkeysOn() && instance.passkeys != policy.PasskeySecondStep
}

const passkeysSecondOnly = "a passkey here is the step after your password: sign in with the password first"

// what a browser is asked, for making a passkey or for signing with one.
// The pages turn it into what navigator.credentials takes (lib/passkey.ts)
type PasskeyOptions struct {
	// what to sign, base64url
	Challenge string `json:"challenge"`
	RPID      string `json:"rpId"`
	// making one: the account it is for, as the passkey will know it
	UserID          string `json:"userId,omitempty"`
	UserName        string `json:"userName,omitempty"`
	UserDisplayName string `json:"userDisplayName,omitempty"`
	// making one: the passkeys the account has, not to be made twice on one
	// device. Signing: the ones that may sign, or none for any of this server's
	Credentials []PasskeyRef `json:"credentials"`
	// "required" where the passkey is the whole sign-in
	UserVerification string `json:"userVerification"`
	Algorithms       []int  `json:"algorithms,omitempty"`
	TimeoutMS        int    `json:"timeoutMs"`
}

type PasskeyRef struct {
	ID         string   `json:"id"`
	Transports []string `json:"transports"`
}

// what a browser hands back, every part base64url
type PasskeyCredential struct {
	ID                string `json:"id"`
	ClientDataJSON    string `json:"clientDataJSON"`
	AuthenticatorData string `json:"authenticatorData"`
	// signing in
	Signature  string `json:"signature,omitempty"`
	UserHandle string `json:"userHandle,omitempty"`
	// making one
	PublicKey  string   `json:"publicKey,omitempty"`
	Algorithm  int      `json:"algorithm,omitempty"`
	Transports []string `json:"transports,omitempty"`
}

// each part read, and none longer than any authenticator writes
func (c PasskeyCredential) read(name string, max int) ([]byte, bool) {
	var raw string
	switch name {
	case "id":
		raw = c.ID
	case "client":
		raw = c.ClientDataJSON
	case "data":
		raw = c.AuthenticatorData
	case "signature":
		raw = c.Signature
	case "handle":
		raw = c.UserHandle
	case "key":
		raw = c.PublicKey
	}
	if len(raw) > max*2 {
		return nil, false
	}
	out, err := passkey.Decode(raw)
	return out, err == nil && len(out) <= max
}

type PasskeyEntry struct {
	ID        int64      `json:"id"`
	Name      string     `json:"name"`
	CreatedAt time.Time  `json:"createdAt"`
	LastUsed  *time.Time `json:"lastUsed"`
	// may be on the person's other devices too, as a synced passkey is
	Synced bool `json:"synced"`
}

type PasskeyList struct {
	Passkeys []PasskeyEntry `json:"passkeys"`
	// the account has a password, which is asked before a passkey is made
	// or taken away; without one, a sign-in of the last few minutes is
	Password bool `json:"password"`
	// this server can make them
	On bool `json:"on"`
}

type PasskeyBegin struct {
	Password string `json:"password"`
}

type PasskeyMade struct {
	Name       string            `json:"name"`
	Credential PasskeyCredential `json:"credential"`
}

type PasskeyAdded struct {
	Passkey PasskeyEntry `json:"passkey"`
	// the account had no second step until now: the codes for the day the
	// passkey is lost, shown once
	Codes []string `json:"codes"`
}

type PasskeyName struct {
	Name string `json:"name"`
}

type PasskeyRemove struct {
	Password string `json:"password"`
}

type PasskeySignIn struct {
	Credential PasskeyCredential `json:"credential"`
}

// ---------------------------------------------------------------------------
// challenges

// newChallenge keeps what a browser is about to be asked to sign, and for
// what. What ran out is taken away on the way: the table holds only the
// challenges of the last five minutes.
func newChallenge(ctx context.Context, purpose string, userID int64, via string) ([]byte, error) {
	if _, err := db.DB.ExecContext(ctx, `delete from passkey_challenges where expires_at < now()`); err != nil {
		borgo.LogContext(ctx).Error("passkeys: old challenges were not taken away", "err", err)
	}
	challenge := passkey.Challenge()
	_, err := db.DB.ExecContext(ctx,
		`insert into passkey_challenges (challenge, purpose, user_id, via, expires_at) values ($1, $2, $3, $4, now() + $5::interval)`,
		challenge, purpose, nullID(userID), via, passkeyWait.String())
	return challenge, err
}

// takeChallenge finds the challenge a browser's answer is for, and takes it
// away: one challenge is one answer, right or wrong. Nothing is found for
// one that ran out, was answered already, or was given for something else.
func takeChallenge(ctx context.Context, clientData []byte, purposes ...string) (challenge []byte, purpose string, userID int64, via string, ok bool) {
	var said struct {
		Challenge string `json:"challenge"`
	}
	if json.Unmarshal(clientData, &said) != nil {
		return nil, "", 0, "", false
	}
	challenge, err := passkey.Decode(said.Challenge)
	if err != nil || len(challenge) != 32 {
		return nil, "", 0, "", false
	}
	var user sql.NullInt64
	err = db.DB.QueryRowContext(ctx,
		`delete from passkey_challenges where challenge = $1 and purpose = any($2) and expires_at > now() returning purpose, user_id, via`,
		challenge, purposes).Scan(&purpose, &user, &via)
	if err != nil {
		return nil, "", 0, "", false
	}
	return challenge, purpose, user.Int64, via, true
}

// handleOf is the name an account's passkeys know it by, made the first
// time it is asked for
func handleOf(ctx context.Context, userID int64) ([]byte, error) {
	if _, err := db.DB.ExecContext(ctx,
		`insert into passkey_handles (user_id, handle) values ($1, $2) on conflict (user_id) do nothing`,
		userID, passkey.Challenge()); err != nil {
		return nil, err
	}
	var handle []byte
	err := db.DB.QueryRowContext(ctx, `select handle from passkey_handles where user_id = $1`, userID).Scan(&handle)
	return handle, err
}

// the passkeys an account has, as a browser is told of them
func refsOf(ctx context.Context, userID int64) ([]PasskeyRef, error) {
	rows, err := db.DB.QueryContext(ctx, `select credential_id, transports from passkeys where user_id = $1 order by id`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []PasskeyRef{}
	for rows.Next() {
		var id []byte
		var transports []string
		if err := rows.Scan(&id, &transports); err != nil {
			return nil, err
		}
		out = append(out, PasskeyRef{ID: passkey.Encoding.EncodeToString(id), Transports: passkey.Transports(transports)})
	}
	return out, rows.Err()
}

// signingOptions is what a browser is asked when a passkey signs somebody
// in: for one account (a second step), or for anybody (userID 0)
func signingOptions(ctx context.Context, purpose string, userID int64, via string) (PasskeyOptions, error) {
	party, err := partyOnce()
	if err != nil {
		return PasskeyOptions{}, err
	}
	refs := []PasskeyRef{}
	if userID != 0 {
		if refs, err = refsOf(ctx, userID); err != nil {
			return PasskeyOptions{}, err
		}
	}
	challenge, err := newChallenge(ctx, purpose, userID, via)
	if err != nil {
		return PasskeyOptions{}, err
	}
	verification := "preferred"
	if purpose == "sign-in" {
		verification = "required"
	}
	return PasskeyOptions{
		Challenge: passkey.Encoding.EncodeToString(challenge), RPID: party.ID, Credentials: refs,
		UserVerification: verification, TimeoutMS: int(passkeyWait / time.Millisecond),
	}, nil
}

// ---------------------------------------------------------------------------
// one's own passkeys

func hasPassword(hash string) bool { return hash != "" && hash != "!" }

// confirmed asks for the password before what changes how an account is
// signed into: whoever found a browser left open does not add a way in of
// their own, nor take away the owner's. An account made by the identity
// provider has no password, and is asked for a sign-in of the last ten
// minutes instead. Returns false having answered.
func confirmed(w http.ResponseWriter, r *http.Request, me Me, password, kind string) bool {
	if !throttleUser(w, me.UserID, "password", 10, time.Hour, "too many attempts") {
		return false
	}
	_, hash, err := loadProfile(r, me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read your account")
		return false
	}
	if !hasPassword(hash) {
		var fresh bool
		if err := db.DB.QueryRowContext(r.Context(),
			`select exists (select 1 from sessions where id = $1 and user_id = $2 and revoked_at is null and created_at > now() - interval '10 minutes')`,
			me.SID, me.UserID).Scan(&fresh); err != nil || !fresh || me.SID == "" {
			fail(w, http.StatusForbidden, "sign out and in again, then do this within ten minutes")
			return false
		}
		return true
	}
	var matches bool
	if !borgo.WithHashSlot(w, r, func() { matches = borgo.DefaultHasher().Verify(password, hash) }) {
		return false
	}
	if !matches {
		audit(r, Event{Kind: kind, Failed: true, Reason: "wrong password"})
		failField(w, http.StatusForbidden, "password", "that is not your password")
		return false
	}
	return true
}

func passkeyName(raw string) (string, bool) {
	name := strings.Join(strings.FieldsFunc(raw, func(c rune) bool { return unicode.IsSpace(c) || unicode.IsControl(c) }), " ")
	return name, name != "" && utf8.RuneCountInString(name) <= 60
}

func listPasskeys(ctx context.Context, userID int64) ([]PasskeyEntry, error) {
	rows, err := db.DB.QueryContext(ctx,
		`select id, name, created_at, last_used_at, backed_up from passkeys where user_id = $1 order by created_at, id`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []PasskeyEntry{}
	for rows.Next() {
		var p PasskeyEntry
		if err := rows.Scan(&p.ID, &p.Name, &p.CreatedAt, &p.LastUsed, &p.Synced); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

//borgo:route GET /api/profile/passkeys
func readPasskeys(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	list, err := listPasskeys(r.Context(), me.UserID)
	_, hash, err2 := loadProfile(r, me.UserID)
	if err != nil || err2 != nil {
		fail(w, http.StatusInternalServerError, "could not read your passkeys")
		return
	}
	borgo.JSON(w, http.StatusOK, PasskeyList{Passkeys: list, Password: hasPassword(hash), On: passkeysOn()})
}

// The first half of making a passkey: the password, and what the browser
// is to ask the device.
//
//borgo:route POST /api/profile/passkeys/begin
func beginPasskey(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	party, err := partyOnce()
	if err != nil {
		fail(w, http.StatusNotFound, passkeysOff)
		return
	}
	in, err := borgo.Bind[PasskeyBegin](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if !confirmed(w, r, me, in.Password, "passkey.added") {
		return
	}
	refs, err := refsOf(r.Context(), me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not begin")
		return
	}
	if len(refs) >= passkeysMost {
		fail(w, http.StatusConflict, lang.Say("an account keeps at most {n} passkeys: take one away first", "n", passkeysMost))
		return
	}
	handle, err := handleOf(r.Context(), me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not begin")
		return
	}
	challenge, err := newChallenge(r.Context(), "register", me.UserID, "")
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not begin")
		return
	}
	borgo.JSON(w, http.StatusOK, PasskeyOptions{
		Challenge: passkey.Encoding.EncodeToString(challenge), RPID: party.ID,
		UserID: passkey.Encoding.EncodeToString(handle), UserName: me.Username, UserDisplayName: me.DisplayName,
		Credentials: refs, UserVerification: "preferred", Algorithms: passkey.Algorithms,
		TimeoutMS: int(passkeyWait / time.Millisecond),
	})
}

// The second half: what the device made, checked and kept. Where it is the
// account's first second step, the other browsers are signed out as when
// the app's code is turned on, and the codes for a lost device are made.
//
//borgo:route POST /api/profile/passkeys
func addPasskey(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	party, err := partyOnce()
	if err != nil {
		fail(w, http.StatusNotFound, passkeysOff)
		return
	}
	if !throttleUser(w, me.UserID, "two-step", 20, time.Hour, "too many attempts") {
		return
	}
	in, err := borgo.Bind[PasskeyMade](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	name, ok := passkeyName(in.Name)
	if !ok {
		failField(w, http.StatusBadRequest, "name", "give it a name of up to 60 characters")
		return
	}
	id, okID := in.Credential.read("id", 1023)
	client, okClient := in.Credential.read("client", 4096)
	data, okData := in.Credential.read("data", 4096)
	key, okKey := in.Credential.read("key", 2048)
	if !okID || !okClient || !okData || !okKey {
		fail(w, http.StatusBadRequest, "that passkey could not be read: try again")
		return
	}
	challenge, _, owner, _, found := takeChallenge(r.Context(), client, "register")
	if !found || owner != me.UserID {
		fail(w, http.StatusConflict, "that took too long, or was begun elsewhere: begin again")
		return
	}
	made, err := passkey.VerifyRegistration(party, challenge, passkey.Registration{
		ID: id, ClientData: client, AuthenticatorData: data, PublicKey: key, Algorithm: in.Credential.Algorithm,
	})
	if err != nil {
		borgo.Log(r).Error(fmt.Sprintf("passkeys: one made by user %d was refused", me.UserID), "err", err)
		fail(w, http.StatusBadRequest, "that passkey was not made for this server: try again")
		return
	}
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not keep it")
		return
	}
	defer tx.Rollback()
	// whether this is the account's first second step, read under the lock
	// of its row: two passkeys made at once make one set of codes
	var first bool
	var count int
	if err := tx.QueryRowContext(r.Context(),
		`select u.totp_enabled_at is null and not exists (select 1 from passkeys p where p.user_id = u.id),
		        (select count(*) from passkeys p where p.user_id = u.id)
		   from users u where u.id = $1 for update`, me.UserID).Scan(&first, &count); err != nil {
		fail(w, http.StatusInternalServerError, "could not keep it")
		return
	}
	if count >= passkeysMost {
		fail(w, http.StatusConflict, lang.Say("an account keeps at most {n} passkeys: take one away first", "n", passkeysMost))
		return
	}
	var entry PasskeyEntry
	err = tx.QueryRowContext(r.Context(),
		`insert into passkeys (user_id, credential_id, public_key, algorithm, sign_count, transports, backup_eligible, backed_up, name)
		 values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
		 on conflict (credential_id) do nothing
		 returning id, name, created_at, last_used_at, backed_up`,
		me.UserID, made.ID, made.PublicKey, made.Algorithm, int64(made.Count), passkey.Transports(in.Credential.Transports),
		made.BackupEligible, made.BackedUp, name).Scan(&entry.ID, &entry.Name, &entry.CreatedAt, &entry.LastUsed, &entry.Synced)
	if errors.Is(err, sql.ErrNoRows) {
		fail(w, http.StatusConflict, "that passkey is kept already")
		return
	}
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not keep it")
		return
	}
	codes := []string{}
	if first {
		codes = newRecoveryCodes()
		_, err = tx.ExecContext(r.Context(), `delete from recovery_codes where user_id = $1`, me.UserID)
		for _, code := range codes {
			if err == nil {
				_, err = tx.ExecContext(r.Context(), `insert into recovery_codes (user_id, hash) values ($1, $2)`, me.UserID, recoveryHash(code))
			}
		}
	}
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, "could not keep it")
		return
	}
	if first {
		// every other browser signed in with the password alone is signed out
		if err := revokeSessions(w, r, me, ""); err != nil {
			borgo.Log(r).Error("passkeys: other sessions were not closed", "err", err)
		}
		// and the owner is told, as when the app's code is turned on
		sendRescue(r.Context(), me.UserID)
	}
	audit(r, Event{Kind: "passkey.added", Target: name})
	borgo.JSON(w, http.StatusCreated, PasskeyAdded{Passkey: entry, Codes: codes})
}

//borgo:route PATCH /api/profile/passkeys/{id}
func renamePasskey(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		fail(w, http.StatusNotFound, "no such passkey of yours")
		return
	}
	in, err := borgo.Bind[PasskeyName](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	name, ok := passkeyName(in.Name)
	if !ok {
		failField(w, http.StatusBadRequest, "name", "give it a name of up to 60 characters")
		return
	}
	res, err := db.DB.ExecContext(r.Context(), `update passkeys set name = $1 where id = $2 and user_id = $3`, name, id, me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not rename it")
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		fail(w, http.StatusNotFound, "no such passkey of yours")
		return
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// Taking a passkey away takes the password, as turning the app's code off
// does. The last second step gone, the codes for a lost device go with it.
//
//borgo:route POST /api/profile/passkeys/{id}/remove
func removePasskey(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		fail(w, http.StatusNotFound, "no such passkey of yours")
		return
	}
	in, err := borgo.Bind[PasskeyRemove](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if !confirmed(w, r, me, in.Password, "passkey.removed") {
		return
	}
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not take it away")
		return
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(r.Context(), `select 1 from users where id = $1 for update`, me.UserID); err != nil {
		fail(w, http.StatusInternalServerError, "could not take it away")
		return
	}
	var name string
	err = tx.QueryRowContext(r.Context(), `delete from passkeys where id = $1 and user_id = $2 returning name`, id, me.UserID).Scan(&name)
	if errors.Is(err, sql.ErrNoRows) {
		fail(w, http.StatusNotFound, "no such passkey of yours")
		return
	}
	if err == nil {
		_, err = tx.ExecContext(r.Context(),
			`delete from recovery_codes c using users u
			  where c.user_id = $1 and u.id = $1 and u.totp_enabled_at is null
			    and not exists (select 1 from passkeys p where p.user_id = $1)`, me.UserID)
	}
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, "could not take it away")
		return
	}
	// where REQUIRE_TWO_STEP asks this account for a second step and that
	// was its last, its sockets hold nothing until it has one again
	recheckSockets(me.UserID)
	audit(r, Event{Kind: "passkey.removed", Target: name})
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// ---------------------------------------------------------------------------
// signing in

// For a sign-in by passkey alone: what the browser is to ask any device
// that keeps one for this server. Nobody is named, and nothing is said of
// who has passkeys here.
//
//borgo:route POST /api/login/passkey/begin
func beginPasskeySignIn(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if !passkeysOn() {
		fail(w, http.StatusNotFound, passkeysOff)
		return
	}
	if providerOnly() {
		fail(w, http.StatusForbidden, providerOnlyWords)
		return
	}
	if !passkeysAlone() {
		fail(w, http.StatusForbidden, passkeysSecondOnly)
		return
	}
	// a challenge is a row, for five minutes: an address asks for a few.
	// Not a guess at anything - no signature can be guessed - so it is
	// counted only where RATE_LIMITS counts
	if !throttleIP(w, r, "passkey-begin", 30, time.Minute, "too many attempts") {
		return
	}
	options, err := signingOptions(r.Context(), "sign-in", 0, "")
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not begin")
		return
	}
	borgo.JSON(w, http.StatusOK, options)
}

// what is known of the passkey that signed, and of its account
type keptPasskey struct {
	id       int64
	userID   int64
	handle   []byte
	cred     passkey.Credential
	name     string
	me       Me
	language string
	usable   bool
}

func passkeyByCredential(ctx context.Context, credentialID []byte) (keptPasskey, error) {
	var k keptPasskey
	var count int64
	err := db.DB.QueryRowContext(ctx,
		`select p.id, p.user_id, coalesce(h.handle, ''::bytea), p.public_key, p.algorithm, p.sign_count, p.name,
		        u.username, u.display_name, u.language, u.suspended_at is null
		   from passkeys p join users u on u.id = p.user_id left join passkey_handles h on h.user_id = p.user_id
		  where p.credential_id = $1`, credentialID).Scan(&k.id, &k.userID, &k.handle, &k.cred.PublicKey, &k.cred.Algorithm, &count, &k.name,
		&k.me.Username, &k.me.DisplayName, &k.language, &k.usable)
	k.cred.ID, k.cred.Count = credentialID, uint32(count)
	k.me.UserID, k.me.Lang = k.userID, k.language
	return k, err
}

// verifyPasskey checks an answer against the challenge it was for and the
// passkey it names, and keeps what it learned. whose, when not 0, is the
// only account whose passkey may answer. The reason, when it is refused, is
// a few fixed words for the security log.
func verifyPasskey(r *http.Request, in PasskeyCredential, challenge []byte, whose int64, needVerified bool) (keptPasskey, string) {
	id, okID := in.read("id", 1023)
	client, okClient := in.read("client", 4096)
	data, okData := in.read("data", 4096)
	signature, okSig := in.read("signature", 1024)
	handle, okHandle := in.read("handle", 64)
	if !okID || !okClient || !okData || !okSig || !okHandle {
		return keptPasskey{}, "unreadable"
	}
	party, err := partyOnce()
	if err != nil {
		return keptPasskey{}, "passkeys off"
	}
	k, err := passkeyByCredential(r.Context(), id)
	if err != nil {
		return keptPasskey{}, "unknown passkey"
	}
	if whose != 0 && k.userID != whose {
		return k, "another account's passkey"
	}
	// signing in by passkey alone, the device names the account; it must be
	// the account the passkey was made for
	if (whose == 0 || len(handle) > 0) && (len(k.handle) == 0 || subtle.ConstantTimeCompare(handle, k.handle) != 1) {
		return k, "another account's passkey"
	}
	signed, err := passkey.VerifyAssertion(party, challenge, k.cred, passkey.Assertion{
		ID: id, ClientData: client, AuthenticatorData: data, Signature: signature, UserHandle: handle,
	}, needVerified)
	if errors.Is(err, passkey.ErrCloned) {
		return k, "counter went back"
	}
	if err != nil {
		borgo.Log(r).Error(fmt.Sprintf("passkeys: a sign-in with passkey %d was refused", k.id), "err", err)
		return k, "wrong signature"
	}
	// kept only if it is still ahead: two answers with one count, one wins
	res, err := db.DB.ExecContext(r.Context(),
		`update passkeys set sign_count = $2, backed_up = $3, last_used_at = now() where id = $1 and ($2 = 0 or sign_count < $2)`,
		k.id, int64(signed.Count), signed.BackedUp)
	if err != nil {
		return k, "not kept"
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return k, "counter went back"
	}
	if !k.usable {
		return k, "suspended"
	}
	return k, ""
}

// The answer of a passkey at the door: a sign-in by passkey alone, or the
// second step after a right password. Which, the challenge it answers says.
//
//borgo:route POST /api/login/passkey
func passkeySignIn(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if !passkeysOn() {
		fail(w, http.StatusNotFound, passkeysOff)
		return
	}
	if !throttleIP(w, r, "passkey-signin", 30, time.Minute, "too many attempts") {
		return
	}
	in, err := borgo.Bind[PasskeySignIn](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	client, ok := in.Credential.read("client", 4096)
	if !ok {
		fail(w, http.StatusBadRequest, "that passkey could not be read: try again")
		return
	}
	challenge, purpose, whose, via, found := takeChallenge(r.Context(), client, "sign-in", "second-step")
	if !found || (purpose == "second-step" && via != "password") {
		audit(r, Event{Kind: "signin.passkey", Failed: true, Nobody: true, Reason: "ran out of time"})
		fail(w, http.StatusUnauthorized, "that sign-in ran out of time: begin it again")
		return
	}
	if purpose == "second-step" {
		// six tries in five minutes, the same count as the app's codes: the
		// two share the guesses
		if ok, wait := limits.allow("second-step|user|"+strconv.FormatInt(whose, 10), 6, 5*time.Minute); !ok {
			audit(r, Event{Kind: "signin.passkey", Failed: true, Reason: "too many tries", Nobody: true, Subject: whose, Target: "password"})
			w.Header().Set("Retry-After", strconv.Itoa(int(wait/time.Second)+1))
			fail(w, http.StatusTooManyRequests, "too many codes tried: wait a few minutes")
			return
		}
	}
	if providerOnly() && purpose == "sign-in" {
		fail(w, http.StatusForbidden, providerOnlyWords)
		return
	}
	// a challenge handed out before PASSKEYS was turned to "second-step"
	// is good for five minutes more: it opens nothing once the switch is on
	if purpose == "sign-in" && !passkeysAlone() {
		audit(r, Event{Kind: "signin.passkey", Failed: true, Nobody: true, Reason: "passkey alone refused"})
		fail(w, http.StatusForbidden, passkeysSecondOnly)
		return
	}
	k, why := verifyPasskey(r, in.Credential, challenge, whose, purpose == "sign-in")
	target := ""
	if purpose == "second-step" {
		target = "password"
	}
	if why != "" {
		audit(r, Event{Kind: "signin.passkey", Failed: true, Reason: why, Nobody: true, Subject: k.userID, Target: target})
		fail(w, http.StatusUnauthorized, "that passkey did not sign you in")
		return
	}
	// SIGNIN=provider: a passkey after the password is the second step of
	// the way in kept for the instance's admins, and nothing more
	if providerOnly() && !breakGlass(k.me.Username) {
		fail(w, http.StatusForbidden, providerOnlyWords)
		return
	}
	me := k.me
	me.SID = randomHex(16)
	if err := borgo.SetSession(w, me, auth.MaxAge); err != nil {
		fail(w, http.StatusInternalServerError, "could not sign you in")
		return
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`insert into sessions (id, user_id, user_agent, ip) values ($1, $2, $3, $4) on conflict (id) do nothing`,
		me.SID, me.UserID, cutTo(r.UserAgent(), 200), borgo.ClientIP(r)); err != nil {
		borgo.Log(r).Error("session row", "err", err)
	}
	if providerOnly() {
		borgo.Log(r).Warn(fmt.Sprintf("sign-in: @%s signed in with a password, past SIGNIN=provider", me.Username))
		if _, err := db.DB.ExecContext(context.WithoutCancel(r.Context()),
			`insert into admin_actions (admin_id, admin_name, action, target) values ($1, $2, $3, '')`,
			me.UserID, "@"+me.Username, "signed in with a password, past SIGNIN=provider"); err != nil {
			borgo.Log(r).Error("admin log: a sign-in past SIGNIN=provider was not recorded", "err", err)
		}
	}
	audit(r, Event{Kind: "signin.passkey", Actor: me.UserID, Target: target})
	borgo.JSON(w, http.StatusOK, me)
}

// secondStepPasskey is what the 401 after a right password carries for an
// account with passkeys: the challenge for one of them. nil for an account
// with none, or a server that makes none.
func secondStepPasskey(ctx context.Context, userID int64, via string) *PasskeyOptions {
	if !passkeysOn() {
		return nil
	}
	var any bool
	if err := db.DB.QueryRowContext(ctx, `select exists (select 1 from passkeys where user_id = $1)`, userID).Scan(&any); err != nil || !any {
		return nil
	}
	options, err := signingOptions(ctx, "second-step", userID, via)
	if err != nil {
		borgo.LogContext(ctx).Error("passkeys: no challenge for a second step", "err", err)
		return nil
	}
	return &options
}

// what the 401 after a right password says
type SecondStepWanted struct {
	Error string `json:"error"`
	Field string `json:"field"`
	// the account has passkeys: what the browser asks one of them
	Passkey *PasskeyOptions `json:"passkey,omitempty"`
}

// The challenge for a passkey of somebody the identity provider has just
// named, where SSO_SECOND_STEP is "piazza": asked by the page that waits
// for their second step, under the cookie it holds.
//
//borgo:route GET /api/sso/second-step/passkey
func ssoSecondStepPasskey(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if !anyProvider() || !passkeysOn() {
		fail(w, http.StatusNotFound, passkeysOff)
		return
	}
	var token string
	if c, err := r.Cookie(ssoStepCookie); err == nil {
		token = c.Value
	}
	waiting, ok := ssoWaiterOf(token)
	if !ok {
		fail(w, http.StatusUnauthorized, "that sign-in ran out of time: begin it again")
		return
	}
	if !throttleUser(w, waiting.me.UserID, "passkey-begin", 30, time.Minute, "too many attempts") {
		return
	}
	options := secondStepPasskey(r.Context(), waiting.me.UserID, "provider")
	if options == nil {
		fail(w, http.StatusNotFound, "you have no passkey here")
		return
	}
	borgo.JSON(w, http.StatusOK, *options)
}

// passkeyAfterProvider checks the passkey that answered for somebody the
// provider named, for ssoSecondStep
func passkeyAfterProvider(r *http.Request, in PasskeyCredential, userID int64) string {
	client, ok := in.read("client", 4096)
	if !ok {
		return "unreadable"
	}
	challenge, _, whose, via, found := takeChallenge(r.Context(), client, "second-step")
	if !found || via != "provider" || whose != userID {
		return "ran out of time"
	}
	_, why := verifyPasskey(r, in, challenge, userID, false)
	return why
}

// ---------------------------------------------------------------------------
// for the rest of the api

// what an export of one's account says of one's passkeys: never a key
type exportedPasskey struct {
	Name      string     `json:"name"`
	CreatedAt time.Time  `json:"createdAt"`
	LastUsed  *time.Time `json:"lastUsed,omitempty"`
	Synced    bool       `json:"synced"`
}

func exportPasskeys(ctx context.Context, userID int64) ([]exportedPasskey, error) {
	list, err := listPasskeys(ctx, userID)
	out := make([]exportedPasskey, 0, len(list))
	for _, p := range list {
		out = append(out, exportedPasskey{Name: p.Name, CreatedAt: p.CreatedAt, LastUsed: p.LastUsed, Synced: p.Synced})
	}
	return out, err
}
