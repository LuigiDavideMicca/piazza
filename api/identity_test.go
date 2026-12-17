package api

import (
	"bytes"
	"compress/flate"
	"context"
	"encoding/base64"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"piazza/ldap"
	"piazza/saml"
	"piazza/saml/samltest"
)

// a SAML provider for the tests, and this server set to sign people in
// through it
func samlWorld(t *testing.T) (*world, *samltest.IdP) {
	t.Helper()
	openForLog(t)
	w := &world{t: t, ctx: context.Background()}
	t.Cleanup(w.cleanup)
	idp, err := samltest.New("https://idp.example.test/saml", "https://idp.example.test/sso")
	if err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(t.TempDir(), "idp.xml")
	if err := os.WriteFile(file, idp.Metadata(), 0o600); err != nil {
		t.Fatal(err)
	}
	sp, err := saml.New(saml.Config{
		EntityID: "https://piazza.test/api/saml/metadata", ACSURL: "https://piazza.test/api/saml/acs",
		MetadataFile: file, Replay: samlReplay{},
	})
	if err != nil {
		t.Fatal(err)
	}
	was := samlConf
	samlConf = &samlSetup{sp: sp, name: "Test SAML", emailAttrs: samlEmailAttrs, nameAttrs: samlNameAttrs,
		groupsAttr: "groups", groupsAttrs: []string{"groups"}}
	t.Cleanup(func() { samlConf = was })
	return w, idp
}

// a browser: its cookies, kept between the requests it makes
type samlBrowser struct {
	t       *testing.T
	cookies map[string]*http.Cookie
}

func (b *samlBrowser) do(h http.HandlerFunc, method, target string, body io.Reader) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, target, body)
	r.RemoteAddr = "198.51.100.201:4000"
	if body != nil {
		r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	}
	for _, c := range b.cookies {
		r.AddCookie(c)
	}
	rec := httptest.NewRecorder()
	h(rec, r)
	for _, c := range rec.Result().Cookies() {
		if c.MaxAge < 0 {
			delete(b.cookies, c.Name)
		} else {
			b.cookies[c.Name] = c
		}
	}
	return rec
}

// the ID of the request a start sent the browser to the provider with
func requestIDOf(t *testing.T, location string) string {
	t.Helper()
	u, err := url.Parse(location)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := base64.StdEncoding.DecodeString(u.Query().Get("SAMLRequest"))
	if err != nil {
		t.Fatal(err)
	}
	xml, err := io.ReadAll(flate.NewReader(bytes.NewReader(raw)))
	if err != nil {
		t.Fatal(err)
	}
	m := regexp.MustCompile(`ID="([^"]+)"`).FindSubmatch(xml)
	if m == nil {
		t.Fatalf("no ID in %s", xml)
	}
	return string(m[1])
}

// one sign-in, all the way: start, the provider's answer, the way back.
// mod changes the answer; the browser that comes back is back
func (b *samlBrowser) signIn(idp *samltest.IdP, email string, mod func(*samltest.Answer)) (*httptest.ResponseRecorder, string) {
	start := b.do(samlStart, "GET", "/api/saml/start?next=/w/acme", nil)
	if start.Code != http.StatusSeeOther {
		b.t.Fatalf("start: %d %s", start.Code, start.Body)
	}
	a := samltest.Answer{
		Audience: "https://piazza.test/api/saml/metadata", Recipient: "https://piazza.test/api/saml/acs",
		InResponseTo: requestIDOf(b.t, start.Header().Get("Location")), NameID: email, SignAssertion: true,
		Attributes: map[string][]string{"email": {email}, "displayName": {"Ada L."}, "groups": {"staff", "", "staff"}},
	}
	if mod != nil {
		mod(&a)
	}
	posted, err := idp.Post(a)
	if err != nil {
		b.t.Fatal(err)
	}
	acs := b.do(samlACS, "POST", "/api/saml/acs", strings.NewReader(url.Values{"SAMLResponse": {posted}}.Encode()))
	return acs, posted
}

func (b *samlBrowser) finish(acs *httptest.ResponseRecorder) *httptest.ResponseRecorder {
	to := acs.Header().Get("Location")
	if !strings.HasPrefix(to, "/api/saml/finish?t=") {
		return acs
	}
	return b.do(samlFinish, "GET", to, nil)
}

func newBrowser(t *testing.T) *samlBrowser {
	return &samlBrowser{t: t, cookies: map[string]*http.Cookie{}}
}

func TestSAMLSignsInWhomTheProviderVouchesFor(t *testing.T) {
	w, idp := samlWorld(t)
	ada := w.user("Ada", false)
	w.exec(`update users set email_verified_at = now() where id = $1`, ada)
	email := emailOf(t, ada)

	b := newBrowser(t)
	acs, _ := b.signIn(idp, email, nil)
	end := b.finish(acs)
	if end.Code != http.StatusSeeOther || end.Header().Get("Location") != "/w/acme" || b.cookies["borgo_session"] == nil {
		t.Fatalf("a confirmed address, through SAML: %d %s %v", end.Code, end.Header().Get("Location"), b.cookies)
	}
	var subject, groups string
	db_(t, `select subject, array_to_string(groups, ',') from user_identities where user_id = $1 and issuer = 'saml'`, ada).Scan(&subject, &groups)
	if subject != "https://idp.example.test/saml|"+email || groups != "staff" {
		t.Fatalf("the identity kept: %q %q", subject, groups)
	}
	// the second time, found by who the provider says they are, whatever address
	b2 := newBrowser(t)
	acs, _ = b2.signIn(idp, email, func(a *samltest.Answer) { a.Attributes["email"] = []string{"ada.new@example.test"} })
	if end := b2.finish(acs); end.Code != http.StatusSeeOther || end.Header().Get("Location") != "/w/acme" {
		t.Fatalf("the same person again: %d %s", end.Code, end.Header().Get("Location"))
	}
}

func TestSAMLAnswersThatSignNobodyIn(t *testing.T) {
	w, idp := samlWorld(t)
	ada := w.user("Ada", false)
	w.exec(`update users set email_verified_at = now() where id = $1`, ada)
	email := emailOf(t, ada)
	refused := func(what string, rec *httptest.ResponseRecorder, b *samlBrowser, note string) {
		t.Helper()
		if rec.Code != http.StatusSeeOther || rec.Header().Get("Location") != "/login?note="+note || b.cookies["borgo_session"] != nil {
			t.Errorf("%s: %d %s", what, rec.Code, rec.Header().Get("Location"))
		}
	}

	// an answer the provider never signed, and one for another request
	b := newBrowser(t)
	acs, _ := b.signIn(idp, email, func(a *samltest.Answer) { a.SignAssertion = false })
	refused("unsigned", acs, b, "sso-failed")
	b = newBrowser(t)
	acs, _ = b.signIn(idp, email, func(a *samltest.Answer) { a.InResponseTo = "_another" })
	refused("for a request this browser did not make", b.finish(acs), b, "sso-failed")

	// a sign-in the provider began, with SAML_IDP_INITIATED off
	b = newBrowser(t)
	acs, _ = b.signIn(idp, email, func(a *samltest.Answer) { a.InResponseTo = "" })
	refused("begun by the provider", acs, b, "sso-failed")

	// the attacker's own answer, posted into the victim's browser: it comes
	// back to a browser whose cookie names another request
	attacker := newBrowser(t)
	acs, _ = attacker.signIn(idp, email, nil)
	victim := newBrowser(t)
	victim.do(samlStart, "GET", "/api/saml/start", nil)
	refused("an answer for another browser", victim.finish(acs), victim, "sso-failed")
	// and, used once there, it is gone for its own browser too
	refused("the same answer, finished again", attacker.finish(acs), attacker, "sso-expired")

	// replayed: the same answer posted a second time
	b = newBrowser(t)
	acs, posted := b.signIn(idp, email, nil)
	if end := b.finish(acs); b.cookies["borgo_session"] == nil {
		t.Fatalf("the first time: %d %s", end.Code, end.Header().Get("Location"))
	}
	again := newBrowser(t)
	again.do(samlStart, "GET", "/api/saml/start", nil)
	rec := again.do(samlACS, "POST", "/api/saml/acs", strings.NewReader(url.Values{"SAMLResponse": {posted}}.Encode()))
	refused("an answer replayed", rec, again, "sso-failed")

	// A1: an address typed into a form here and never confirmed is not linked
	eve := w.withPassword("Eve")
	b = newBrowser(t)
	acs, _ = b.signIn(idp, emailOf(t, eve.UserID), nil)
	refused("an unconfirmed address", b.finish(acs), b, "sso-unconfirmed")

	// no address at all
	b = newBrowser(t)
	acs, _ = b.signIn(idp, "opaque-id-123", func(a *samltest.Answer) { delete(a.Attributes, "email") })
	refused("no address", b.finish(acs), b, "sso-unverified")
}

// Against the OpenLDAP of probes/ldap/up.sh, whose CA PIAZZA_LDAP_CA names.
func TestLDAPSignsInWithTheDirectorysPassword(t *testing.T) {
	ca := os.Getenv("PIAZZA_LDAP_CA")
	if ca == "" {
		t.Skip("PIAZZA_LDAP_CA is unset: start probes/ldap/up.sh")
	}
	openForLog(t)
	w := &world{t: t, ctx: context.Background()}
	t.Cleanup(w.cleanup)
	dir, err := ldap.New(ldap.Config{
		URL: "ldaps://127.0.0.1:6636", CAFile: ca, BindDN: "cn=admin,dc=example,dc=test", BindPassword: "admin-secret-1",
		UserBase: "ou=people,dc=example,dc=test", GroupAttr: "memberOf",
	})
	if err != nil {
		t.Fatal(err)
	}
	was := ldapConf
	ldapConf = &ldapSetup{dir: dir, name: "Test directory", groups: true, groupsFrom: "memberOf"}
	t.Cleanup(func() { ldapConf = was; dir.Close() })
	w.exec(`delete from users where email = 'cy@example.test'`)
	cy := w.withPassword("Cy")
	w.exec(`update users set email = 'cy@example.test', email_verified_at = now() where id = $1`, cy.UserID)

	send := func(name, password string) *httptest.ResponseRecorder {
		return callAt(t, ldapSignIn, "POST /api/login/ldap", "/api/login/ldap", Me{}, LDAPSignIn{Username: name, Password: password, Next: "/w/x"})
	}
	if rec := send("cy", "wrong"); rec.Code != http.StatusUnauthorized {
		t.Fatalf("a wrong password: %d %s", rec.Code, rec.Body)
	}
	if rec := send("*", "cy-secret-1"); rec.Code != http.StatusUnauthorized {
		t.Fatalf("a star for a name: %d %s", rec.Code, rec.Body)
	}
	rec := send("cy", "cy-secret-1")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"next":"/w/x"`) || !strings.Contains(rec.Header().Get("Set-Cookie"), "borgo_session") {
		t.Fatalf("the right password: %d %s", rec.Code, rec.Body)
	}
	var subject string
	var vouched bool
	db_(t, `select subject, vouched_at > now() - interval '1 minute' from user_identities where user_id = $1 and issuer = 'ldap'`, cy.UserID).Scan(&subject, &vouched)
	if !strings.HasPrefix(subject, "entryuuid:") || !vouched {
		t.Fatalf("the identity kept: %q %v", subject, vouched)
	}
	if rec := send("nomail", "nomail-secret-1"); rec.Code != http.StatusForbidden {
		t.Fatalf("a person the directory keeps no address for: %d %s", rec.Code, rec.Body)
	}
}
