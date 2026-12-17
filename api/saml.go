package api

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/env"
	"piazza/lang"
	"piazza/saml"
)

// Signing in through a SAML 2.0 identity provider - Entra ID, Okta,
// Keycloak, ADFS, Google Workspace: SAML_IDP_METADATA_URL or _FILE, with
// PUBLIC_URL. The provider is told of piazza at PUBLIC_URL/api/saml/metadata.
// What is checked of its answers is piazza/saml's; from there it is a
// sign-in through a provider like the others (api/identity.go).
//
// The way through, and why it has three stops:
//
//  1. GET /api/saml/start makes a request, keeps its ID in a cookie of this
//     browser, and sends the browser to the provider.
//  2. The provider posts its answer to POST /api/saml/acs from its own page.
//     A browser sends no SameSite=Lax cookie with a post from another site,
//     and borgo refuses such a post to /api (api/limit.go lets this one
//     address through, for this reason). The answer is checked - signature,
//     audience, time, replay - and kept for five minutes under a random
//     token, and the browser is sent on to:
//  3. GET /api/saml/finish, where its cookie is read again: the answer must
//     be for the request this browser made. An answer posted into somebody
//     else's browser - the attacker's own, to sign the victim in as the
//     attacker - finds no request there and signs nobody in.
//
// A sign-in the provider begins (from its portal, with no request of
// piazza's) is bound to no browser at all, and is refused unless
// SAML_IDP_INITIATED says otherwise.

type samlSetup struct {
	sp           *saml.Provider
	name         string
	emailAttrs   []string
	nameAttrs    []string
	groupsAttr   string
	groupsAttrs  []string
	idpInitiated bool
}

// the names the usual providers give an address and a name, tried in turn
// where the operator named none
var (
	samlEmailAttrs = []string{"email", "mail", "Email", "emailAddress", "emailaddress",
		"http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress", "urn:oid:0.9.2342.19200300.100.1.3", "User.email"}
	samlNameAttrs = []string{"displayName", "displayname", "name", "cn",
		"http://schemas.microsoft.com/identity/claims/displayname", "urn:oid:2.16.840.1.113730.3.1.241", "urn:oid:2.5.4.3"}
)

func attrList(raw string, fallback []string) []string {
	var out []string
	for _, n := range strings.Split(raw, ",") {
		if n = strings.TrimSpace(n); n != "" {
			out = append(out, n)
		}
	}
	if len(out) == 0 {
		return fallback
	}
	return out
}

var samlConf = func() *samlSetup {
	e := env.Must()
	metaURL, metaFile := deref(e.SAML_IDP_METADATA_URL), deref(e.SAML_IDP_METADATA_FILE)
	keyFile, certFile := deref(e.SAML_SP_KEY_FILE), deref(e.SAML_SP_CERT_FILE)
	if metaURL == "" && metaFile == "" {
		if keyFile != "" || certFile != "" || deref(e.SAML_GROUPS_ATTRIBUTE) != "" {
			log.Fatalf("piazza: SAML_SP_KEY_FILE, SAML_SP_CERT_FILE or SAML_GROUPS_ATTRIBUTE is set and no SAML provider is: SAML_IDP_METADATA_URL or SAML_IDP_METADATA_FILE")
		}
		return nil
	}
	if instance.publicURL == "" {
		log.Fatalf("piazza: a SAML provider is set and PUBLIC_URL is not: the provider must be told where to send people back")
	}
	cfg := saml.Config{
		EntityID: instance.publicURL + "/api/saml/metadata", ACSURL: instance.publicURL + "/api/saml/acs",
		MetadataURL: metaURL, MetadataFile: metaFile, InsecureMetadata: e.SAML_METADATA_INSECURE,
		Replay: samlReplay{},
	}
	if keyFile != "" || certFile != "" {
		if keyFile == "" || certFile == "" {
			log.Fatalf("piazza: SAML_SP_KEY_FILE and SAML_SP_CERT_FILE go together")
		}
		var err error
		if cfg.Key, cfg.Cert, err = saml.LoadKeyPair(keyFile, certFile); err != nil {
			log.Fatalf("piazza: %v", err)
		}
	}
	sp, err := saml.New(cfg)
	if err != nil {
		log.Fatalf("piazza: %v", err)
	}
	s := &samlSetup{
		sp: sp, name: strings.TrimSpace(e.SAML_NAME), idpInitiated: e.SAML_IDP_INITIATED,
		emailAttrs: attrList(deref(e.SAML_EMAIL_ATTRIBUTE), samlEmailAttrs),
		nameAttrs:  attrList(deref(e.SAML_NAME_ATTRIBUTE), samlNameAttrs),
		groupsAttr: strings.TrimSpace(deref(e.SAML_GROUPS_ATTRIBUTE)),
	}
	s.groupsAttrs = attrList(s.groupsAttr, nil)
	if s.idpInitiated {
		log.Printf("piazza: SAML_IDP_INITIATED: a sign-in the provider begins is taken, bound to no browser")
	}
	return s
}()

// samlReplay keeps the assertions already used, in the database: a restart
// forgets none of them
type samlReplay struct{}

func (samlReplay) Seen(ctx context.Context, id string, until time.Time) (bool, error) {
	sum := sha256.Sum256([]byte(id))
	res, err := db.DB.ExecContext(ctx,
		`insert into saml_assertions_seen (id, until) values ($1, $2) on conflict (id) do nothing`, hex.EncodeToString(sum[:]), until)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n == 0, err
}

// sweepSAML forgets the assertions that have run out, and the answers
// nobody came back for
func sweepSAML(ctx context.Context) {
	if samlConf == nil {
		return
	}
	if _, err := db.DB.ExecContext(ctx, `delete from saml_assertions_seen where until < now()`); err != nil {
		borgo.LogContext(ctx).Error("saml", "err", err)
	}
	if _, err := db.DB.ExecContext(ctx, `delete from saml_pending where expires_at < now()`); err != nil {
		borgo.LogContext(ctx).Error("saml", "err", err)
	}
}

const samlCookie = "piazza_saml"

// what the browser that began a sign-in keeps of it
type samlTrip struct {
	Request string `json:"r"`
	Next    string `json:"x"`
}

func samlBack(w http.ResponseWriter, r *http.Request, note string) {
	if reason, ok := ssoReasons[note]; ok {
		if written, _ := limits.allow("sso-log|ip|"+clientIP(r), 30, time.Minute); written {
			audit(r, Event{Kind: "signin.provider", Failed: true, Nobody: true, Reason: reason, Target: "saml"})
		}
	}
	http.SetCookie(w, &http.Cookie{Name: samlCookie, Path: "/api/saml", MaxAge: -1})
	http.Redirect(w, r, "/login?note="+note, http.StatusSeeOther)
}

func samlMetadata(w http.ResponseWriter, r *http.Request) {
	if samlConf == nil {
		fail(w, http.StatusNotFound, "this server signs nobody in that way")
		return
	}
	w.Header().Set("Content-Type", "application/samlmetadata+xml")
	w.Header().Set("Cache-Control", "public, max-age=300")
	w.Write(samlConf.sp.Metadata())
}

func samlStart(w http.ResponseWriter, r *http.Request) {
	if samlConf == nil {
		fail(w, http.StatusNotFound, "this server signs nobody in that way")
		return
	}
	if !throttleIP(w, r, "sso", 30, time.Minute, "too many sign-ins begun") {
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	to, id, err := samlConf.sp.AuthURL(r.Context())
	if err != nil {
		borgo.Log(r).Error("saml", "err", err)
		samlBack(w, r, "sso-down")
		return
	}
	raw, _ := json.Marshal(samlTrip{Request: id, Next: safeNextPath(r.URL.Query().Get("next"))})
	http.SetCookie(w, &http.Cookie{
		Name: samlCookie, Value: url.QueryEscape(string(raw)), Path: "/api/saml", MaxAge: 600,
		HttpOnly: true, SameSite: http.SameSiteLaxMode, Secure: strings.HasPrefix(instance.publicURL, "https://"),
	})
	http.Redirect(w, r, to, http.StatusSeeOther)
}

// the most a post of the provider's may weigh: the answer and its RelayState
const samlMaxPost = saml.MaxResponse + 16<<10

// samlACS takes the provider's answer. It is served by the api's middleware
// itself, before borgo's check that a post comes from this site: this one
// comes from the provider's, by design, and carries nothing a session could
// lend it - the answer's signature is what it is worth.
func samlACS(w http.ResponseWriter, r *http.Request) {
	if samlConf == nil {
		fail(w, http.StatusNotFound, "this server signs nobody in that way")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	if !throttleIP(w, r, "saml-acs", 30, time.Minute, "too many sign-ins begun") {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, samlMaxPost)
	if err := r.ParseForm(); err != nil {
		samlBack(w, r, "sso-failed")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	a, err := samlConf.sp.Verify(ctx, r.PostForm.Get("SAMLResponse"))
	if err != nil {
		borgo.Log(r).Error("saml", "err", err)
		if errors.Is(err, saml.ErrUnavailable) {
			samlBack(w, r, "sso-down")
			return
		}
		samlBack(w, r, "sso-failed")
		return
	}
	if a.InResponseTo == "" && !samlConf.idpInitiated {
		borgo.LogContext(ctx).Warn("saml: a sign-in the provider began, refused: SAML_IDP_INITIATED is off")
		samlBack(w, r, "sso-failed")
		return
	}
	// a transient name is a new one at every sign-in: it names nobody twice
	if a.NameIDFormat == "urn:oasis:names:tc:SAML:2.0:nameid-format:transient" {
		borgo.LogContext(ctx).Warn("saml: the provider sent a transient NameID: set it to send a persistent one, or the address")
		samlBack(w, r, "sso-failed")
		return
	}
	p := samlPerson(a)
	raw, err := json.Marshal(p)
	if err != nil {
		samlBack(w, r, "sso-failed")
		return
	}
	token := randomHex(24)
	if _, err := db.DB.ExecContext(ctx,
		`insert into saml_pending (token, request_id, person, expires_at) values ($1, $2, $3, now() + interval '5 minutes')`,
		token, a.InResponseTo, string(raw)); err != nil {
		borgo.Log(r).Error("saml", "err", err)
		samlBack(w, r, "sso-failed")
		return
	}
	http.Redirect(w, r, "/api/saml/finish?t="+token, http.StatusSeeOther)
}

// samlPerson reads who the answer is about, by the attributes the operator
// named or the usual ones
func samlPerson(a saml.Assertion) providerPerson {
	p := providerPerson{
		Issuer: samlIssuer, Subject: a.Issuer + "|" + a.NameID,
		Email: strings.ToLower(a.First(samlConf.emailAttrs...)), Name: a.First(samlConf.nameAttrs...),
	}
	// an address for a name, where the provider sends no address apart
	if p.Email == "" && strings.Contains(a.NameID, "@") && (a.NameIDFormat == "" ||
		strings.HasSuffix(a.NameIDFormat, ":emailAddress") || strings.HasSuffix(a.NameIDFormat, ":unspecified")) {
		p.Email = strings.ToLower(a.NameID)
	}
	if len(p.Name) > 60 {
		p.Name = ""
	}
	if len(samlConf.groupsAttrs) > 0 {
		p.GroupsKnown = true
		for _, n := range samlConf.groupsAttrs {
			p.Groups = append(p.Groups, a.Attributes[n]...)
		}
		p.Groups = cleanGroups(p.Groups)
	}
	return p
}

// cleanGroups keeps the names a rule may name: trimmed, not too long, no
// control characters, each once, a thousand at most
func cleanGroups(in []string) []string {
	out := []string{}
	seen := map[string]bool{}
	for _, g := range in {
		g = strings.TrimSpace(g)
		if g == "" || len(g) > maxGroupName || strings.ContainsFunc(g, unicode.IsControl) || seen[strings.ToLower(g)] {
			continue
		}
		if len(out) == maxClaimedGroups {
			break
		}
		seen[strings.ToLower(g)] = true
		out = append(out, g)
	}
	return out
}

func samlFinish(w http.ResponseWriter, r *http.Request) {
	if samlConf == nil {
		fail(w, http.StatusNotFound, "this server signs nobody in that way")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	var trip samlTrip
	if c, err := r.Cookie(samlCookie); err == nil {
		if raw, err := url.QueryUnescape(c.Value); err == nil {
			_ = json.Unmarshal([]byte(raw), &trip)
		}
	}
	token := r.URL.Query().Get("t")
	if len(token) != 48 {
		samlBack(w, r, "sso-failed")
		return
	}
	var request, raw string
	err := db.DB.QueryRowContext(r.Context(),
		`delete from saml_pending where token = $1 and expires_at > now() returning request_id, person::text`, token).Scan(&request, &raw)
	if errors.Is(err, sql.ErrNoRows) {
		samlBack(w, r, "sso-expired")
		return
	}
	if err != nil {
		borgo.Log(r).Error("saml", "err", err)
		samlBack(w, r, "sso-failed")
		return
	}
	// the answer is for the request this browser made, or - where the
	// operator allowed it - for none
	if request != "" && (trip.Request == "" || subtle.ConstantTimeCompare([]byte(trip.Request), []byte(request)) != 1) {
		borgo.Log(r).Warn("saml: an answer came back to a browser that did not ask for it: refused")
		samlBack(w, r, "sso-failed")
		return
	}
	var p providerPerson
	if err := json.Unmarshal([]byte(raw), &p); err != nil {
		samlBack(w, r, "sso-failed")
		return
	}
	if p.Email == "" || !strings.Contains(p.Email, "@") {
		samlBack(w, r, "sso-unverified")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	me, note := ssoAccount(ctx, p, lang.FromBrowser(r.Header.Get("Accept-Language")))
	if note != "" {
		samlBack(w, r, note)
		return
	}
	directoryAtSignIn(ctx, me.UserID, p)
	next := safeNextPath(trip.Next)
	held, err := ssoHold(w, r, me, next, "")
	if err != nil {
		borgo.Log(r).Error("saml", "err", err)
		samlBack(w, r, "sso-failed")
		return
	}
	http.SetCookie(w, &http.Cookie{Name: samlCookie, Path: "/api/saml", MaxAge: -1})
	if held {
		http.Redirect(w, r, "/login/code", http.StatusSeeOther)
		return
	}
	if err := ssoSignIn(w, r, me, ""); err != nil {
		samlBack(w, r, "sso-failed")
		return
	}
	audit(r, Event{Kind: "signin.provider", Actor: me.UserID, Target: "saml"})
	http.Redirect(w, r, next, http.StatusSeeOther)
}

func init() {
	borgo.Handle("GET /api/saml/metadata", samlMetadata)
	borgo.Handle("GET /api/saml/start", samlStart)
	borgo.Handle("POST /api/saml/acs", samlACS)
	borgo.Handle("GET /api/saml/finish", samlFinish)
}
