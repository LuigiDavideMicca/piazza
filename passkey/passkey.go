// Package passkey is what the server checks of a passkey (WebAuthn Level 3),
// apart from anything that reads a database: that what a browser hands back
// was made for this server, for the challenge it was given, by the key it
// says, and, at sign-in, signed by a key kept for the account.
//
// Only what piazza needs is here, on purpose. No attestation is asked for
// ("none"): the server does not decide which makers of authenticators it
// trusts, so it has nothing to check one with, and a statement it could not
// check would only be something more to parse. The public key is taken as the
// browser hands it over, in the form every browser that makes passkeys can
// give (AuthenticatorAttestationResponse.getPublicKey), and is checked to be
// the key the authenticator put in its own data. Three kinds of key are
// taken: ES256, EdDSA and RS256, which are what authenticators make.
package passkey

import (
	"bytes"
	"crypto"
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/subtle"
	"crypto/x509"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"net/url"
	"strings"
)

// The kinds of key, by their COSE numbers, in the order a browser is asked
// to prefer them.
const (
	ES256 = -7
	RS256 = -257
	EdDSA = -8
)

// Algorithms is what a browser is offered when a passkey is made.
var Algorithms = []int{ES256, EdDSA, RS256}

// what the flags byte of the authenticator's data says
const (
	flagUserPresent  = 0x01
	flagUserVerified = 0x04
	flagBackupAble   = 0x08
	flagBackedUp     = 0x10
	flagAttested     = 0x40
)

// the longest credential id the standard allows
const maxCredentialID = 1023

// ErrRefused is every refusal of this package: what is wrong is in the
// words, for the server's log, and never for the person, who is told only
// that it did not work.
var ErrRefused = errors.New("passkey: refused")

func refused(format string, args ...any) error {
	return fmt.Errorf("%w: %s", ErrRefused, fmt.Sprintf(format, args...))
}

// Encoding is how WebAuthn's bytes travel as text: base64url, no padding.
var Encoding = base64.RawURLEncoding

// Decode reads base64url with or without its padding, as browsers and
// password managers differ.
func Decode(s string) ([]byte, error) {
	return Encoding.DecodeString(strings.TrimRight(s, "="))
}

// Challenge is 32 random bytes: what the browser is asked to have signed.
func Challenge() []byte {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		panic(err) // no randomness is no server
	}
	return raw
}

// Party is this server as a passkey knows it.
type Party struct {
	// the host name a passkey is made for: the host of PUBLIC_URL
	ID string
	// where the page that asks must be: the origin of PUBLIC_URL
	Origin string
}

// PartyOf reads PUBLIC_URL. A passkey is bound to a name, never to an
// address: a server with no name has none to give.
func PartyOf(publicURL string) (Party, error) {
	u, err := url.Parse(strings.TrimSpace(publicURL))
	if err != nil || u.Host == "" || (u.Scheme != "https" && u.Scheme != "http") {
		return Party{}, fmt.Errorf("passkey: PUBLIC_URL %q is not an address a passkey can be made for", publicURL)
	}
	host := strings.ToLower(u.Hostname())
	if strings.Contains(host, ":") || isNumeric(host) {
		return Party{}, fmt.Errorf("passkey: PUBLIC_URL names a number, %q: a passkey needs a host name", host)
	}
	return Party{ID: host, Origin: strings.ToLower(u.Scheme) + "://" + strings.ToLower(u.Host)}, nil
}

func isNumeric(host string) bool {
	return strings.Trim(host, "0123456789.") == ""
}

// what the browser writes of the ceremony, signed with the rest
type clientData struct {
	Type        string `json:"type"`
	Challenge   string `json:"challenge"`
	Origin      string `json:"origin"`
	CrossOrigin bool   `json:"crossOrigin"`
}

// checkClientData is steps 7 to 11 of registration and 10 to 14 of an
// assertion: the kind of ceremony, the challenge, and where it was asked.
func checkClientData(raw []byte, kind string, challenge []byte, p Party) error {
	var c clientData
	if err := json.Unmarshal(raw, &c); err != nil {
		return refused("client data is not json")
	}
	if c.Type != kind {
		return refused("client data is of type %q, not %q", c.Type, kind)
	}
	got, err := Decode(c.Challenge)
	if err != nil || len(challenge) == 0 || subtle.ConstantTimeCompare(got, challenge) != 1 {
		return refused("not the challenge that was given")
	}
	if c.Origin != p.Origin {
		return refused("asked from %q, not from %q", c.Origin, p.Origin)
	}
	// a page of this server inside another site's frame is not this server
	if c.CrossOrigin {
		return refused("asked from inside a frame")
	}
	return nil
}

// authenticatorData is the part of what the authenticator signs that says
// for which server, with whom present, and how many times it has signed
type authenticatorData struct {
	flags byte
	count uint32
	// only when a credential is made
	credentialID []byte
	rest         []byte
}

func readAuthenticatorData(raw []byte, p Party) (authenticatorData, error) {
	var a authenticatorData
	if len(raw) < 37 {
		return a, refused("authenticator data is %d bytes", len(raw))
	}
	want := sha256.Sum256([]byte(p.ID))
	if subtle.ConstantTimeCompare(raw[:32], want[:]) != 1 {
		return a, refused("made for another server")
	}
	a.flags = raw[32]
	a.count = binary.BigEndian.Uint32(raw[33:37])
	if a.flags&flagUserPresent == 0 {
		return a, refused("nobody was present")
	}
	// backed up and not able to be is a contradiction, and the standard
	// says to refuse it
	if a.flags&flagBackedUp != 0 && a.flags&flagBackupAble == 0 {
		return a, refused("backed up and not backup-eligible")
	}
	if a.flags&flagAttested != 0 {
		// aaguid (16), the length of the credential id (2), the id, the key
		if len(raw) < 55 {
			return a, refused("attested credential data is cut short")
		}
		n := int(binary.BigEndian.Uint16(raw[53:55]))
		if n == 0 || n > maxCredentialID || len(raw) < 55+n {
			return a, refused("a credential id of %d bytes", n)
		}
		a.credentialID = raw[55 : 55+n]
		a.rest = raw[55+n:]
	}
	return a, nil
}

// Registration is what a browser hands back when a passkey is made.
type Registration struct {
	// the credential's id, as the browser names it (rawId)
	ID []byte
	// clientDataJSON
	ClientData []byte
	// getAuthenticatorData()
	AuthenticatorData []byte
	// getPublicKey(): SubjectPublicKeyInfo, DER
	PublicKey []byte
	// getPublicKeyAlgorithm()
	Algorithm int
}

// Credential is a passkey as it is kept.
type Credential struct {
	ID        []byte
	PublicKey []byte
	Algorithm int
	Count     uint32
	// it may be copied to the person's other devices, and it has been
	BackupEligible bool
	BackedUp       bool
	// a fingerprint or a PIN was asked when it was made
	UserVerified bool
}

// VerifyRegistration checks a passkey being made, for the challenge that
// was given, and returns what is to be kept.
func VerifyRegistration(p Party, challenge []byte, in Registration) (Credential, error) {
	if err := checkClientData(in.ClientData, "webauthn.create", challenge, p); err != nil {
		return Credential{}, err
	}
	a, err := readAuthenticatorData(in.AuthenticatorData, p)
	if err != nil {
		return Credential{}, err
	}
	if a.credentialID == nil {
		return Credential{}, refused("no credential in the authenticator data")
	}
	if !bytes.Equal(a.credentialID, in.ID) {
		return Credential{}, refused("the credential named is not the one the authenticator made")
	}
	key, err := parseKey(in.PublicKey, in.Algorithm)
	if err != nil {
		return Credential{}, err
	}
	// the key handed over is the key the authenticator wrote, in its own
	// encoding (COSE): every number of it is found there, as it is
	if !inCOSE(key, a.rest) {
		return Credential{}, refused("the public key is not the one in the authenticator data")
	}
	return Credential{
		ID: append([]byte(nil), in.ID...), PublicKey: append([]byte(nil), in.PublicKey...), Algorithm: in.Algorithm, Count: a.count,
		BackupEligible: a.flags&flagBackupAble != 0, BackedUp: a.flags&flagBackedUp != 0, UserVerified: a.flags&flagUserVerified != 0,
	}, nil
}

// parseKey reads a public key and holds it to its kind: a P-256 key for
// ES256, an Ed25519 one for EdDSA, an RSA one of at least 2048 bits for RS256.
func parseKey(der []byte, algorithm int) (crypto.PublicKey, error) {
	key, err := x509.ParsePKIXPublicKey(der)
	if err != nil {
		return nil, refused("the public key does not read: %v", err)
	}
	switch k := key.(type) {
	case *ecdsa.PublicKey:
		if algorithm == ES256 && k.Curve == elliptic.P256() {
			return k, nil
		}
	case ed25519.PublicKey:
		if algorithm == EdDSA {
			return k, nil
		}
	case *rsa.PublicKey:
		if algorithm == RS256 && k.N.BitLen() >= 2048 {
			return k, nil
		}
	}
	return nil, refused("a key of type %T for algorithm %d", key, algorithm)
}

// inCOSE says whether the numbers of a key appear in the authenticator's
// encoding of it. A COSE key holds each coordinate, or the modulus and the
// exponent, as a byte string of its own, so each is found whole.
func inCOSE(key crypto.PublicKey, cose []byte) bool {
	if len(cose) == 0 {
		return false
	}
	switch k := key.(type) {
	case *ecdsa.PublicKey:
		x, y := make([]byte, 32), make([]byte, 32)
		k.X.FillBytes(x)
		k.Y.FillBytes(y)
		return bytes.Contains(cose, x) && bytes.Contains(cose, y)
	case ed25519.PublicKey:
		return bytes.Contains(cose, k)
	case *rsa.PublicKey:
		return bytes.Contains(cose, k.N.Bytes()) && bytes.Contains(cose, big.NewInt(int64(k.E)).Bytes())
	}
	return false
}

// Assertion is what a browser hands back when a passkey signs somebody in.
type Assertion struct {
	ID                []byte
	ClientData        []byte
	AuthenticatorData []byte
	Signature         []byte
	// the account the passkey was made for, as it was told then; may be
	// empty when the server named the passkeys it would take
	UserHandle []byte
}

// Signed is what a sign-in with a passkey learned, to be kept.
type Signed struct {
	Count        uint32
	BackedUp     bool
	UserVerified bool
}

// ErrCloned is a signature counter that went back: two copies of a key
// that should exist once. The standard leaves what to do to the server;
// this one refuses, and says so in the security log.
var ErrCloned = fmt.Errorf("%w: the signature counter went back", ErrRefused)

// VerifyAssertion checks a sign-in with a kept passkey, for the challenge
// that was given. needVerified asks that a fingerprint or a PIN was asked
// too, as it must be where the passkey is the whole sign-in.
func VerifyAssertion(p Party, challenge []byte, kept Credential, in Assertion, needVerified bool) (Signed, error) {
	if subtle.ConstantTimeCompare(in.ID, kept.ID) != 1 {
		return Signed{}, refused("not the credential that was kept")
	}
	if err := checkClientData(in.ClientData, "webauthn.get", challenge, p); err != nil {
		return Signed{}, err
	}
	a, err := readAuthenticatorData(in.AuthenticatorData, p)
	if err != nil {
		return Signed{}, err
	}
	verified := a.flags&flagUserVerified != 0
	if needVerified && !verified {
		return Signed{}, refused("the person was not verified")
	}
	key, err := parseKey(kept.PublicKey, kept.Algorithm)
	if err != nil {
		return Signed{}, err
	}
	hash := sha256.Sum256(in.ClientData)
	message := append(append([]byte(nil), in.AuthenticatorData...), hash[:]...)
	if !verify(key, message, in.Signature) {
		return Signed{}, refused("the signature is not right")
	}
	// a counter of zero is an authenticator that keeps none, as synced
	// passkeys do; one that keeps one only ever goes up
	if (a.count != 0 || kept.Count != 0) && a.count <= kept.Count {
		return Signed{}, ErrCloned
	}
	return Signed{Count: a.count, BackedUp: a.flags&flagBackedUp != 0, UserVerified: verified}, nil
}

func verify(key crypto.PublicKey, message, signature []byte) bool {
	switch k := key.(type) {
	case *ecdsa.PublicKey:
		sum := sha256.Sum256(message)
		return ecdsa.VerifyASN1(k, sum[:], signature)
	case ed25519.PublicKey:
		return ed25519.Verify(k, message, signature)
	case *rsa.PublicKey:
		sum := sha256.Sum256(message)
		return rsa.VerifyPKCS1v15(k, crypto.SHA256, sum[:], signature) == nil
	}
	return false
}

// Transports keeps the ways a browser may reach an authenticator that the
// standard names, and nothing else: they are handed back to browsers as hints.
func Transports(said []string) []string {
	known := map[string]bool{"usb": true, "nfc": true, "ble": true, "internal": true, "hybrid": true, "smart-card": true}
	out := []string{}
	for _, t := range said {
		if known[t] && len(out) < 6 && !contains(out, t) {
			out = append(out, t)
		}
	}
	return out
}

func contains(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}
