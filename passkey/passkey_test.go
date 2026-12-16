package passkey

import (
	"crypto"
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/binary"
	"encoding/json"
	"errors"
	"testing"
)

var here = Party{ID: "chat.example.test", Origin: "https://chat.example.test"}

// an authenticator in a test: one key, the data it signs, and what a
// browser around it would hand back
type authenticator struct {
	t         *testing.T
	algorithm int
	signer    crypto.Signer
	id        []byte
	count     uint32
	flags     byte
	rpID      string
	// keeps no signature counter, as a synced passkey does
	noCounter bool
}

func newAuthenticator(t *testing.T, algorithm int) *authenticator {
	t.Helper()
	var signer crypto.Signer
	var err error
	switch algorithm {
	case ES256:
		signer, err = ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	case EdDSA:
		_, signer, err = ed25519.GenerateKey(rand.Reader)
	case RS256:
		signer, err = rsa.GenerateKey(rand.Reader, 2048)
	}
	if err != nil {
		t.Fatal(err)
	}
	id := make([]byte, 32)
	rand.Read(id)
	return &authenticator{t: t, algorithm: algorithm, signer: signer, id: id, flags: flagUserPresent | flagUserVerified, rpID: here.ID}
}

// the key as COSE writes it, as the authenticator puts it in its data
func (a *authenticator) cose() []byte {
	switch k := a.signer.Public().(type) {
	case *ecdsa.PublicKey:
		x, y := make([]byte, 32), make([]byte, 32)
		k.X.FillBytes(x)
		k.Y.FillBytes(y)
		out := []byte{0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20}
		out = append(out, x...)
		out = append(out, 0x22, 0x58, 0x20)
		return append(out, y...)
	case ed25519.PublicKey:
		out := []byte{0xa4, 0x01, 0x01, 0x03, 0x27, 0x20, 0x06, 0x21, 0x58, 0x20}
		return append(out, k...)
	case *rsa.PublicKey:
		out := []byte{0xa4, 0x01, 0x03, 0x03, 0x39, 0x01, 0x00, 0x20, 0x59, 0x01, 0x00}
		out = append(out, k.N.Bytes()...)
		return append(out, 0x21, 0x43, 0x01, 0x00, 0x01)
	}
	a.t.Fatal("no key")
	return nil
}

func (a *authenticator) spki() []byte {
	der, err := x509.MarshalPKIXPublicKey(a.signer.Public())
	if err != nil {
		a.t.Fatal(err)
	}
	return der
}

func (a *authenticator) data(attested bool) []byte {
	rp := sha256.Sum256([]byte(a.rpID))
	out := append([]byte(nil), rp[:]...)
	flags := a.flags
	if attested {
		flags |= flagAttested
	}
	out = append(out, flags)
	out = binary.BigEndian.AppendUint32(out, a.count)
	if attested {
		out = append(out, make([]byte, 16)...)
		out = binary.BigEndian.AppendUint16(out, uint16(len(a.id)))
		out = append(out, a.id...)
		out = append(out, a.cose()...)
	}
	return out
}

func clientJSON(kind string, challenge []byte, origin string) []byte {
	raw, _ := json.Marshal(map[string]any{"type": kind, "challenge": Encoding.EncodeToString(challenge), "origin": origin, "crossOrigin": false})
	return raw
}

func (a *authenticator) register(challenge []byte) Registration {
	return Registration{ID: a.id, ClientData: clientJSON("webauthn.create", challenge, here.Origin), AuthenticatorData: a.data(true), PublicKey: a.spki(), Algorithm: a.algorithm}
}

func (a *authenticator) sign(challenge []byte, origin string) Assertion {
	if !a.noCounter {
		a.count++
	}
	data := a.data(false)
	client := clientJSON("webauthn.get", challenge, origin)
	return a.signOver(data, client)
}

func (a *authenticator) signOver(data, client []byte) Assertion {
	hash := sha256.Sum256(client)
	message := append(append([]byte(nil), data...), hash[:]...)
	var sig []byte
	var err error
	switch a.algorithm {
	case EdDSA:
		sig, err = a.signer.Sign(rand.Reader, message, crypto.Hash(0))
	default:
		sum := sha256.Sum256(message)
		sig, err = a.signer.Sign(rand.Reader, sum[:], crypto.SHA256)
	}
	if err != nil {
		a.t.Fatal(err)
	}
	return Assertion{ID: a.id, ClientData: client, AuthenticatorData: data, Signature: sig}
}

func TestEachKindOfKeyIsMadeAndSignsIn(t *testing.T) {
	for _, algorithm := range Algorithms {
		a := newAuthenticator(t, algorithm)
		challenge := Challenge()
		kept, err := VerifyRegistration(here, challenge, a.register(challenge))
		if err != nil {
			t.Fatalf("%d: made: %v", algorithm, err)
		}
		if kept.Algorithm != algorithm || string(kept.ID) != string(a.id) || !kept.UserVerified {
			t.Errorf("%d: kept %+v", algorithm, kept)
		}
		challenge = Challenge()
		signed, err := VerifyAssertion(here, challenge, kept, a.sign(challenge, here.Origin), true)
		if err != nil {
			t.Fatalf("%d: signed in: %v", algorithm, err)
		}
		if signed.Count != 1 {
			t.Errorf("%d: count %d", algorithm, signed.Count)
		}
	}
}

func TestARegistrationIsRefused(t *testing.T) {
	a := newAuthenticator(t, ES256)
	other := newAuthenticator(t, ES256)
	challenge := Challenge()
	cases := map[string]func(r *Registration){
		"another challenge": func(r *Registration) { r.ClientData = clientJSON("webauthn.create", Challenge(), here.Origin) },
		"another site": func(r *Registration) {
			r.ClientData = clientJSON("webauthn.create", challenge, "https://chat.example.test.evil.test")
		},
		"a sign-in, not a make":  func(r *Registration) { r.ClientData = clientJSON("webauthn.get", challenge, here.Origin) },
		"another key handed in":  func(r *Registration) { r.PublicKey = other.spki() },
		"another credential":     func(r *Registration) { r.ID = other.id },
		"the wrong algorithm":    func(r *Registration) { r.Algorithm = EdDSA },
		"a key that is not one":  func(r *Registration) { r.PublicKey = []byte("not a key") },
		"data cut short":         func(r *Registration) { r.AuthenticatorData = r.AuthenticatorData[:40] },
		"client data not json":   func(r *Registration) { r.ClientData = []byte("{") },
		"no credential attested": func(r *Registration) { r.AuthenticatorData = a.data(false) },
		"made for another server": func(r *Registration) {
			b := *a
			b.rpID = "example.test"
			r.AuthenticatorData = b.data(true)
		},
		"nobody present": func(r *Registration) {
			b := *a
			b.flags = 0
			r.AuthenticatorData = b.data(true)
		},
		"backed up but not able to be": func(r *Registration) {
			b := *a
			b.flags = flagUserPresent | flagBackedUp
			r.AuthenticatorData = b.data(true)
		},
		"inside a frame": func(r *Registration) {
			raw, _ := json.Marshal(map[string]any{"type": "webauthn.create", "challenge": Encoding.EncodeToString(challenge), "origin": here.Origin, "crossOrigin": true})
			r.ClientData = raw
		},
	}
	for name, change := range cases {
		r := a.register(challenge)
		change(&r)
		if _, err := VerifyRegistration(here, challenge, r); !errors.Is(err, ErrRefused) {
			t.Errorf("%s: %v", name, err)
		}
	}
	if _, err := VerifyRegistration(here, nil, a.register(nil)); !errors.Is(err, ErrRefused) {
		t.Errorf("no challenge given: %v", err)
	}
}

func TestAWeakKeyIsRefused(t *testing.T) {
	small, err := rsa.GenerateKey(rand.Reader, 1024)
	if err != nil {
		t.Fatal(err)
	}
	der, _ := x509.MarshalPKIXPublicKey(&small.PublicKey)
	if _, err := parseKey(der, RS256); err == nil {
		t.Error("a 1024-bit key was taken")
	}
	p384, _ := ecdsa.GenerateKey(elliptic.P384(), rand.Reader)
	der, _ = x509.MarshalPKIXPublicKey(&p384.PublicKey)
	if _, err := parseKey(der, ES256); err == nil {
		t.Error("a P-384 key was taken as ES256")
	}
}

func TestASignInIsRefused(t *testing.T) {
	a := newAuthenticator(t, ES256)
	challenge := Challenge()
	kept, err := VerifyRegistration(here, challenge, a.register(challenge))
	if err != nil {
		t.Fatal(err)
	}
	other := newAuthenticator(t, ES256)
	cases := map[string]func() Assertion{
		"another challenge": func() Assertion { return a.sign(Challenge(), here.Origin) },
		"another site":      func() Assertion { return a.sign(challenge, "https://evil.test") },
		"another key's signature": func() Assertion {
			impostor := *other
			impostor.id = a.id
			return impostor.sign(challenge, here.Origin)
		},
		"another credential": func() Assertion {
			s := a.sign(challenge, here.Origin)
			s.ID = append([]byte{a.id[0] ^ 0xff}, a.id[1:]...)
			return s
		},
		"a signature changed": func() Assertion {
			s := a.sign(challenge, here.Origin)
			s.Signature[len(s.Signature)-1] ^= 1
			return s
		},
		"the data changed after signing": func() Assertion {
			s := a.sign(challenge, here.Origin)
			s.AuthenticatorData[32] |= flagBackupAble
			return s
		},
		"a make, not a sign-in": func() Assertion {
			return a.signOver(a.data(false), clientJSON("webauthn.create", challenge, here.Origin))
		},
		"nobody verified, where it is asked": func() Assertion {
			a.flags = flagUserPresent
			defer func() { a.flags = flagUserPresent | flagUserVerified }()
			return a.sign(challenge, here.Origin)
		},
	}
	for name, make := range cases {
		if _, err := VerifyAssertion(here, challenge, kept, make(), true); !errors.Is(err, ErrRefused) {
			t.Errorf("%s: %v", name, err)
		}
	}
	// presence alone is enough where the passkey is a second step
	a.flags = flagUserPresent
	if _, err := VerifyAssertion(here, challenge, kept, a.sign(challenge, here.Origin), false); err != nil {
		t.Errorf("a second step without a PIN: %v", err)
	}
}

func TestACounterThatGoesBackIsACopy(t *testing.T) {
	a := newAuthenticator(t, ES256)
	challenge := Challenge()
	kept, err := VerifyRegistration(here, challenge, a.register(challenge))
	if err != nil {
		t.Fatal(err)
	}
	signed, err := VerifyAssertion(here, challenge, kept, a.sign(challenge, here.Origin), true)
	if err != nil {
		t.Fatal(err)
	}
	kept.Count = signed.Count
	a.count = 0 // the copy has signed once since it was copied
	if _, err := VerifyAssertion(here, challenge, kept, a.sign(challenge, here.Origin), true); !errors.Is(err, ErrCloned) {
		t.Errorf("a counter that went back: %v", err)
	}
	// one that keeps no counter at all, as a synced passkey does, is fine
	synced := newAuthenticator(t, ES256)
	synced.noCounter = true
	kept, _ = VerifyRegistration(here, challenge, synced.register(challenge))
	for range 3 {
		if _, err := VerifyAssertion(here, challenge, kept, synced.sign(challenge, here.Origin), true); err != nil {
			t.Errorf("a passkey with no counter: %v", err)
		}
	}
}

func TestThePartyIsTheHostOfThePublicAddress(t *testing.T) {
	for raw, want := range map[string]Party{
		"https://chat.example.test":       {ID: "chat.example.test", Origin: "https://chat.example.test"},
		"https://Chat.Example.test:8443/": {ID: "chat.example.test", Origin: "https://chat.example.test:8443"},
		"http://localhost:4630":           {ID: "localhost", Origin: "http://localhost:4630"},
	} {
		got, err := PartyOf(raw)
		if err != nil || got != want {
			t.Errorf("%q: %+v %v", raw, got, err)
		}
	}
	for _, raw := range []string{"", "chat.example.test", "https://10.0.0.1", "http://[::1]:4630", "ftp://chat.example.test"} {
		if _, err := PartyOf(raw); err == nil {
			t.Errorf("%q made a party", raw)
		}
	}
}

func TestOnlyKnownTransportsAreKept(t *testing.T) {
	got := Transports([]string{"internal", "hybrid", "internal", "<script>", "usb"})
	if len(got) != 3 || got[0] != "internal" || got[1] != "hybrid" || got[2] != "usb" {
		t.Errorf("got %q", got)
	}
}

func FuzzAuthenticatorDataNeverPanics(f *testing.F) {
	a := newAuthenticator(&testing.T{}, ES256)
	f.Add(a.data(true))
	f.Add(a.data(false))
	f.Fuzz(func(t *testing.T, raw []byte) {
		readAuthenticatorData(raw, here)
	})
}
