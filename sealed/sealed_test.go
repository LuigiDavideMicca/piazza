package sealed

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"sort"
	"strings"
	"testing"
)

const (
	keyA = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"
	keyB = "ffeeddccbbaa99887766554433221100ffeeddccbbaa99887766554433221100"
	// what an authenticator's secret looks like
	plain = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP"
)

func ringOf(t *testing.T, current string, previous ...string) *Keyring {
	t.Helper()
	src, err := DataKey(current)
	if err != nil {
		t.Fatal(err)
	}
	var old []Source
	for _, p := range previous {
		s, err := DataKey(p)
		if err != nil {
			t.Fatal(err)
		}
		old = append(old, s)
	}
	k, err := New(src, old...)
	if err != nil {
		t.Fatal(err)
	}
	return k
}

func TestRoundTrip(t *testing.T) {
	k := ringOf(t, keyA)
	for _, value := range []string{plain, "", "x", strings.Repeat("long ", 2000), "non-ascii: è 世界 \x00 end"} {
		stored, err := k.Seal("users.totp_secret:7", value)
		if err != nil {
			t.Fatal(err)
		}
		if !Sealed(stored) || !strings.HasPrefix(stored, k.Marker()) {
			t.Fatalf("stored form %q does not say it is sealed with the current key", stored)
		}
		got, err := k.Open("users.totp_secret:7", stored)
		if err != nil || got != value {
			t.Fatalf("round trip of %d bytes: got %d bytes, err %v", len(value), len(got), err)
		}
	}
}

func TestStoredFormHidesThePlaintext(t *testing.T) {
	k := ringOf(t, keyA)
	stored, err := k.Seal("outgoing_hooks.secret:3", plain)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(stored, plain) {
		t.Fatal("the stored form contains the plaintext")
	}
	// nor under the encodings a careless construction would leave it in
	body := stored[strings.LastIndex(stored, ":")+1:]
	raw, err := base64.RawURLEncoding.DecodeString(body)
	if err != nil {
		t.Fatal(err)
	}
	for _, shape := range [][]byte{[]byte(plain), []byte(hex.EncodeToString([]byte(plain))), []byte(base64.StdEncoding.EncodeToString([]byte(plain)))} {
		if bytes.Contains(raw, shape) || strings.Contains(stored, string(shape)) {
			t.Fatal("the stored form contains the plaintext, encoded")
		}
	}
	// twelve bytes of nonce, the value, sixteen of tag
	if len(raw) != 12+len(plain)+16 {
		t.Fatalf("stored %d bytes for a value of %d", len(raw), len(plain))
	}
	// nor the key
	key, _ := hex.DecodeString(keyA)
	if bytes.Contains(raw, key) || strings.Contains(stored, keyA) {
		t.Fatal("the stored form contains the key")
	}
}

func TestWrongKeyIsRefused(t *testing.T) {
	stored, err := ringOf(t, keyA).Seal("p", plain)
	if err != nil {
		t.Fatal(err)
	}
	got, err := ringOf(t, keyB).Open("p", stored)
	if !errors.Is(err, ErrUnknownKey) || got != "" {
		t.Fatalf("opened with another key: %q, %v", got, err)
	}
	if strings.Contains(err.Error(), plain) || strings.Contains(err.Error(), stored) {
		t.Fatal("the error carries the value")
	}
	// the same key id under another key - written in by hand - opens nothing either
	other := ringOf(t, keyB)
	forged := other.Marker() + stored[len(other.Marker()):]
	if got, err := other.Open("p", forged); !errors.Is(err, ErrRefused) || got != "" {
		t.Fatalf("opened under another key's name: %q, %v", got, err)
	}
}

func TestTamperedIsRefused(t *testing.T) {
	k := ringOf(t, keyA)
	stored, err := k.Seal("p", plain)
	if err != nil {
		t.Fatal(err)
	}
	at := strings.LastIndex(stored, ":") + 1
	raw, _ := base64.RawURLEncoding.DecodeString(stored[at:])
	// every single bit, of the nonce, the ciphertext and the tag
	for i := range raw {
		for bit := 0; bit < 8; bit++ {
			changed := bytes.Clone(raw)
			changed[i] ^= 1 << bit
			got, err := k.Open("p", stored[:at]+base64.RawURLEncoding.EncodeToString(changed))
			if !errors.Is(err, ErrRefused) || got != "" {
				t.Fatalf("byte %d bit %d changed and it opened: %q, %v", i, bit, got, err)
			}
		}
	}
	for name, bad := range map[string]string{
		"cut short":     stored[:len(stored)-10],
		"no body":       stored[:at],
		"too short":     stored[:at] + "AAAA",
		"not base64":    stored[:at] + "!!!!" + stored[at+4:],
		"no key id":     prefix + stored[at:],
		"long key id":   prefix + "0123456789:" + stored[at:],
		"only a prefix": prefix,
		"with a tail":   stored + "AAAA",
	} {
		got, err := k.Open("p", bad)
		if err == nil || got != "" {
			t.Fatalf("%s: opened %q", name, got)
		}
		if !errors.Is(err, ErrMalformed) && !errors.Is(err, ErrRefused) && !errors.Is(err, ErrUnknownKey) {
			t.Fatalf("%s: %v", name, err)
		}
	}
}

func TestWrongPurposeIsRefused(t *testing.T) {
	k := ringOf(t, keyA)
	stored, err := k.Seal(Purpose("users.totp_secret", "7"), plain)
	if err != nil {
		t.Fatal(err)
	}
	for _, purpose := range []string{
		Purpose("users.totp_secret", "8"),       // another row
		Purpose("outgoing_hooks.secret", "7"),   // another column
		Purpose("users.totp_secret", ""),        // no row
		Purpose("users.totp_secret", "7") + " ", // nearly
		"",
	} {
		if got, err := k.Open(purpose, stored); !errors.Is(err, ErrRefused) || got != "" {
			t.Fatalf("sealed for one purpose, opened for %q: %q, %v", purpose, got, err)
		}
	}
	if got, err := k.Open(Purpose("users.totp_secret", "7"), stored); err != nil || got != plain {
		t.Fatalf("its own purpose: %v", err)
	}
}

func TestPlainValuePassesThrough(t *testing.T) {
	k := ringOf(t, keyA)
	for _, legacy := range []string{plain, "", "0123abcd", "enc", "enc:v0:abc", "ENC:V1:abc"} {
		got, err := k.Open("users.totp_secret:7", legacy)
		if err != nil || got != legacy {
			t.Fatalf("a value written before sealing: %q, %v", got, err)
		}
		if Sealed(legacy) {
			t.Fatalf("%q read as sealed", legacy)
		}
	}
	// and with no key at all, which is how an instance without one reads them
	var none *Keyring
	if got, err := none.Open("p", plain); err != nil || got != plain {
		t.Fatalf("no key, plain value: %q, %v", got, err)
	}
}

func TestNoKeySealsNothing(t *testing.T) {
	var none *Keyring
	if stored, err := none.Seal("p", plain); !errors.Is(err, ErrNoKey) || stored != "" {
		t.Fatalf("sealed without a key: %q, %v", stored, err)
	}
	sealedValue, _ := ringOf(t, keyA).Seal("p", plain)
	if got, err := none.Open("p", sealedValue); !errors.Is(err, ErrNoKey) || got != "" {
		t.Fatalf("opened without a key: %q, %v", got, err)
	}
	if none.Marker() != "" {
		t.Fatal("a marker without a key")
	}
	Use(nil)
	if _, err := Seal("p", plain); !errors.Is(err, ErrNoKey) {
		t.Fatalf("the process's own keyring, unset: %v", err)
	}
}

func TestRotation(t *testing.T) {
	old := ringOf(t, keyA)
	stored, err := old.Seal("p", plain)
	if err != nil {
		t.Fatal(err)
	}
	// the new key seals, the previous one still opens
	rotated := ringOf(t, keyB, keyA)
	got, err := rotated.Open("p", stored)
	if err != nil || got != plain {
		t.Fatalf("after rotation: %q, %v", got, err)
	}
	fresh, err := rotated.Seal("p", plain)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(fresh, rotated.Marker()) || strings.HasPrefix(fresh, old.Marker()) {
		t.Fatal("the previous key sealed")
	}
	if _, err := old.Open("p", fresh); !errors.Is(err, ErrUnknownKey) {
		t.Fatalf("the old key alone opened what the new one sealed: %v", err)
	}
	// once the previous key is taken away, what it sealed is gone
	if _, err := ringOf(t, keyB).Open("p", stored); !errors.Is(err, ErrUnknownKey) {
		t.Fatalf("without the previous key: %v", err)
	}
	// the current key named again among the previous ones is one key
	if twice := ringOf(t, keyA, keyA, keyA); len(twice.keys) != 1 {
		t.Fatalf("%d keys of one", len(twice.keys))
	}
}

func TestKeysAreRefusedWhenShortOrMalformed(t *testing.T) {
	for name, raw := range map[string]string{
		"empty":               "",
		"16 bytes of hex":     "000102030405060708090a0b0c0d0e0f",
		"31 bytes of hex":     keyA[:62],
		"24 bytes of base64":  base64.StdEncoding.EncodeToString(make([]byte, 24)),
		"a passphrase":        "correct horse battery staple, and then some more words",
		"odd hex":             keyA + "0",
		"base64 with garbage": base64.StdEncoding.EncodeToString(make([]byte, 32)) + "*",
	} {
		if _, err := DataKey(raw); err == nil {
			t.Errorf("%s: taken as a key", name)
		} else if raw != "" && strings.Contains(err.Error(), raw) {
			t.Errorf("%s: the refusal repeats the key", name)
		}
	}
	thirtyTwo := bytes.Repeat([]byte{0xfb, 0xff, 0x3e}, 11)[:32]
	for name, raw := range map[string]string{
		"hex":                  keyA,
		"upper hex":            strings.ToUpper(keyA),
		"base64":               base64.StdEncoding.EncodeToString(thirtyTwo),
		"base64 unpadded":      base64.RawStdEncoding.EncodeToString(thirtyTwo),
		"base64url":            base64.URLEncoding.EncodeToString(thirtyTwo),
		"base64url unpadded":   base64.RawURLEncoding.EncodeToString(thirtyTwo),
		"with space around it": "  " + keyA + "\n",
		"48 bytes":             base64.StdEncoding.EncodeToString(make([]byte, 48)),
	} {
		if _, err := DataKey(raw); err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}
	// every encoding of the same bytes is the same key
	a, _ := DataKey(base64.StdEncoding.EncodeToString(thirtyTwo))
	b, _ := DataKey(base64.RawURLEncoding.EncodeToString(thirtyTwo))
	c, _ := DataKey(hex.EncodeToString(thirtyTwo))
	ka, _ := New(a)
	kb, _ := New(b)
	kc, _ := New(c)
	if ka.Marker() != kb.Marker() || ka.Marker() != kc.Marker() {
		t.Fatal("one key in three encodings is three keys")
	}
	if _, err := SessionSecret("short"); err == nil {
		t.Error("a short SESSION_SECRET taken as a key")
	}
	if _, err := New(Source{}); err == nil {
		t.Error("a keyring made of nothing")
	}
}

func TestNoncesDoNotRepeat(t *testing.T) {
	k := ringOf(t, keyA)
	const many = 20000
	seen := make(map[string]bool, many)
	whole := make(map[string]bool, many)
	for i := 0; i < many; i++ {
		stored, err := k.Seal("p", plain)
		if err != nil {
			t.Fatal(err)
		}
		raw, err := base64.RawURLEncoding.DecodeString(stored[strings.LastIndex(stored, ":")+1:])
		if err != nil {
			t.Fatal(err)
		}
		nonce := string(raw[:12])
		if seen[nonce] {
			t.Fatalf("a nonce came twice in %d seals", i+1)
		}
		seen[nonce] = true
		if whole[stored] {
			t.Fatal("one value sealed twice is stored the same")
		}
		whole[stored] = true
	}
}

func env(vars map[string]string) func(string) string {
	return func(name string) string { return vars[name] }
}

func TestLoad(t *testing.T) {
	session := "a session secret of forty characters....."
	older := "the session secret there was before this."

	// nothing set but what every instance has: it works, and says so
	fromSession, note, err := Load(env(map[string]string{"SESSION_SECRET": session}))
	if err != nil || fromSession == nil || !strings.Contains(note, "SESSION_SECRET") || !strings.Contains(note, "DATA_KEY") {
		t.Fatalf("SESSION_SECRET alone: %v, note %q", err, note)
	}
	stored, err := fromSession.Seal("p", plain)
	if err != nil {
		t.Fatal(err)
	}

	// the same bytes as a DATA_KEY are another key: the labels keep them apart
	asData, _, err := Load(env(map[string]string{"DATA_KEY": hex.EncodeToString([]byte(session))}))
	if err != nil {
		t.Fatal(err)
	}
	if asData.Marker() == fromSession.Marker() {
		t.Fatal("SESSION_SECRET and DATA_KEY of the same bytes derive one key")
	}
	if _, err := asData.Open("p", stored); err == nil {
		t.Fatal("opened across the two derivations")
	}

	// a DATA_KEY is set on a running instance: it seals, and what the
	// SESSION_SECRET's key sealed still opens
	moved, note, err := Load(env(map[string]string{"DATA_KEY": keyA, "SESSION_SECRET": session}))
	if err != nil || note != "" {
		t.Fatalf("DATA_KEY set: %v, note %q", err, note)
	}
	if moved.Marker() == fromSession.Marker() {
		t.Fatal("DATA_KEY is set and SESSION_SECRET still seals")
	}
	if got, err := moved.Open("p", stored); err != nil || got != plain {
		t.Fatalf("what SESSION_SECRET sealed, after DATA_KEY is set: %v", err)
	}

	// SESSION_SECRET is rotated as borgo documents, with no DATA_KEY
	rotated, _, err := Load(env(map[string]string{"SESSION_SECRET": "the session secret that came after it all", "SESSION_SECRET_PREVIOUS": older + ", " + session}))
	if err != nil {
		t.Fatal(err)
	}
	if got, err := rotated.Open("p", stored); err != nil || got != plain {
		t.Fatalf("after SESSION_SECRET was rotated: %v", err)
	}

	// DATA_KEY rotated with DATA_KEY_PREVIOUS
	first, _, _ := Load(env(map[string]string{"DATA_KEY": keyA}))
	underA, _ := first.Seal("p", plain)
	second, _, err := Load(env(map[string]string{"DATA_KEY": keyB, "DATA_KEY_PREVIOUS": " " + keyA + " , "}))
	if err != nil {
		t.Fatal(err)
	}
	if got, err := second.Open("p", underA); err != nil || got != plain {
		t.Fatalf("DATA_KEY_PREVIOUS: %v", err)
	}
	if gone, _, _ := Load(env(map[string]string{"DATA_KEY": keyB})); gone == nil {
		t.Fatal("no keyring")
	} else if _, err := gone.Open("p", underA); !errors.Is(err, ErrUnknownKey) {
		t.Fatalf("the previous key left out: %v", err)
	}

	// refusals, each by the variable's name and never with the key in them
	for name, vars := range map[string]map[string]string{
		"DATA_KEY":          {"DATA_KEY": "tooshort", "SESSION_SECRET": session},
		"DATA_KEY_PREVIOUS": {"DATA_KEY": keyA, "DATA_KEY_PREVIOUS": keyB + ",0011"},
	} {
		ring, _, err := Load(env(vars))
		if err == nil || ring != nil || !strings.HasPrefix(err.Error(), name+":") {
			t.Errorf("%s: %v", name, err)
		} else if strings.Contains(err.Error(), "tooshort") || strings.Contains(err.Error(), "0011") {
			t.Errorf("%s: the refusal repeats the key", name)
		}
	}
	// a short DATA_KEY is not quietly replaced by the SESSION_SECRET's key
	if ring, _, err := Load(env(map[string]string{"DATA_KEY": keyA[:32], "SESSION_SECRET": session})); err == nil || ring != nil {
		t.Error("a short DATA_KEY fell back to SESSION_SECRET")
	}

	// neither: no keyring, a note, and no error - borgo boots without a
	// SESSION_SECRET too
	none, note, err := Load(env(nil))
	if err != nil || none != nil || note == "" {
		t.Fatalf("nothing set: ring %v, note %q, err %v", none, note, err)
	}
}

// a column, in memory
type fakeStore struct {
	rows     map[string]string
	pendings int
	replaces int
	// fail the nth Replace, counted from 1
	failAt int
	// changed behind the pass's back, between its read and its write
	meanwhile map[string]string
}

func (f *fakeStore) Pending(_ context.Context, marker, after string, limit int) ([]Entry, error) {
	f.pendings++
	var ids []string
	for id, v := range f.rows {
		if v != "" && !strings.HasPrefix(v, marker) && id > after {
			ids = append(ids, id)
		}
	}
	sort.Strings(ids)
	if len(ids) > limit {
		ids = ids[:limit]
	}
	out := make([]Entry, len(ids))
	for i, id := range ids {
		out[i] = Entry{ID: id, Value: f.rows[id]}
	}
	for id, v := range f.meanwhile {
		f.rows[id] = v
	}
	f.meanwhile = nil
	return out, nil
}

func (f *fakeStore) Replace(_ context.Context, changes []Change) error {
	f.replaces++
	if f.replaces == f.failAt {
		return errors.New("the database went away")
	}
	for _, c := range changes {
		if f.rows[c.ID] == c.Old {
			f.rows[c.ID] = c.New
		}
	}
	return nil
}

func TestSealStored(t *testing.T) {
	ctx := context.Background()
	const kind = "users.totp_secret"
	old := ringOf(t, keyA)
	k := ringOf(t, keyB, keyA)
	gone := ringOf(t, "aa"+keyA[2:])

	rows := map[string]string{}
	want := map[string]string{}
	for i := 0; i < 25; i++ {
		id := string(rune('a'+i/5)) + string(rune('a'+i%5))
		want[id] = plain + id
		switch i % 3 {
		case 0: // written before values were sealed
			rows[id] = want[id]
		case 1: // sealed with the key before this one
			rows[id], _ = old.Seal(Purpose(kind, id), want[id])
		case 2: // sealed already
			rows[id], _ = k.Seal(Purpose(kind, id), want[id])
		}
	}
	already := map[string]string{}
	for id, v := range rows {
		if strings.HasPrefix(v, k.Marker()) {
			already[id] = v
		}
	}
	rows["empty"] = ""
	// sealed with a key nobody has any more, and one moved here from another row
	rows["lost"], _ = gone.Seal(Purpose(kind, "lost"), "whatever it was")
	rows["moved"], _ = old.Seal(Purpose(kind, "ab"), "another row's")
	lost, moved := rows["lost"], rows["moved"]

	store := &fakeStore{rows: rows}
	var told []string
	report, err := k.SealStored(ctx, kind, store, 4, func(id string, err error) {
		told = append(told, id)
		if strings.Contains(err.Error(), "whatever") || strings.Contains(err.Error(), lost) {
			t.Error("the reason carries the value")
		}
	})
	if err != nil {
		t.Fatal(err)
	}
	if report.Sealed != 9 || report.Rekeyed != 8 || report.Unreadable != 2 {
		t.Fatalf("report %+v", report)
	}
	sort.Strings(told)
	if strings.Join(told, ",") != "lost,moved" {
		t.Fatalf("told of %v", told)
	}
	for id, value := range want {
		stored := rows[id]
		if !strings.HasPrefix(stored, k.Marker()) || strings.Contains(stored, value) {
			t.Fatalf("row %s is not sealed with the current key", id)
		}
		if got, err := k.Open(Purpose(kind, id), stored); err != nil || got != value {
			t.Fatalf("row %s: %v", id, err)
		}
	}
	for id, v := range already {
		if rows[id] != v {
			t.Fatalf("row %s was sealed already and was written again", id)
		}
	}
	if rows["lost"] != lost || rows["moved"] != moved || rows["empty"] != "" {
		t.Fatal("a row that could not be opened, or an empty one, was written over")
	}

	// again: nothing to do but look past the two it cannot open
	store.replaces = 0
	report, err = k.SealStored(ctx, kind, store, 4, nil)
	if err != nil || report.Sealed != 0 || report.Rekeyed != 0 || report.Unreadable != 2 || store.replaces != 0 {
		t.Fatalf("a second pass: %+v, %d writes, %v", report, store.replaces, err)
	}
}

func TestSealStoredInterruptedAndRaced(t *testing.T) {
	ctx := context.Background()
	const kind = "outgoing_hooks.secret"
	k := ringOf(t, keyA)
	rows := map[string]string{}
	for i := 0; i < 10; i++ {
		rows[string(rune('0'+i))] = plain
	}
	// the second batch is not written: the first stays, the rest is as it was
	store := &fakeStore{rows: rows, failAt: 2}
	report, err := k.SealStored(ctx, kind, store, 3, nil)
	if err == nil || report.Sealed != 3 {
		t.Fatalf("interrupted: %+v, %v", report, err)
	}
	sealedRows := 0
	for _, v := range rows {
		if Sealed(v) {
			sealedRows++
		} else if v != plain {
			t.Fatal("a row is neither as it was nor sealed")
		}
	}
	if sealedRows != 3 {
		t.Fatalf("%d rows sealed after one batch of three", sealedRows)
	}
	// the next boot finishes it
	store.failAt = 0
	report, err = k.SealStored(ctx, kind, store, 3, nil)
	if err != nil || report.Sealed != 7 {
		t.Fatalf("resumed: %+v, %v", report, err)
	}
	for id, v := range rows {
		if got, err := k.Open(Purpose(kind, id), v); err != nil || got != plain || !Sealed(v) {
			t.Fatalf("row %s after the second pass: %v", id, err)
		}
	}

	// somebody sets a new secret while the pass holds the old one: theirs stays
	raced := &fakeStore{rows: map[string]string{"1": plain, "2": plain}, meanwhile: map[string]string{"1": "set meanwhile"}}
	if _, err := k.SealStored(ctx, kind, raced, 10, nil); err != nil {
		t.Fatal(err)
	}
	if raced.rows["1"] != "set meanwhile" {
		t.Fatal("a value changed meanwhile was written over with the old one")
	}
	if got, err := k.Open(Purpose(kind, "2"), raced.rows["2"]); err != nil || got != plain || !Sealed(raced.rows["2"]) {
		t.Fatalf("the row beside it was not sealed: %v", err)
	}

	// a context that is over stops it between batches
	stopped, cancel := context.WithCancel(ctx)
	cancel()
	more := &fakeStore{rows: map[string]string{"1": plain, "2": plain, "3": plain}}
	if _, err := k.SealStored(stopped, kind, more, 1, nil); !errors.Is(err, context.Canceled) {
		t.Fatalf("a cancelled pass: %v", err)
	}

	var none *Keyring
	if _, err := none.SealStored(ctx, kind, more, 1, nil); !errors.Is(err, ErrNoKey) {
		t.Fatalf("a pass with no key: %v", err)
	}
}
