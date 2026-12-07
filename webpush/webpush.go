// Package webpush sends a notification to a browser that is not open, the
// way the web standard says: the message is encrypted for that one browser
// (RFC 8291), so the push service that carries it reads nothing, and the
// request is signed with this server's own key (VAPID, RFC 8292), so the
// service knows who is knocking without an account anywhere.
package webpush

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"strconv"
	"time"
)

var b64 = base64.RawURLEncoding

// Subscription is what a browser hands over when it agrees to be reached
type Subscription struct {
	Endpoint string `json:"endpoint"`
	// the browser's public key, and the secret it shares with this server
	P256dh string `json:"p256dh"`
	Auth   string `json:"auth"`
}

// Usable says why a subscription cannot be sent to, or nil
func (s Subscription) Usable() error {
	u, err := url.Parse(s.Endpoint)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || len(s.Endpoint) > 1000 {
		return errors.New("webpush: the endpoint is not an https address")
	}
	if _, _, err := s.keys(); err != nil {
		return err
	}
	return nil
}

func (s Subscription) keys() (*ecdh.PublicKey, []byte, error) {
	raw, err := b64.DecodeString(s.P256dh)
	if err != nil {
		return nil, nil, errors.New("webpush: the browser's key is not base64url")
	}
	pub, err := ecdh.P256().NewPublicKey(raw)
	if err != nil {
		return nil, nil, errors.New("webpush: the browser's key is not a point on the curve")
	}
	auth, err := b64.DecodeString(s.Auth)
	if err != nil || len(auth) != 16 {
		return nil, nil, errors.New("webpush: the shared secret is not sixteen bytes")
	}
	return pub, auth, nil
}

// Encrypt seals a message for one browser: the body of the request, in the
// aes128gcm content encoding. The key pair and the salt are new each time;
// they are parameters so that the standard's own example can be checked.
func Encrypt(sub Subscription, plaintext []byte, sender *ecdh.PrivateKey, salt []byte) ([]byte, error) {
	browser, auth, err := sub.keys()
	if err != nil {
		return nil, err
	}
	if len(salt) != 16 {
		return nil, errors.New("webpush: the salt is sixteen bytes")
	}
	// what a push service carries in one piece
	if len(plaintext) > 3800 {
		return nil, errors.New("webpush: the message is too long for one push")
	}
	shared, err := sender.ECDH(browser)
	if err != nil {
		return nil, err
	}
	senderPublic := sender.PublicKey().Bytes()
	info := append(append([]byte("WebPush: info\x00"), browser.Bytes()...), senderPublic...)
	ikm, err := hkdf.Key(sha256.New, shared, auth, string(info), 32)
	if err != nil {
		return nil, err
	}
	key, err := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: aes128gcm\x00", 16)
	if err != nil {
		return nil, err
	}
	nonce, err := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: nonce\x00", 12)
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	// one record, and the byte that says it is the last
	sealed := gcm.Seal(nil, nonce, append(append([]byte{}, plaintext...), 0x02), nil)
	var out bytes.Buffer
	out.Write(salt)
	binary.Write(&out, binary.BigEndian, uint32(4096))
	out.WriteByte(byte(len(senderPublic)))
	out.Write(senderPublic)
	out.Write(sealed)
	return out.Bytes(), nil
}

// Keys is this server's identity towards push services
type Keys struct {
	private *ecdsa.PrivateKey
	// what a browser is given to subscribe with
	Public string
}

// NewKeys makes an identity; Export is how it is kept
func NewKeys() (*Keys, error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, err
	}
	return keysOf(key)
}

func keysOf(key *ecdsa.PrivateKey) (*Keys, error) {
	pub, err := key.PublicKey.ECDH()
	if err != nil {
		return nil, err
	}
	return &Keys{private: key, Public: b64.EncodeToString(pub.Bytes())}, nil
}

// Export is the private key, as thirty-two bytes of base64url
func (k *Keys) Export() string {
	return b64.EncodeToString(k.private.D.FillBytes(make([]byte, 32)))
}

// ParseKeys reads back what Export wrote
func ParseKeys(exported string) (*Keys, error) {
	raw, err := b64.DecodeString(exported)
	if err != nil || len(raw) != 32 {
		return nil, errors.New("webpush: not a key")
	}
	private, err := ecdh.P256().NewPrivateKey(raw)
	if err != nil {
		return nil, errors.New("webpush: not a key")
	}
	point := private.PublicKey().Bytes()
	key := &ecdsa.PrivateKey{D: new(big.Int).SetBytes(raw)}
	key.Curve = elliptic.P256()
	key.X, key.Y = new(big.Int).SetBytes(point[1:33]), new(big.Int).SetBytes(point[33:65])
	return keysOf(key)
}

// authorization is the VAPID header for one push service: a token that
// says who is sending, to whom, and until when, signed with the key
func (k *Keys) authorization(endpoint, subject string, now time.Time) (string, error) {
	u, err := url.Parse(endpoint)
	if err != nil {
		return "", err
	}
	header := b64.EncodeToString([]byte(`{"typ":"JWT","alg":"ES256"}`))
	claims, _ := json.Marshal(map[string]any{"aud": u.Scheme + "://" + u.Host, "exp": now.Add(12 * time.Hour).Unix(), "sub": subject})
	signing := header + "." + b64.EncodeToString(claims)
	sum := sha256.Sum256([]byte(signing))
	r, s, err := ecdsa.Sign(rand.Reader, k.private, sum[:])
	if err != nil {
		return "", err
	}
	sig := append(r.FillBytes(make([]byte, 32)), s.FillBytes(make([]byte, 32))...)
	return "vapid t=" + signing + "." + b64.EncodeToString(sig) + ", k=" + k.Public, nil
}

// ErrGone is a subscription the push service no longer knows: forget it
var ErrGone = errors.New("webpush: the subscription is gone")

// StatusError is a push service that answered with something other than
// success or gone: a 429 or a 5xx is worth trying again later, anything
// else in the 400s says that the same message never will be taken.
type StatusError struct {
	Status int
}

func (e *StatusError) Error() string {
	return fmt.Sprintf("webpush: the push service answered %d", e.Status)
}

// Lasting says that sending the same message again would be refused again.
func (e *StatusError) Lasting() bool {
	return e.Status >= 400 && e.Status < 500 && e.Status != http.StatusRequestTimeout && e.Status != http.StatusTooManyRequests
}

// Send delivers one message. subject is how the service reaches whoever
// runs this server: a mailto: or an https: address.
func (k *Keys) Send(ctx context.Context, client *http.Client, sub Subscription, message []byte, subject string, ttl time.Duration) error {
	sender, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return err
	}
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return err
	}
	body, err := Encrypt(sub, message, sender, salt)
	if err != nil {
		return err
	}
	auth, err := k.authorization(sub.Endpoint, subject, time.Now())
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, sub.Endpoint, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", auth)
	req.Header.Set("Content-Encoding", "aes128gcm")
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("TTL", strconv.Itoa(int(ttl/time.Second)))
	req.Header.Set("Urgency", "normal")
	res, err := client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	io.Copy(io.Discard, io.LimitReader(res.Body, 4096))
	switch {
	case res.StatusCode == http.StatusNotFound || res.StatusCode == http.StatusGone:
		return ErrGone
	case res.StatusCode < 200 || res.StatusCode >= 300:
		return &StatusError{Status: res.StatusCode}
	}
	return nil
}
