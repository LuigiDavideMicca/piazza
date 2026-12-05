// Package oidc signs somebody in through an identity provider that speaks
// OpenID Connect: the authorization code flow with PKCE, and an id token
// whose signature, issuer, audience, time and nonce are all checked before
// a word of it is believed.
package oidc

import (
	"context"
	"crypto"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

type Provider struct {
	// as the provider writes it in its own tokens: compared, not normalised
	Issuer       string
	ClientID     string
	ClientSecret string
	// where the provider sends the browser back: registered with it
	RedirectURL string
	HTTP        *http.Client

	mu      sync.Mutex
	found   *endpoints
	foundAt time.Time
	keys    map[string]*rsa.PublicKey
}

type endpoints struct {
	Issuer        string `json:"issuer"`
	Authorization string `json:"authorization_endpoint"`
	Token         string `json:"token_endpoint"`
	JWKS          string `json:"jwks_uri"`
}

// what an id token says of the person, once it is believed
type Claims struct {
	Subject       string
	Email         string
	EmailVerified bool
	Name          string
}

func (p *Provider) client() *http.Client {
	if p.HTTP != nil {
		return p.HTTP
	}
	return &http.Client{Timeout: 10 * time.Second}
}

// Usable says why a provider's settings cannot be used, or nil. The issuer
// is https; plain http is taken for this machine alone, where a test's
// provider lives.
func (p *Provider) Usable() error {
	u, err := url.Parse(p.Issuer)
	if err != nil || u.Host == "" {
		return fmt.Errorf("oidc: the issuer %q is not an address", p.Issuer)
	}
	if u.Scheme != "https" {
		ip := net.ParseIP(u.Hostname())
		if u.Scheme != "http" || !(u.Hostname() == "localhost" || (ip != nil && ip.IsLoopback())) {
			return fmt.Errorf("oidc: the issuer must be https")
		}
	}
	if p.ClientID == "" || p.ClientSecret == "" || p.RedirectURL == "" {
		return errors.New("oidc: a client id, a client secret and a redirect address are needed")
	}
	return nil
}

func (p *Provider) get(ctx context.Context, address string, into any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/json")
	res, err := p.client().Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("oidc: %s answered %d", address, res.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(into)
}

// discover reads where the provider's doors are, once an hour
func (p *Provider) discover(ctx context.Context) (*endpoints, error) {
	p.mu.Lock()
	if p.found != nil && time.Since(p.foundAt) < time.Hour {
		defer p.mu.Unlock()
		return p.found, nil
	}
	p.mu.Unlock()
	var e endpoints
	if err := p.get(ctx, strings.TrimRight(p.Issuer, "/")+"/.well-known/openid-configuration", &e); err != nil {
		return nil, err
	}
	// a document that names another issuer is another provider's
	if e.Issuer != p.Issuer {
		return nil, fmt.Errorf("oidc: the provider calls itself %q, not %q", e.Issuer, p.Issuer)
	}
	if e.Authorization == "" || e.Token == "" || e.JWKS == "" {
		return nil, errors.New("oidc: the provider's configuration lacks an endpoint")
	}
	p.mu.Lock()
	p.found, p.foundAt = &e, time.Now()
	p.mu.Unlock()
	return &e, nil
}

// Challenge is the S256 code challenge of a verifier
func Challenge(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

// AuthURL is where the browser is sent to sign in
func (p *Provider) AuthURL(ctx context.Context, state, nonce, verifier string) (string, error) {
	e, err := p.discover(ctx)
	if err != nil {
		return "", err
	}
	q := url.Values{
		"response_type":         {"code"},
		"client_id":             {p.ClientID},
		"redirect_uri":          {p.RedirectURL},
		"scope":                 {"openid email profile"},
		"state":                 {state},
		"nonce":                 {nonce},
		"code_challenge":        {Challenge(verifier)},
		"code_challenge_method": {"S256"},
	}
	sep := "?"
	if strings.Contains(e.Authorization, "?") {
		sep = "&"
	}
	return e.Authorization + sep + q.Encode(), nil
}

// Exchange turns the code the browser came back with into what the
// provider says of the person, checked.
func (p *Provider) Exchange(ctx context.Context, code, verifier, nonce string) (Claims, error) {
	e, err := p.discover(ctx)
	if err != nil {
		return Claims{}, err
	}
	form := url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {code},
		"redirect_uri":  {p.RedirectURL},
		"client_id":     {p.ClientID},
		"client_secret": {p.ClientSecret},
		"code_verifier": {verifier},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, e.Token, strings.NewReader(form.Encode()))
	if err != nil {
		return Claims{}, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")
	res, err := p.client().Do(req)
	if err != nil {
		return Claims{}, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return Claims{}, fmt.Errorf("oidc: the token endpoint answered %d", res.StatusCode)
	}
	var out struct {
		IDToken string `json:"id_token"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&out); err != nil || out.IDToken == "" {
		return Claims{}, errors.New("oidc: the provider sent no id token")
	}
	return p.Verify(ctx, out.IDToken, nonce, time.Now())
}

func (p *Provider) key(ctx context.Context, kid string) (*rsa.PublicKey, error) {
	p.mu.Lock()
	k := p.keys[kid]
	p.mu.Unlock()
	if k != nil {
		return k, nil
	}
	e, err := p.discover(ctx)
	if err != nil {
		return nil, err
	}
	// an id nobody has seen: the provider may have turned its keys
	var set struct {
		Keys []struct {
			Kty string `json:"kty"`
			Kid string `json:"kid"`
			Use string `json:"use"`
			N   string `json:"n"`
			E   string `json:"e"`
		} `json:"keys"`
	}
	if err := p.get(ctx, e.JWKS, &set); err != nil {
		return nil, err
	}
	keys := map[string]*rsa.PublicKey{}
	for _, jwk := range set.Keys {
		if jwk.Kty != "RSA" || (jwk.Use != "" && jwk.Use != "sig") {
			continue
		}
		n, errN := base64.RawURLEncoding.DecodeString(jwk.N)
		eb, errE := base64.RawURLEncoding.DecodeString(jwk.E)
		if errN != nil || errE != nil || len(n) < 256 || len(eb) == 0 || len(eb) > 4 {
			continue // under 2048 bits is not a key to trust
		}
		exp := 0
		for _, b := range eb {
			exp = exp<<8 | int(b)
		}
		keys[jwk.Kid] = &rsa.PublicKey{N: new(big.Int).SetBytes(n), E: exp}
	}
	p.mu.Lock()
	p.keys = keys
	p.mu.Unlock()
	if keys[kid] == nil {
		return nil, fmt.Errorf("oidc: the provider has no key %q", kid)
	}
	return keys[kid], nil
}

// one audience or several: the standard allows both
type audience []string

func (a *audience) UnmarshalJSON(raw []byte) error {
	var one string
	if json.Unmarshal(raw, &one) == nil {
		*a = audience{one}
		return nil
	}
	var many []string
	if err := json.Unmarshal(raw, &many); err != nil {
		return err
	}
	*a = many
	return nil
}

// Verify believes an id token only if this provider signed it, for this
// client, for this sign-in, and it is not past its time. The algorithm is
// RS256 and nothing the token itself proposes instead.
func (p *Provider) Verify(ctx context.Context, token, nonce string, now time.Time) (Claims, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return Claims{}, errors.New("oidc: not a token")
	}
	var header struct {
		Alg string `json:"alg"`
		Kid string `json:"kid"`
	}
	rawHeader, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil || json.Unmarshal(rawHeader, &header) != nil {
		return Claims{}, errors.New("oidc: not a token")
	}
	if header.Alg != "RS256" {
		return Claims{}, fmt.Errorf("oidc: a token signed with %q is not taken", header.Alg)
	}
	signature, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return Claims{}, errors.New("oidc: not a token")
	}
	key, err := p.key(ctx, header.Kid)
	if err != nil {
		return Claims{}, err
	}
	sum := sha256.Sum256([]byte(parts[0] + "." + parts[1]))
	if err := rsa.VerifyPKCS1v15(key, crypto.SHA256, sum[:], signature); err != nil {
		return Claims{}, errors.New("oidc: the token's signature is not the provider's")
	}
	var body struct {
		Iss           string   `json:"iss"`
		Aud           audience `json:"aud"`
		Azp           string   `json:"azp"`
		Exp           float64  `json:"exp"`
		Iat           float64  `json:"iat"`
		Nonce         string   `json:"nonce"`
		Sub           string   `json:"sub"`
		Email         string   `json:"email"`
		EmailVerified any      `json:"email_verified"`
		Name          string   `json:"name"`
	}
	rawBody, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil || json.Unmarshal(rawBody, &body) != nil {
		return Claims{}, errors.New("oidc: not a token")
	}
	mine := false
	for _, a := range body.Aud {
		if a == p.ClientID {
			mine = true
		}
	}
	const leeway = time.Minute
	switch {
	case body.Iss != p.Issuer:
		return Claims{}, fmt.Errorf("oidc: the token is from %q", body.Iss)
	case !mine:
		return Claims{}, errors.New("oidc: the token is for another application")
	case len(body.Aud) > 1 && body.Azp != p.ClientID:
		return Claims{}, errors.New("oidc: the token was issued to another application")
	case body.Exp == 0 || now.After(time.Unix(int64(body.Exp), 0).Add(leeway)):
		return Claims{}, errors.New("oidc: the token is past its time")
	case body.Iat != 0 && time.Unix(int64(body.Iat), 0).After(now.Add(leeway)):
		return Claims{}, errors.New("oidc: the token is from the future")
	case nonce == "" || body.Nonce != nonce:
		return Claims{}, errors.New("oidc: the token is not for this sign-in")
	case body.Sub == "":
		return Claims{}, errors.New("oidc: the token names nobody")
	}
	// some providers write the boolean as a string
	verified := body.EmailVerified == true || body.EmailVerified == "true"
	return Claims{Subject: body.Sub, Email: strings.ToLower(strings.TrimSpace(body.Email)), EmailVerified: verified, Name: strings.TrimSpace(body.Name)}, nil
}
