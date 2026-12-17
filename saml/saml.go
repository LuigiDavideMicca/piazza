// Package saml is a SAML 2.0 service provider, as small as signing people in
// needs: SP-initiated sign-in by the HTTP-Redirect binding, the answer by the
// HTTP-POST binding, the identity provider read from its metadata (a URL or a
// file), and this side's own metadata for the provider to read.
//
// What is checked of an answer, before anything in it is believed:
//
//   - a signature by one of the provider's certificates covers the one
//     assertion it carries: the Response's, or the assertion's own. An
//     assertion no signature covers is refused, and so is an answer with more
//     than one assertion. What is read is what the signature covered, never
//     the document around it (github.com/russellhaering/gosaml2 and
//     goxmldsig, which detach the signed element and read it alone: the
//     defence against signature wrapping)
//   - no signature by SHA-1
//   - the issuer is the provider's, the audience this side's, the recipient
//     this side's address for answers, the status success
//   - NotBefore and NotOnOrAfter, with a small allowance for clocks
//   - InResponseTo names a request this side made and has not seen answered
//     (the caller keeps them: Verify says which), or nothing, for a sign-in
//     the provider began, which the caller refuses unless asked not to
//   - the assertion's ID was never seen before (Replay)
//
// The package knows nothing of accounts: it says who the provider vouched
// for, with the attributes it sent, and the caller decides what that opens.
package saml

import (
	"bytes"
	"context"
	"crypto/rsa"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	saml2 "github.com/russellhaering/gosaml2"
	"github.com/russellhaering/gosaml2/types"
	dsig "github.com/russellhaering/goxmldsig"
)

// Bindings, as metadata names them
const (
	BindingRedirect = "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect"
	BindingPOST     = "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST"
)

// the longest a SAMLResponse may be, base64 and all, and the longest an
// identity provider's metadata may be
const (
	MaxResponse = 512 << 10
	maxMetadata = 2 << 20
)

// ErrInvalid is an answer that vouches for nobody: wrong signature, wrong
// audience, out of time, seen before. What exactly is in the wrapped error,
// for the server's log and never for the browser.
var ErrInvalid = errors.New("saml: the answer vouches for nobody")

// ErrUnavailable is the provider's metadata not to be had: the sign-in
// cannot begin, and no answer can be checked.
var ErrUnavailable = errors.New("saml: the identity provider's metadata could not be read")

// Replay remembers the assertions already used. Seen says whether id was
// seen before, and remembers it until until; an error is the cache not
// answering, which refuses the answer (fail closed).
type Replay interface {
	Seen(ctx context.Context, id string, until time.Time) (bool, error)
}

// Config is what the operator decides.
type Config struct {
	// this side's name at the provider, and the address answers are posted to
	EntityID string
	ACSURL   string
	// the provider's metadata: a URL, read when first needed and again every
	// day; or a file, read once at New. One of the two
	MetadataURL  string
	MetadataFile string
	// the metadata URL may be plain http: for a lab, never for a server
	// people use, since whoever sits on the network then names the
	// certificate that signs everybody in
	InsecureMetadata bool
	// this side's key and certificate: answers encrypted to it are opened,
	// and requests are signed with it. Optional
	Key  *rsa.PrivateKey
	Cert *x509.Certificate
	// the allowance for clocks, on NotBefore and NotOnOrAfter. 0 is 90 seconds
	Skew time.Duration
	// how metadata is fetched; nil is a client with a 10 second timeout
	Client *http.Client
	// assertions seen. Required
	Replay Replay
	// the time, for tests
	Now func() time.Time
}

// IdP is what the provider's metadata says of it.
type IdP struct {
	EntityID string
	SSOURL   string
	Certs    []*x509.Certificate
}

// Provider is one identity provider, as this side talks to it.
type Provider struct {
	cfg Config

	mu        sync.Mutex
	idp       *IdP
	fetchedAt time.Time
	tried     time.Time
}

// New checks a configuration and, for a metadata file, reads it.
func New(cfg Config) (*Provider, error) {
	if cfg.EntityID == "" || cfg.ACSURL == "" {
		return nil, errors.New("saml: the entity ID and the address for answers are needed")
	}
	if (cfg.MetadataURL == "") == (cfg.MetadataFile == "") {
		return nil, errors.New("saml: the identity provider's metadata is read from a URL or from a file: one of the two")
	}
	if cfg.MetadataURL != "" {
		u, err := url.Parse(cfg.MetadataURL)
		if err != nil || u.Host == "" || (u.Scheme != "https" && !(u.Scheme == "http" && cfg.InsecureMetadata)) {
			return nil, fmt.Errorf("saml: the metadata URL must be https:// (got %q)", cfg.MetadataURL)
		}
	}
	if (cfg.Key == nil) != (cfg.Cert == nil) {
		return nil, errors.New("saml: this side's key and certificate go together")
	}
	if cfg.Replay == nil {
		return nil, errors.New("saml: a replay cache is needed")
	}
	if cfg.Skew == 0 {
		cfg.Skew = 90 * time.Second
	}
	if cfg.Client == nil {
		cfg.Client = &http.Client{Timeout: 10 * time.Second}
	}
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	p := &Provider{cfg: cfg}
	if cfg.MetadataFile != "" {
		raw, err := os.ReadFile(cfg.MetadataFile)
		if err != nil {
			return nil, fmt.Errorf("saml: %w", err)
		}
		idp, err := ParseMetadata(raw)
		if err != nil {
			return nil, err
		}
		p.idp, p.fetchedAt = &idp, cfg.Now()
	}
	return p, nil
}

// EntityID is this side's name at the provider.
func (p *Provider) EntityID() string { return p.cfg.EntityID }

// IdP is the provider as its metadata says it, read now if it was never read
// or is a day old. A day-old copy is kept when the provider cannot be reached.
func (p *Provider) IdP(ctx context.Context) (IdP, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	now := p.cfg.Now()
	stale := p.idp == nil || (p.cfg.MetadataURL != "" && now.Sub(p.fetchedAt) > 24*time.Hour)
	// a provider that does not answer is asked again at most every half minute
	if stale && now.Sub(p.tried) > 30*time.Second {
		p.tried = now
		if idp, err := p.fetch(ctx); err == nil {
			p.idp, p.fetchedAt = &idp, now
		} else if p.idp == nil {
			return IdP{}, fmt.Errorf("%w: %v", ErrUnavailable, err)
		}
	}
	if p.idp == nil {
		return IdP{}, ErrUnavailable
	}
	return *p.idp, nil
}

func (p *Provider) fetch(ctx context.Context) (IdP, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, p.cfg.MetadataURL, nil)
	if err != nil {
		return IdP{}, err
	}
	res, err := p.cfg.Client.Do(req)
	if err != nil {
		return IdP{}, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return IdP{}, fmt.Errorf("metadata: %s", res.Status)
	}
	raw, err := io.ReadAll(io.LimitReader(res.Body, maxMetadata+1))
	if err != nil {
		return IdP{}, err
	}
	if len(raw) > maxMetadata {
		return IdP{}, errors.New("metadata: too long")
	}
	return ParseMetadata(raw)
}

// ParseMetadata reads an identity provider's metadata: an EntityDescriptor,
// or the first one with an IDPSSODescriptor in an EntitiesDescriptor.
func ParseMetadata(raw []byte) (IdP, error) {
	var one types.EntityDescriptor
	if err := xml.Unmarshal(raw, &one); err != nil || one.IDPSSODescriptor == nil {
		var many struct {
			XMLName  xml.Name                 `xml:"urn:oasis:names:tc:SAML:2.0:metadata EntitiesDescriptor"`
			Entities []types.EntityDescriptor `xml:"EntityDescriptor"`
		}
		if xml.Unmarshal(raw, &many) != nil {
			return IdP{}, errors.New("saml: the metadata is not an identity provider's")
		}
		found := false
		for _, e := range many.Entities {
			if e.IDPSSODescriptor != nil {
				one, found = e, true
				break
			}
		}
		if !found {
			return IdP{}, errors.New("saml: the metadata names no identity provider")
		}
	}
	out := IdP{EntityID: strings.TrimSpace(one.EntityID)}
	if out.EntityID == "" {
		return IdP{}, errors.New("saml: the metadata names no entityID")
	}
	for _, s := range one.IDPSSODescriptor.SingleSignOnServices {
		if s.Binding == BindingRedirect {
			out.SSOURL = strings.TrimSpace(s.Location)
			break
		}
	}
	if out.SSOURL == "" {
		return IdP{}, errors.New("saml: the identity provider offers no HTTP-Redirect sign-in")
	}
	for _, k := range one.IDPSSODescriptor.KeyDescriptors {
		if k.Use != "" && k.Use != "signing" {
			continue
		}
		for _, c := range k.KeyInfo.X509Data.X509Certificates {
			der, err := base64.StdEncoding.DecodeString(strings.Join(strings.Fields(c.Data), ""))
			if err != nil {
				return IdP{}, fmt.Errorf("saml: a certificate in the metadata: %w", err)
			}
			cert, err := x509.ParseCertificate(der)
			if err != nil {
				return IdP{}, fmt.Errorf("saml: a certificate in the metadata: %w", err)
			}
			out.Certs = append(out.Certs, cert)
		}
	}
	if len(out.Certs) == 0 {
		return IdP{}, errors.New("saml: the metadata names no signing certificate")
	}
	return out, nil
}

// LoadKeyPair reads this side's key and certificate from PEM files.
func LoadKeyPair(keyFile, certFile string) (*rsa.PrivateKey, *x509.Certificate, error) {
	pair, err := tls.LoadX509KeyPair(certFile, keyFile)
	if err != nil {
		return nil, nil, fmt.Errorf("saml: %w", err)
	}
	key, ok := pair.PrivateKey.(*rsa.PrivateKey)
	if !ok {
		return nil, nil, errors.New("saml: this side's key must be RSA: what identity providers encrypt to")
	}
	if key.N.BitLen() < 2048 {
		return nil, nil, errors.New("saml: this side's key must be 2048 bits or more")
	}
	cert, err := x509.ParseCertificate(pair.Certificate[0])
	if err != nil {
		return nil, nil, fmt.Errorf("saml: %w", err)
	}
	return key, cert, nil
}

// the library's view of the provider, built for each use: the provider's
// certificates may have changed since the last
func (p *Provider) sp(idp IdP) *saml2.SAMLServiceProvider {
	sp := &saml2.SAMLServiceProvider{
		IdentityProviderSSOURL:      idp.SSOURL,
		IdentityProviderSSOBinding:  BindingRedirect,
		IdentityProviderIssuer:      idp.EntityID,
		AssertionConsumerServiceURL: p.cfg.ACSURL,
		ServiceProviderIssuer:       p.cfg.EntityID,
		AudienceURI:                 p.cfg.EntityID,
		IDPCertificateStore:         &dsig.MemoryX509CertificateStore{Roots: idp.Certs},
		AllowMissingAttributes:      true,
		Clock:                       dsig.NewFakeClockAt(p.cfg.Now()),
		MaximumXMLTokens:            50000,
		MaximumDecompressedBodySize: 2 << 20,
	}
	if p.cfg.Key != nil {
		pair := dsig.TLSCertKeyStore(tls.Certificate{Certificate: [][]byte{p.cfg.Cert.Raw}, PrivateKey: p.cfg.Key})
		sp.SPKeyStore = pair
		sp.SPSigningKeyStore = pair
		sp.SignAuthnRequests = true
		sp.SignAuthnRequestsAlgorithm = dsig.RSASHA256SignatureMethod
	}
	return sp
}

// AuthURL is where a browser is sent to sign in, and the ID of the request
// it carries, which the answer must name.
func (p *Provider) AuthURL(ctx context.Context) (to, requestID string, err error) {
	idp, err := p.IdP(ctx)
	if err != nil {
		return "", "", err
	}
	sp := p.sp(idp)
	doc, err := sp.BuildAuthRequestDocumentNoSig()
	if err != nil {
		return "", "", err
	}
	requestID = doc.Root().SelectAttrValue("ID", "")
	if requestID == "" {
		return "", "", errors.New("saml: a request without an ID")
	}
	to, err = sp.BuildAuthURLRedirect("", doc)
	return to, requestID, err
}

// Assertion is what the provider vouched for.
type Assertion struct {
	// the assertion's own ID, and the request it answers: "" for a sign-in
	// the provider began
	ID           string
	InResponseTo string
	Issuer       string
	NameID       string
	NameIDFormat string
	// by name, and by friendly name where the provider gave one
	Attributes map[string][]string
	// the response was encrypted to this side
	Encrypted bool
}

// First is the first value of the first attribute named that has one.
func (a Assertion) First(names ...string) string {
	for _, n := range names {
		for _, v := range a.Attributes[n] {
			if v = strings.TrimSpace(v); v != "" {
				return v
			}
		}
	}
	return ""
}

// signature methods by SHA-1, and the key transport and cipher whose
// answers leak what they hide to whoever asks often enough (RSA PKCS#1 v1.5,
// Bleichenbacher's oracle; triple DES): refused, whatever key made them
var weakSignatures = [][]byte{
	[]byte("xmldsig#rsa-sha1"), []byte("xmldsig#dsa-sha1"), []byte("xmldsig#hmac-sha1"), []byte("xmldsig-more#ecdsa-sha1"),
	[]byte("xmlenc#rsa-1_5"), []byte("xmlenc#tripledes-cbc"),
}

// Verify checks a SAMLResponse as it was posted (base64) and says what it
// vouches for. Whether InResponseTo names a request this side made is the
// caller's to check: it holds them.
func (p *Provider) Verify(ctx context.Context, encoded string) (Assertion, error) {
	bad := func(format string, args ...any) (Assertion, error) {
		return Assertion{}, fmt.Errorf("%w: "+format, append([]any{ErrInvalid}, args...)...)
	}
	if len(encoded) > MaxResponse {
		return bad("too long")
	}
	encoded = strings.Join(strings.Fields(encoded), "")
	raw, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return bad("not base64")
	}
	for _, w := range weakSignatures {
		if bytes.Contains(raw, w) {
			return bad("a weak algorithm: %s", w)
		}
	}
	idp, err := p.IdP(ctx)
	if err != nil {
		return Assertion{}, err
	}
	sp := p.sp(idp)
	res, err := sp.ValidateEncodedResponse(encoded)
	if err != nil {
		return bad("%v", err)
	}
	if len(res.Assertions) != 1 {
		return bad("%d assertions, where one is expected", len(res.Assertions))
	}
	a := res.Assertions[0]
	// the Response's signature covers the assertion, or the assertion is
	// signed itself; the library refuses anything else, and this says so again
	if !res.SignatureValidated && !a.SignatureValidated {
		return bad("no signature covers the assertion")
	}
	if a.ID == "" {
		return bad("an assertion without an ID")
	}
	if a.Issuer == nil || a.Issuer.Value != idp.EntityID {
		return bad("another issuer")
	}
	now := p.cfg.Now()
	c := a.Conditions
	if c == nil || c.NotOnOrAfter == "" {
		return bad("no conditions, or no NotOnOrAfter")
	}
	until, err := time.Parse(time.RFC3339, c.NotOnOrAfter)
	if err != nil {
		return bad("NotOnOrAfter unreadable")
	}
	if !now.Before(until.Add(p.cfg.Skew)) {
		return bad("past NotOnOrAfter")
	}
	if c.NotBefore != "" {
		from, err := time.Parse(time.RFC3339, c.NotBefore)
		if err != nil {
			return bad("NotBefore unreadable")
		}
		if now.Add(p.cfg.Skew).Before(from) {
			return bad("before NotBefore")
		}
	}
	// every restriction must name this side, and there must be one
	if len(c.AudienceRestrictions) == 0 {
		return bad("no audience")
	}
	for _, r := range c.AudienceRestrictions {
		named := false
		for _, aud := range r.Audiences {
			if strings.TrimSpace(aud.Value) == p.cfg.EntityID {
				named = true
			}
		}
		if !named {
			return bad("another audience")
		}
	}
	if a.Subject == nil || a.Subject.NameID == nil || strings.TrimSpace(a.Subject.NameID.Value) == "" {
		return bad("no subject")
	}
	if a.Subject.SubjectConfirmation == nil || a.Subject.SubjectConfirmation.SubjectConfirmationData == nil {
		return bad("no subject confirmation")
	}
	// the assertion's InResponseTo is covered by its signature; the
	// Response's is only where the Response was signed, and must agree
	inResponseTo := a.Subject.SubjectConfirmation.SubjectConfirmationData.InResponseTo
	if res.InResponseTo != "" && res.InResponseTo != inResponseTo {
		return bad("the response and its assertion answer different requests")
	}
	// the library read NotOnOrAfter of the confirmation without the
	// allowance: the assertion's conditions are what the allowance is for
	seen, err := p.cfg.Replay.Seen(ctx, idp.EntityID+"|"+a.ID, until.Add(p.cfg.Skew))
	if err != nil {
		return Assertion{}, fmt.Errorf("saml: the replay cache: %w", err)
	}
	if seen {
		return bad("an assertion seen before")
	}
	out := Assertion{
		ID: a.ID, InResponseTo: inResponseTo, Issuer: idp.EntityID,
		NameID: strings.TrimSpace(a.Subject.NameID.Value), NameIDFormat: a.Subject.NameID.Format,
		Attributes: map[string][]string{}, Encrypted: len(res.EncryptedAssertions) > 0 || bytes.Contains(raw, []byte("EncryptedAssertion")),
	}
	if a.AttributeStatement != nil {
		for _, at := range a.AttributeStatement.Attributes {
			var values []string
			for _, v := range at.Values {
				if v.NameID != nil {
					values = append(values, strings.TrimSpace(v.NameID.Value))
					continue
				}
				values = append(values, strings.TrimSpace(v.Value))
			}
			out.Attributes[at.Name] = append(out.Attributes[at.Name], values...)
			if at.FriendlyName != "" && at.FriendlyName != at.Name {
				out.Attributes[at.FriendlyName] = append(out.Attributes[at.FriendlyName], values...)
			}
		}
	}
	return out, nil
}

// Metadata is this side's metadata, for the provider to read: who it is,
// where answers go, that it wants assertions signed, and its certificate
// where it has one.
func (p *Provider) Metadata() []byte {
	var b strings.Builder
	esc := func(s string) string {
		var out bytes.Buffer
		_ = xml.EscapeText(&out, []byte(s))
		return out.String()
	}
	signed := "false"
	if p.cfg.Key != nil {
		signed = "true"
	}
	b.WriteString(`<?xml version="1.0" encoding="UTF-8"?>` + "\n")
	b.WriteString(`<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" entityID="` + esc(p.cfg.EntityID) + `">` + "\n")
	b.WriteString(`  <md:SPSSODescriptor AuthnRequestsSigned="` + signed + `" WantAssertionsSigned="true" protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">` + "\n")
	if p.cfg.Cert != nil {
		cert := base64.StdEncoding.EncodeToString(p.cfg.Cert.Raw)
		for _, use := range []string{"signing", "encryption"} {
			b.WriteString(`    <md:KeyDescriptor use="` + use + `"><ds:KeyInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:X509Data><ds:X509Certificate>` + cert + `</ds:X509Certificate></ds:X509Data></ds:KeyInfo>`)
			if use == "encryption" {
				b.WriteString(`<md:EncryptionMethod Algorithm="http://www.w3.org/2009/xmlenc11#aes256-gcm"/><md:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes256-cbc"/><md:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#rsa-oaep-mgf1p"/>`)
			}
			b.WriteString("</md:KeyDescriptor>\n")
		}
	}
	b.WriteString(`    <md:NameIDFormat>urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress</md:NameIDFormat>` + "\n")
	b.WriteString(`    <md:NameIDFormat>urn:oasis:names:tc:SAML:2.0:nameid-format:persistent</md:NameIDFormat>` + "\n")
	b.WriteString(`    <md:AssertionConsumerService Binding="` + BindingPOST + `" Location="` + esc(p.cfg.ACSURL) + `" index="0" isDefault="true"/>` + "\n")
	b.WriteString("  </md:SPSSODescriptor>\n</md:EntityDescriptor>\n")
	return []byte(b.String())
}

// PEMCertificate is a certificate as PEM, for the docs and the admin page.
func PEMCertificate(c *x509.Certificate) string {
	return string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: c.Raw}))
}
