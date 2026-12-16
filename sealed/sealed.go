// Package sealed keeps the secrets piazza must be able to read back - the
// secret an authenticator app shares, what an outgoing webhook is signed
// with, the key towards push services, what a browser gave to be written
// to - out of the database's plain sight. A dump, a backup or a replica
// holds them sealed, and the key is not in the database: it comes from the
// environment.
//
// What is stored says what it is:
//
//	enc:v1:<key id>:<base64url(nonce | ciphertext | tag)>
//
// AES-256-GCM, a random nonce for each value. The purpose - which column,
// which row - is authenticated with it, so a sealed value copied into
// another column or onto another row opens nowhere. The key id is eight hex
// digits derived from the key, there to tell which key sealed a value
// without trying it; it says nothing else about the key.
//
// A value that does not begin with enc:v1: was written before values were
// sealed, and Open gives it back as it is: reads keep working while the
// rows that are still plain are sealed (SealStored).
package sealed

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"sync"
)

const (
	prefix = "enc:v1:"
	// the least a key is made from, in bytes: a DATA_KEY once decoded, a
	// SESSION_SECRET as it is written
	MinKeyBytes = 32

	// what the key is derived for. Two labels, so that the key made from
	// SESSION_SECRET is not the one the same bytes would make as a DATA_KEY,
	// and neither is the key that signs the cookies
	labelDataKey       = "piazza sealed v1: DATA_KEY"
	labelSessionSecret = "piazza sealed v1: SESSION_SECRET"
	labelID            = " key id"
)

var (
	// ErrNoKey: there is nothing to seal or open with. Nothing is ever
	// written plain for want of a key.
	ErrNoKey = errors.New("no key to seal with: set DATA_KEY or SESSION_SECRET")
	// ErrUnknownKey: the value was sealed with a key that is neither the
	// current one nor one of the previous ones.
	ErrUnknownKey = errors.New("sealed with a key this server does not have: is DATA_KEY the one it was sealed with, or the old one in DATA_KEY_PREVIOUS?")
	// ErrRefused: the key is known and the value does not open under it. It
	// was changed, or it was sealed for another column or row.
	ErrRefused = errors.New("the sealed value does not open: it was changed, or moved from where it was sealed")
	// ErrMalformed: it begins as a sealed value and is not one.
	ErrMalformed = errors.New("the sealed value is cut short or not in the form enc:v1")
)

// Source is what a key is derived from.
type Source struct {
	secret []byte
	label  string
}

// DataKey reads a DATA_KEY: hex or base64, at least 32 bytes once decoded.
// The error names the length it found and never the key.
func DataKey(encoded string) (Source, error) {
	encoded = strings.TrimSpace(encoded)
	raw, ok := decode(encoded)
	if !ok {
		return Source{}, errors.New("it is neither hex nor base64 (openssl rand -base64 32)")
	}
	if len(raw) < MinKeyBytes {
		return Source{}, fmt.Errorf("it decodes to %d bytes, and a key is at least %d (openssl rand -base64 32)", len(raw), MinKeyBytes)
	}
	return Source{secret: raw, label: labelDataKey}, nil
}

// SessionSecret makes a source of a SESSION_SECRET, for an instance that
// set no DATA_KEY. The key derived is not the one that signs cookies.
func SessionSecret(secret string) (Source, error) {
	if len(secret) < MinKeyBytes {
		return Source{}, fmt.Errorf("it is %d bytes, and a key is at least %d", len(secret), MinKeyBytes)
	}
	return Source{secret: []byte(secret), label: labelSessionSecret}, nil
}

// hex when it is all hex digits, base64 in either alphabet otherwise. A
// string of hex digits is read as hex even where it would also be base64:
// one reading for one string, whichever tool wrote it
func decode(s string) ([]byte, bool) {
	if s == "" {
		return nil, false
	}
	if raw, err := hex.DecodeString(s); err == nil {
		return raw, true
	}
	unpadded := strings.TrimRight(s, "=")
	for _, enc := range []*base64.Encoding{base64.RawStdEncoding, base64.RawURLEncoding} {
		if raw, err := enc.Strict().DecodeString(unpadded); err == nil {
			return raw, true
		}
	}
	return nil, false
}

type key struct {
	id   string
	aead cipher.AEAD
	// what it was derived from: the files' keys and the words' are derived
	// from the same source under labels of their own (files.go)
	src Source
}

// Keyring seals with its first key and opens with any of them.
type Keyring struct {
	keys []key
	// the keys of the files, derived the first time they are asked for
	filesOnce sync.Once
	files     *Files
}

// New makes a keyring that seals with current and still opens what the
// previous ones sealed. A previous source equal to the current one, or
// named twice, is kept once.
func New(current Source, previous ...Source) (*Keyring, error) {
	k := &Keyring{}
	seen := map[string]bool{}
	for _, src := range append([]Source{current}, previous...) {
		if len(src.secret) < MinKeyBytes || src.label == "" {
			return nil, errors.New("sealed: a key source that was not made by DataKey or SessionSecret")
		}
		// HKDF-SHA256, RFC 5869. No salt: what comes in is a key already, of
		// full entropy, and the label keeps each use apart
		raw, err := hkdf.Key(sha256.New, src.secret, nil, src.label, 32)
		if err != nil {
			return nil, err
		}
		id, err := hkdf.Key(sha256.New, src.secret, nil, src.label+labelID, 4)
		if err != nil {
			return nil, err
		}
		if seen[string(raw)] {
			continue
		}
		seen[string(raw)] = true
		block, err := aes.NewCipher(raw)
		if err != nil {
			return nil, err
		}
		aead, err := cipher.NewGCM(block)
		if err != nil {
			return nil, err
		}
		k.keys = append(k.keys, key{id: hex.EncodeToString(id), aead: aead, src: src})
	}
	return k, nil
}

// Purpose names what a value is sealed for: a kind, "users.totp_secret",
// and the row it belongs to. Sealed for one, it opens for no other.
func Purpose(kind, row string) string { return kind + ":" + row }

func aad(purpose string) []byte { return []byte(prefix + purpose) }

// Sealed reports whether a stored value is in the sealed form, whoever
// sealed it.
func Sealed(stored string) bool { return strings.HasPrefix(stored, prefix) }

// Marker is what every value sealed with the current key begins with.
func (k *Keyring) Marker() string {
	if k == nil || len(k.keys) == 0 {
		return ""
	}
	return prefix + k.keys[0].id + ":"
}

// Seal returns the form to store. The nonce is random, twelve bytes: the
// same value sealed twice is stored as two different strings, and at the
// few thousand values an instance holds a repeat is not a thing that
// happens (the bound for a random nonce is 2^32 values under one key).
func (k *Keyring) Seal(purpose, plaintext string) (string, error) {
	if k == nil || len(k.keys) == 0 {
		return "", ErrNoKey
	}
	with := k.keys[0]
	nonce := make([]byte, with.aead.NonceSize(), with.aead.NonceSize()+len(plaintext)+with.aead.Overhead())
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	box := with.aead.Seal(nonce, nonce, []byte(plaintext), aad(purpose))
	return prefix + with.id + ":" + base64.RawURLEncoding.EncodeToString(box), nil
}

// Open returns what was sealed. A value that was never sealed is returned
// as it is. One that was and cannot be opened is an error that says why
// and never what: the caller refuses the one use that needed it.
func (k *Keyring) Open(purpose, stored string) (string, error) {
	if !Sealed(stored) {
		return stored, nil
	}
	if k == nil || len(k.keys) == 0 {
		return "", ErrNoKey
	}
	id, body, ok := strings.Cut(stored[len(prefix):], ":")
	if !ok || len(id) != 8 {
		return "", ErrMalformed
	}
	box, err := base64.RawURLEncoding.Strict().DecodeString(body)
	if err != nil {
		return "", ErrMalformed
	}
	known := false
	for _, with := range k.keys {
		if with.id != id {
			continue
		}
		known = true
		if len(box) < with.aead.NonceSize()+with.aead.Overhead() {
			return "", ErrMalformed
		}
		nonce, sealed := box[:with.aead.NonceSize()], box[with.aead.NonceSize():]
		// the tag is checked in constant time by the standard library, and
		// nothing is returned of a value whose tag does not hold
		if plain, err := with.aead.Open(nil, nonce, sealed, aad(purpose)); err == nil {
			return string(plain), nil
		}
	}
	if !known {
		return "", ErrUnknownKey
	}
	return "", ErrRefused
}

// the keyring of this process, set once at boot before anything is served
var ring *Keyring

// Use sets the keyring Seal and Open work with.
func Use(k *Keyring) { ring = k }

// Ring is the keyring of this process, nil when it has no key.
func Ring() *Keyring { return ring }

// Seal seals with the keyring of this process.
func Seal(purpose, plaintext string) (string, error) { return ring.Seal(purpose, plaintext) }

// Open opens with the keyring of this process.
func Open(purpose, stored string) (string, error) { return ring.Open(purpose, stored) }
