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
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func must(t *testing.T, s string) []byte {
	t.Helper()
	raw, err := b64.DecodeString(s)
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

// RFC 8291, appendix A: the standard's own example, to the byte
func TestTheExampleOfTheRFC(t *testing.T) {
	sub := Subscription{
		Endpoint: "https://push.example.net/push/JzLQ3raZJfFBR0aqvOMsLrt54w4rJUsV",
		P256dh:   "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
		Auth:     "BTBZMqHH6r4Tts7J_aSIgg",
	}
	sender, err := ecdh.P256().NewPrivateKey(must(t, "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"))
	if err != nil {
		t.Fatal(err)
	}
	body, err := Encrypt(sub, []byte("When I grow up, I want to be a watermelon"), sender, must(t, "DGv6ra1nlYgDCS1FRnbzlw"))
	if err != nil {
		t.Fatal(err)
	}
	want := "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
	if got := b64.EncodeToString(body); got != want {
		t.Fatalf("the body is not the RFC's:\n got %s\nwant %s", got, want)
	}
}

// what a browser does with a push: the same steps from the other side, with
// the browser's private key. Only the browser can read it.
func open(t *testing.T, body []byte, browser *ecdh.PrivateKey, auth []byte) ([]byte, error) {
	t.Helper()
	salt := body[:16]
	if binary.BigEndian.Uint32(body[16:20]) != 4096 || body[20] != 65 {
		t.Fatalf("the header says rs %d, key of %d bytes", binary.BigEndian.Uint32(body[16:20]), body[20])
	}
	senderPublic := body[21:86]
	sender, err := ecdh.P256().NewPublicKey(senderPublic)
	if err != nil {
		return nil, err
	}
	shared, _ := browser.ECDH(sender)
	info := append(append([]byte("WebPush: info\x00"), browser.PublicKey().Bytes()...), senderPublic...)
	ikm, _ := hkdf.Key(sha256.New, shared, auth, string(info), 32)
	key, _ := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: aes128gcm\x00", 16)
	nonce, _ := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: nonce\x00", 12)
	block, _ := aes.NewCipher(key)
	gcm, _ := cipher.NewGCM(block)
	plain, err := gcm.Open(nil, nonce, body[86:], nil)
	if err != nil {
		return nil, err
	}
	if plain[len(plain)-1] != 0x02 {
		t.Fatalf("the record does not end with the last-record byte")
	}
	return plain[:len(plain)-1], nil
}

func browserKeys(t *testing.T) (*ecdh.PrivateKey, []byte, Subscription) {
	t.Helper()
	browser, _ := ecdh.P256().GenerateKey(rand.Reader)
	auth := make([]byte, 16)
	rand.Read(auth)
	return browser, auth, Subscription{P256dh: b64.EncodeToString(browser.PublicKey().Bytes()), Auth: b64.EncodeToString(auth)}
}

func TestSendIsReadByItsBrowserAndSignedByThisServer(t *testing.T) {
	keys, err := NewKeys()
	if err != nil {
		t.Fatal(err)
	}
	browser, auth, sub := browserKeys(t)
	var got *http.Request
	var body []byte
	service := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got = r
		body, _ = io.ReadAll(r.Body)
		w.WriteHeader(http.StatusCreated)
	}))
	defer service.Close()
	sub.Endpoint = service.URL + "/push/abc"
	if err := sub.Usable(); err != nil {
		t.Fatal(err)
	}
	message := []byte(`{"title":"Ada in #general","body":"are you there?"}`)
	if err := keys.Send(context.Background(), service.Client(), sub, message, "mailto:ops@example.test", time.Hour); err != nil {
		t.Fatal(err)
	}
	if got.Method != "POST" || got.Header.Get("Content-Encoding") != "aes128gcm" || got.Header.Get("TTL") != "3600" {
		t.Fatalf("the request: %s %v", got.Method, got.Header)
	}
	if bytes.Contains(body, []byte("Ada")) {
		t.Fatal("the push service could read the message")
	}
	plain, err := open(t, body, browser, auth)
	if err != nil || string(plain) != string(message) {
		t.Fatalf("the browser read %q, %v", plain, err)
	}
	// somebody else's browser reads nothing
	other, otherAuth, _ := browserKeys(t)
	if _, err := open(t, body, other, otherAuth); err == nil {
		t.Error("another browser opened it")
	}
	if _, err := open(t, body, browser, otherAuth); err == nil {
		t.Error("it opened without the shared secret")
	}

	// the header: a token for this push service, signed with the key the browser subscribed with
	header := got.Header.Get("Authorization")
	token, rest, ok := strings.Cut(strings.TrimPrefix(header, "vapid t="), ", k=")
	if !ok || rest != keys.Public {
		t.Fatalf("authorization %q", header)
	}
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		t.Fatalf("token %q", token)
	}
	var claims struct {
		Aud string  `json:"aud"`
		Exp float64 `json:"exp"`
		Sub string  `json:"sub"`
	}
	json.Unmarshal(must(t, parts[1]), &claims)
	if claims.Aud != service.URL || claims.Sub != "mailto:ops@example.test" || time.Until(time.Unix(int64(claims.Exp), 0)) > 24*time.Hour || time.Until(time.Unix(int64(claims.Exp), 0)) < time.Hour {
		t.Fatalf("claims %+v", claims)
	}
	point := must(t, keys.Public)
	public := &ecdsa.PublicKey{Curve: elliptic.P256(), X: new(big.Int).SetBytes(point[1:33]), Y: new(big.Int).SetBytes(point[33:])}
	sig := must(t, parts[2])
	sum := sha256.Sum256([]byte(parts[0] + "." + parts[1]))
	if len(sig) != 64 || !ecdsa.Verify(public, sum[:], new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:])) {
		t.Fatal("the token is not signed with this server's key")
	}

	// kept and read back, the identity is the same one
	again, err := ParseKeys(keys.Export())
	if err != nil || again.Public != keys.Public {
		t.Fatalf("the key did not survive being kept: %v", err)
	}
	if _, err := ParseKeys("not a key"); err == nil {
		t.Error("anything was taken for a key")
	}
}

func TestAServiceThatNoLongerKnowsTheBrowserSaysGone(t *testing.T) {
	keys, _ := NewKeys()
	_, _, sub := browserKeys(t)
	for status, want := range map[int]error{404: ErrGone, 410: ErrGone} {
		service := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(status) }))
		sub.Endpoint = service.URL
		if err := keys.Send(context.Background(), service.Client(), sub, []byte("x"), "mailto:a@b.test", time.Minute); !errors.Is(err, want) {
			t.Errorf("%d: %v", status, err)
		}
		service.Close()
	}
	service := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(500) }))
	defer service.Close()
	sub.Endpoint = service.URL
	if err := keys.Send(context.Background(), service.Client(), sub, []byte("x"), "mailto:a@b.test", time.Minute); err == nil || errors.Is(err, ErrGone) {
		t.Errorf("a service that failed: %v", err)
	}
}

func TestASubscriptionThatCannotBeSentToIsRefused(t *testing.T) {
	_, _, good := browserKeys(t)
	good.Endpoint = "https://push.example.net/x"
	if err := good.Usable(); err != nil {
		t.Fatal(err)
	}
	for name, spoil := range map[string]func(*Subscription){
		"plain http":             func(s *Subscription) { s.Endpoint = "http://push.example.net/x" },
		"no address":             func(s *Subscription) { s.Endpoint = "" },
		"a password in it":       func(s *Subscription) { s.Endpoint = "https://a:b@push.example.net/x" },
		"an address without end": func(s *Subscription) { s.Endpoint = "https://push.example.net/" + strings.Repeat("x", 1000) },
		"a key off the curve":    func(s *Subscription) { s.P256dh = b64.EncodeToString(append([]byte{4}, make([]byte, 64)...)) },
		"a short key":            func(s *Subscription) { s.P256dh = "AAAA" },
		"a short secret":         func(s *Subscription) { s.Auth = "AAAA" },
		"not base64":             func(s *Subscription) { s.Auth = "!!!" },
	} {
		s := good
		spoil(&s)
		if s.Usable() == nil {
			t.Errorf("%s was taken", name)
		}
	}
	sender, _ := ecdh.P256().GenerateKey(rand.Reader)
	if _, err := Encrypt(good, make([]byte, 5000), sender, make([]byte, 16)); err == nil {
		t.Error("a message too long for one push was sealed")
	}
}
