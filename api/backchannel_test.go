package api

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"math/big"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/LuigiDavideMicca/borgo/oidc"
)

// Against a database: DATABASE_URL and SESSION_SECRET as the app takes them.
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run BackChannel -v

// a provider of the test's own on this machine: its discovery document and
// its key, and the logout tokens it signs
type logoutIdP struct {
	*httptest.Server
	key *rsa.PrivateKey
}

func newLogoutIdP(t *testing.T) *logoutIdP {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	idp := &logoutIdP{key: key}
	mux := http.NewServeMux()
	mux.HandleFunc("/.well-known/openid-configuration", func(w http.ResponseWriter, r *http.Request) {
		json.NewEncoder(w).Encode(map[string]any{
			"issuer":                               idp.URL,
			"authorization_endpoint":               idp.URL + "/authorize",
			"token_endpoint":                       idp.URL + "/token",
			"jwks_uri":                             idp.URL + "/keys",
			"backchannel_logout_supported":         true,
			"backchannel_logout_session_supported": true,
		})
	})
	mux.HandleFunc("/keys", func(w http.ResponseWriter, r *http.Request) {
		b64 := base64.RawURLEncoding.EncodeToString
		json.NewEncoder(w).Encode(map[string]any{"keys": []map[string]string{{
			"kty": "RSA", "kid": "k1", "alg": "RS256", "use": "sig",
			"n": b64(key.N.Bytes()), "e": b64(big.NewInt(int64(key.E)).Bytes()),
		}}})
	})
	idp.Server = httptest.NewServer(mux)
	t.Cleanup(idp.Close)
	return idp
}

// sign makes a logout token with these claims, signed by key under the
// provider's key id
func (idp *logoutIdP) sign(t *testing.T, key *rsa.PrivateKey, claims map[string]any) string {
	t.Helper()
	enc := func(v any) string {
		raw, _ := json.Marshal(v)
		return base64.RawURLEncoding.EncodeToString(raw)
	}
	head := enc(map[string]string{"alg": "RS256", "kid": "k1", "typ": "logout+jwt"}) + "." + enc(claims)
	sum := sha256.Sum256([]byte(head))
	sig, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, sum[:])
	if err != nil {
		t.Fatal(err)
	}
	return head + "." + base64.RawURLEncoding.EncodeToString(sig)
}

func (idp *logoutIdP) claims(sub, sid string) map[string]any {
	c := map[string]any{
		"iss": idp.URL, "aud": "piazza", "iat": time.Now().Unix(), "exp": time.Now().Add(2 * time.Minute).Unix(),
		"jti":    randomHex(12),
		"events": map[string]any{"http://schemas.openid.net/event/backchannel-logout": map[string]any{}},
	}
	if sub != "" {
		c["sub"] = sub
	}
	if sid != "" {
		c["sid"] = sid
	}
	return c
}

// post is the provider's server calling the address: a form, no cookie
func postLogout(token string) *httptest.ResponseRecorder {
	r := httptest.NewRequest("POST", "/api/sso/backchannel", strings.NewReader(url.Values{"logout_token": {token}}.Encode()))
	r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	r.RemoteAddr = "192.0.2.77:4000"
	rec := httptest.NewRecorder()
	ssoBackChannel(rec, r)
	return rec
}

func TestBackChannelSignsOutWhatTheProviderNames(t *testing.T) {
	openForLog(t)
	idp := newLogoutIdP(t)
	wasProvider, wasFlow := sso, ssoFlow
	sso = &oidc.Provider{Issuer: idp.URL, ClientID: "piazza", RedirectURL: "http://127.0.0.1/api/sso/callback"}
	ssoFlow = newSSOFlow(sso)
	t.Cleanup(func() { sso, ssoFlow = wasProvider, wasFlow })

	w := &world{t: t, ctx: context.Background()}
	t.Cleanup(w.cleanup)
	ann := w.user("Ann", false)
	ben := w.user("Ben", false)
	w.exec(`insert into user_identities (issuer, subject, user_id) values ($1, 'ann-at-idp', $2)`, idp.URL, ann)
	w.exec(`insert into user_identities (issuer, subject, user_id) values ($1, 'ben-at-idp', $2)`, idp.URL, ben)
	// Ann in two browsers through the provider, and one with her password
	laptop, phone, desk := randomHex(16), randomHex(16), randomHex(16)
	w.exec(`insert into sessions (id, user_id, provider_session) values ($1, $3, 'sid-laptop'), ($2, $3, 'sid-phone')`, laptop, phone, ann)
	w.exec(`insert into sessions (id, user_id) values ($1, $2)`, desk, ann)
	benPhone := randomHex(16)
	w.exec(`insert into sessions (id, user_id, provider_session) values ($1, $2, 'sid-ben')`, benPhone, ben)
	open := func(id string) bool {
		return countOf(t, `select count(*) from sessions where id = $1 and revoked_at is null`, id) == 1
	}

	// a session of the provider's: that browser, and no other
	token := idp.sign(t, idp.key, idp.claims("ann-at-idp", "sid-laptop"))
	if out := postLogout(token); out.Code != http.StatusOK || out.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("a logout token the provider signed: %d %s", out.Code, out.Body)
	}
	if open(laptop) || !open(phone) || !open(desk) || !open(benPhone) {
		t.Errorf("after the laptop's session ended at the provider: laptop %v phone %v desk %v ben %v", open(laptop), open(phone), open(desk), open(benPhone))
	}
	if n := countOf(t, `select count(*) from security_events where kind = 'directory.signed-out' and subject_id = $1`, ann); n != 1 {
		t.Errorf("the security log has %d lines of the sign-out, not 1", n)
	}

	// the same token again is somebody replaying it
	if out := postLogout(token); out.Code != http.StatusBadRequest || !strings.Contains(out.Body.String(), "invalid_request") {
		t.Errorf("a replayed logout token: %d %s", out.Code, out.Body)
	}

	// signed by a key that is not the provider's, under its key's name
	forger, _ := rsa.GenerateKey(rand.Reader, 2048)
	if out := postLogout(idp.sign(t, forger, idp.claims("ann-at-idp", "sid-phone"))); out.Code != http.StatusBadRequest {
		t.Errorf("a forged logout token: %d %s", out.Code, out.Body)
	}
	// an id token is not a logout token: it carries a nonce
	withNonce := idp.claims("ann-at-idp", "sid-phone")
	withNonce["nonce"] = "n"
	if out := postLogout(idp.sign(t, idp.key, withNonce)); out.Code != http.StatusBadRequest {
		t.Errorf("a token with a nonce: %d %s", out.Code, out.Body)
	}
	// for another client
	other := idp.claims("ann-at-idp", "sid-phone")
	other["aud"] = "someone-else"
	if out := postLogout(idp.sign(t, idp.key, other)); out.Code != http.StatusBadRequest {
		t.Errorf("a token for another client: %d %s", out.Code, out.Body)
	}
	if !open(phone) {
		t.Error("a token that was refused signed somebody out")
	}

	// a session that names somebody else's browser ends none of Ann's
	if out := postLogout(idp.sign(t, idp.key, idp.claims("ben-at-idp", "sid-phone"))); out.Code != http.StatusOK {
		t.Fatalf("%d %s", out.Code, out.Body)
	}
	if !open(phone) {
		t.Error("Ben's sign-out at the provider, naming Ann's session, ended it")
	}

	// a person the provider knows and piazza does not: nothing to do, done
	if out := postLogout(idp.sign(t, idp.key, idp.claims("nobody-here", ""))); out.Code != http.StatusOK {
		t.Errorf("a person piazza does not know: %d %s", out.Code, out.Body)
	}

	// the person alone: every browser of theirs, the password's included
	if out := postLogout(idp.sign(t, idp.key, idp.claims("ann-at-idp", ""))); out.Code != http.StatusOK {
		t.Fatalf("%d %s", out.Code, out.Body)
	}
	if open(phone) || open(desk) || !open(benPhone) {
		t.Errorf("after Ann was signed out at the provider: phone %v desk %v ben %v", open(phone), open(desk), open(benPhone))
	}
	var from time.Time
	if err := db_(t, `select sessions_valid_from from users where id = $1`, ann).Scan(&from); err != nil || time.Since(from) > time.Minute {
		t.Errorf("Ann's sessions are not ended by the line every request reads: %v %v", from, err)
	}
}

func TestBackChannelIsNotThereWithoutAProvider(t *testing.T) {
	was := ssoFlow
	ssoFlow = nil
	t.Cleanup(func() { ssoFlow = was })
	if out := postLogout("x"); out.Code != http.StatusNotFound {
		t.Errorf("no provider: %d", out.Code)
	}
}
