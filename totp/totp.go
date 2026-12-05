// Package totp is the six digits an authenticator app shows: RFC 6238 over
// HMAC-SHA1, a new code every thirty seconds, as every such app expects.
package totp

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"crypto/subtle"
	"encoding/base32"
	"encoding/binary"
	"fmt"
	"net/url"
	"strings"
	"time"
)

const (
	step   = 30
	digits = 6
)

var encoding = base32.StdEncoding.WithPadding(base32.NoPadding)

// NewSecret is twenty random bytes, as the letters an app is given
func NewSecret() (string, error) {
	raw := make([]byte, 20)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	return encoding.EncodeToString(raw), nil
}

// Counter is which thirty seconds a moment falls in
func Counter(at time.Time) int64 { return at.Unix() / step }

// Code is the digits for one thirty seconds
func Code(secret string, counter int64) (string, error) {
	key, err := encoding.DecodeString(strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(secret), " ", "")))
	if err != nil || len(key) == 0 {
		return "", fmt.Errorf("totp: not a secret")
	}
	var message [8]byte
	binary.BigEndian.PutUint64(message[:], uint64(counter))
	mac := hmac.New(sha1.New, key)
	mac.Write(message[:])
	sum := mac.Sum(nil)
	at := sum[len(sum)-1] & 0x0f
	value := (uint32(sum[at])&0x7f)<<24 | uint32(sum[at+1])<<16 | uint32(sum[at+2])<<8 | uint32(sum[at+3])
	return fmt.Sprintf("%0*d", digits, value%1000000), nil
}

// Verify finds the thirty seconds a code belongs to, among the one that is
// now, the one before and the one after - a phone's clock is rarely the
// server's - and only after the last one a code was accepted for: the same
// six digits are not taken twice. It returns that counter, to be kept, and
// whether the code was right.
func Verify(secret, code string, at time.Time, after int64) (int64, bool) {
	code = strings.ReplaceAll(strings.TrimSpace(code), " ", "")
	if len(code) != digits {
		return 0, false
	}
	now := Counter(at)
	found := int64(0)
	ok := false
	// every candidate is computed and compared: how long it takes says nothing
	for _, counter := range []int64{now - 1, now, now + 1} {
		want, err := Code(secret, counter)
		if err != nil {
			return 0, false
		}
		if subtle.ConstantTimeCompare([]byte(want), []byte(code)) == 1 && counter > after && !ok {
			found, ok = counter, true
		}
	}
	return found, ok
}

// URI is what an app reads from a link or a picture of one
func URI(issuer, account, secret string) string {
	label := url.PathEscape(issuer + ":" + account)
	q := url.Values{"secret": {secret}, "issuer": {issuer}, "algorithm": {"SHA1"}, "digits": {"6"}, "period": {"30"}}
	return "otpauth://totp/" + label + "?" + q.Encode()
}
