package oidc

import (
	"context"
	"crypto"
	"crypto/hmac"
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
)

// a provider of our own: one key, one code, and a way to say what its
// tokens claim
type fake struct {
	srv    *httptest.Server
	key    *rsa.PrivateKey
	claims map[string]any
	header map[string]any
	// what the token endpoint was sent
	got url.Values
}

func b64(v any) string {
	raw, _ := json.Marshal(v)
	return base64.RawURLEncoding.EncodeToString(raw)
}

func (f *fake) token() string {
	signing := b64(f.header) + "." + b64(f.claims)
	sum := sha256.Sum256([]byte(signing))
	sig, _ := rsa.SignPKCS1v15(rand.Reader, f.key, crypto.SHA256, sum[:])
	return signing + "." + base64.RawURLEncoding.EncodeToString(sig)
}

func newFake(t *testing.T) (*fake, *Provider) {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	f := &fake{key: key, header: map[string]any{"alg": "RS256", "kid": "k1", "typ": "JWT"}}
	mux := http.NewServeMux()
	f.srv = httptest.NewServer(mux)
	t.Cleanup(f.srv.Close)
	mux.HandleFunc("/.well-known/openid-configuration", func(w http.ResponseWriter, r *http.Request) {
		json.NewEncoder(w).Encode(map[string]string{
			"issuer": f.srv.URL, "authorization_endpoint": f.srv.URL + "/authorize", "token_endpoint": f.srv.URL + "/token", "jwks_uri": f.srv.URL + "/keys",
		})
	})
	mux.HandleFunc("/keys", func(w http.ResponseWriter, r *http.Request) {
		json.NewEncoder(w).Encode(map[string]any{"keys": []map[string]string{{
			"kty": "RSA", "kid": "k1", "use": "sig",
			"n": base64.RawURLEncoding.EncodeToString(key.N.Bytes()),
			"e": base64.RawURLEncoding.EncodeToString(big.NewInt(int64(key.E)).Bytes()),
		}}})
	})
	mux.HandleFunc("/token", func(w http.ResponseWriter, r *http.Request) {
		r.ParseForm()
		f.got = r.PostForm
		if r.PostForm.Get("code") != "the-code" {
			http.Error(w, `{"error":"invalid_grant"}`, http.StatusBadRequest)
			return
		}
		json.NewEncoder(w).Encode(map[string]string{"id_token": f.token(), "access_token": "x", "token_type": "Bearer"})
	})
	p := &Provider{Issuer: f.srv.URL, ClientID: "piazza", ClientSecret: "s3cret", RedirectURL: "https://chat.example/api/sso/callback"}
	f.claims = map[string]any{
		"iss": f.srv.URL, "aud": "piazza", "sub": "user-7", "nonce": "n-1",
		"exp": time.Now().Add(5 * time.Minute).Unix(), "iat": time.Now().Unix(),
		"email": "Ada@Example.Test", "email_verified": true, "name": "Ada L.",
	}
	return f, p
}

func TestTheWholeWalk(t *testing.T) {
	f, p := newFake(t)
	if err := p.Usable(); err != nil {
		t.Fatal(err)
	}
	to, err := p.AuthURL(context.Background(), "st", "n-1", "the-verifier")
	if err != nil {
		t.Fatal(err)
	}
	u, _ := url.Parse(to)
	q := u.Query()
	if !strings.HasPrefix(to, f.srv.URL+"/authorize?") || q.Get("client_id") != "piazza" || q.Get("state") != "st" || q.Get("nonce") != "n-1" ||
		q.Get("code_challenge") != Challenge("the-verifier") || q.Get("code_challenge_method") != "S256" || q.Get("response_type") != "code" ||
		q.Get("redirect_uri") != p.RedirectURL || !strings.Contains(q.Get("scope"), "openid") {
		t.Fatalf("the address to sign in at: %s", to)
	}
	claims, err := p.Exchange(context.Background(), "the-code", "the-verifier", "n-1")
	if err != nil {
		t.Fatal(err)
	}
	if claims.Subject != "user-7" || claims.Email != "ada@example.test" || !claims.EmailVerified || claims.Name != "Ada L." {
		t.Fatalf("%+v", claims)
	}
	if f.got.Get("code_verifier") != "the-verifier" || f.got.Get("client_secret") != "s3cret" || f.got.Get("grant_type") != "authorization_code" {
		t.Fatalf("the token endpoint was sent %v", f.got)
	}
	if _, err := p.Exchange(context.Background(), "another-code", "the-verifier", "n-1"); err == nil {
		t.Error("a code the provider refuses signed somebody in")
	}
}

// every way a token can be wrong, each on a token that is right otherwise
func TestATokenIsBelievedOnlyWhenEverythingAboutItHolds(t *testing.T) {
	now := time.Now()
	for name, spoil := range map[string]func(f *fake, p *Provider){
		"another issuer":        func(f *fake, p *Provider) { f.claims["iss"] = "https://evil.example" },
		"another audience":      func(f *fake, p *Provider) { f.claims["aud"] = "somebody-else" },
		"ours among several":    func(f *fake, p *Provider) { f.claims["aud"] = []string{"piazza", "other"}; f.claims["azp"] = "other" },
		"past its time":         func(f *fake, p *Provider) { f.claims["exp"] = now.Add(-10 * time.Minute).Unix() },
		"no time at all":        func(f *fake, p *Provider) { delete(f.claims, "exp") },
		"from the future":       func(f *fake, p *Provider) { f.claims["iat"] = now.Add(time.Hour).Unix() },
		"another sign-in":       func(f *fake, p *Provider) { f.claims["nonce"] = "n-2" },
		"no nonce":              func(f *fake, p *Provider) { delete(f.claims, "nonce") },
		"nobody":                func(f *fake, p *Provider) { f.claims["sub"] = "" },
		"an unknown key":        func(f *fake, p *Provider) { f.header["kid"] = "k9" },
		"alg none":              func(f *fake, p *Provider) { f.header["alg"] = "none" },
		"signed by another key": func(f *fake, p *Provider) { f.key, _ = rsa.GenerateKey(rand.Reader, 2048) },
	} {
		f, p := newFake(t)
		// the keys are fetched before the fake is spoiled, as a running server would have
		if _, err := p.Verify(context.Background(), f.token(), "n-1", now); err != nil {
			t.Fatalf("%s: the token was not right to begin with: %v", name, err)
		}
		spoil(f, p)
		if c, err := p.Verify(context.Background(), f.token(), "n-1", now); err == nil {
			t.Errorf("%s: believed %+v", name, c)
		}
	}
	f, p := newFake(t)
	// the classic: the public key used as an hmac secret
	f.header["alg"] = "HS256"
	signing := b64(f.header) + "." + b64(f.claims)
	mac := hmac.New(sha256.New, f.key.PublicKey.N.Bytes())
	mac.Write([]byte(signing))
	forged := signing + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	if _, err := p.Verify(context.Background(), forged, "n-1", now); err == nil {
		t.Error("a token signed with the public key as a shared secret was believed")
	}
	for _, junk := range []string{"", "a.b", "a.b.c", "....", f.token() + ".x"} {
		if _, err := p.Verify(context.Background(), junk, "n-1", now); err == nil {
			t.Errorf("%q was believed", junk)
		}
	}
	// ours among several, with azp ours, is ours
	f, p = newFake(t)
	f.claims["aud"] = []string{"piazza", "other"}
	f.claims["azp"] = "piazza"
	if _, err := p.Verify(context.Background(), f.token(), "n-1", now); err != nil {
		t.Errorf("a token for us among others: %v", err)
	}
	// an address the provider did not verify is said so
	f, p = newFake(t)
	f.claims["email_verified"] = false
	if c, err := p.Verify(context.Background(), f.token(), "n-1", now); err != nil || c.EmailVerified {
		t.Errorf("an unverified address: %+v %v", c, err)
	}
	f.claims["email_verified"] = "true"
	if c, _ := p.Verify(context.Background(), f.token(), "n-1", now); !c.EmailVerified {
		t.Error(`"true" as a string was not read`)
	}
}

func TestAProviderThatIsNotWhoItSaysOrNotHttpsIsNotUsed(t *testing.T) {
	f, p := newFake(t)
	p.Issuer = f.srv.URL + "/" // the document says the address without the slash
	if _, err := p.AuthURL(context.Background(), "s", "n", "v"); err == nil {
		t.Error("a provider that calls itself something else was used")
	}
	for issuer, ok := range map[string]bool{
		"https://accounts.example": true, "http://127.0.0.1:9000": true, "http://localhost:9000": true, "http://[::1]:9000": true,
		"http://accounts.example": false, "http://10.0.0.5": false, "ftp://accounts.example": false, "": false, "accounts.example": false,
	} {
		q := &Provider{Issuer: issuer, ClientID: "a", ClientSecret: "b", RedirectURL: "c"}
		if (q.Usable() == nil) != ok {
			t.Errorf("issuer %q: usable=%v, want %v", issuer, q.Usable() == nil, ok)
		}
	}
	if (&Provider{Issuer: "https://a.example", ClientID: "a"}).Usable() == nil {
		t.Error("a provider with no secret was usable")
	}
}
