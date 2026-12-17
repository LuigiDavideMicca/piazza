// Package voice is what a call is before any request or database row: who
// sits in it, when it ends, what a signal may carry, and how a browser is
// let onto a relay. Nothing here knows http or sql, so all of it is tested
// without either.
//
// The server never carries a call. Browsers connect to each other and
// encrypt what they send between themselves; this package only decides who
// may be introduced to whom.
package voice

import (
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base64"
	"strconv"
	"time"
)

// CredentialLife is how long a relay lets a browser in after it was handed
// its credential. A call that goes on is given a fresh one before it runs
// out (lib/voice.ts, renewRelay), and asks for another whenever it has to
// reconnect. An hour, not the six it was before 0.9: whoever sits alone in
// a call and takes the credential away holds a way through the relay for
// as long as it lasts (O2 of the attack round)
const CredentialLife = time.Hour

// Credential is the name and password a browser gives a TURN relay, made
// the way relays that share a secret with the application expect ("TURN
// REST API", coturn's use-auth-secret): the name is when it stops being
// good and whose it is, the password is that name signed with the secret.
// The relay checks the signature and the hour; the secret stays here.
func Credential(secret string, userID int64, expires time.Time) (username, credential string) {
	username = strconv.FormatInt(expires.Unix(), 10) + ":" + strconv.FormatInt(userID, 10)
	mac := hmac.New(sha1.New, []byte(secret))
	mac.Write([]byte(username))
	return username, base64.StdEncoding.EncodeToString(mac.Sum(nil))
}
