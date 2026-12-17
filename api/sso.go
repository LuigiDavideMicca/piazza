package api

import (
	"context"
	"crypto/subtle"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"
	"github.com/LuigiDavideMicca/borgo/oidc"

	"piazza/db"
	"piazza/env"
	"piazza/lang"
)

// Signing in through the identity provider an organisation already has:
// OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET, with PUBLIC_URL for
// the address the provider sends people back to. The provider says who
// somebody is; whether they may have an account here is still this
// server's to say - SIGNUPS, and SIGNUP_DOMAINS. Whether a second step is
// asked after it is SSO_SECOND_STEP's: api/secondstep.go.

var sso = func() *oidc.Provider {
	e := env.Must()
	if deref(e.OIDC_ISSUER) == "" || deref(e.OIDC_CLIENT_ID) == "" || deref(e.OIDC_CLIENT_SECRET) == "" {
		return nil
	}
	if instance.publicURL == "" {
		log.Fatalf("piazza: OIDC_ISSUER is set and PUBLIC_URL is not: the provider must be told where to send people back")
	}
	p := &oidc.Provider{
		Issuer:       deref(e.OIDC_ISSUER),
		ClientID:     deref(e.OIDC_CLIENT_ID),
		ClientSecret: deref(e.OIDC_CLIENT_SECRET),
		RedirectURL:  instance.publicURL + "/api/sso/callback",
	}
	// OIDC_SCOPES: what else is asked beside what is always asked, for a
	// provider that sends the groups only when asked for them (Okta)
	if extra := strings.Fields(strings.ReplaceAll(deref(e.OIDC_SCOPES), ",", " ")); len(extra) > 0 {
		p.Scopes = append([]string{"openid", "email", "profile"}, extra...)
	}
	if err := p.Usable(); err != nil {
		log.Fatalf("piazza: %v", err)
	}
	return p
}()

// the domains an address must be at to have an account here: none means any
var signupDomains = func() map[string]bool {
	out := map[string]bool{}
	for _, d := range strings.Split(deref(env.Must().SIGNUP_DOMAINS), ",") {
		if d = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(d), "@")); d != "" {
			out[d] = true
		}
	}
	return out
}()

func domainAllowed(email string) bool {
	if len(signupDomains) == 0 {
		return true
	}
	at := strings.LastIndexByte(email, '@')
	return at >= 0 && signupDomains[strings.ToLower(email[at+1:])]
}

const ssoCookie = "piazza_sso"

// what is remembered between the two halves of a sign-in, in the browser
// that began it and nowhere else
type ssoTrip struct {
	State    string `json:"s"`
	Nonce    string `json:"n"`
	Verifier string `json:"v"`
	Next     string `json:"x"`
}

// why a sign-in through the provider ended without one, as the log says it
var ssoReasons = map[string]string{
	"sso-down":        "provider unreachable",
	"sso-failed":      "provider refused",
	"sso-unverified":  "address not verified",
	"sso-domain":      "address not allowed",
	"sso-no-account":  "no such account",
	"sso-unconfirmed": "the account's address not confirmed",
}

func ssoBack(w http.ResponseWriter, r *http.Request, note string) {
	// the callback is open to anybody with a browser, and a failure costs it
	// nothing: thirty lines a minute from one address, and the rest unwritten
	if reason, ok := ssoReasons[note]; ok {
		if written, _ := limits.allow("sso-log|ip|"+clientIP(r), 30, time.Minute); written {
			audit(r, Event{Kind: "signin.provider", Failed: true, Nobody: true, Reason: reason})
		}
	}
	http.SetCookie(w, &http.Cookie{Name: ssoCookie, Path: "/api/sso", MaxAge: -1})
	http.Redirect(w, r, "/login?note="+note, http.StatusSeeOther)
}

func safeNextPath(raw string) string {
	if raw == "" || !strings.HasPrefix(raw, "/") || strings.HasPrefix(raw, "//") || strings.Contains(raw, "\\") {
		return "/app"
	}
	return raw
}

func ssoStart(w http.ResponseWriter, r *http.Request) {
	if sso == nil {
		fail(w, http.StatusNotFound, "this server signs nobody in that way")
		return
	}
	if !throttleIP(w, r, "sso", 30, time.Minute, "too many sign-ins begun") {
		return
	}
	trip := ssoTrip{State: randomHex(16), Nonce: randomHex(16), Verifier: randomHex(32), Next: safeNextPath(r.URL.Query().Get("next"))}
	to, err := sso.AuthURL(r.Context(), trip.State, trip.Nonce, trip.Verifier)
	if err != nil {
		borgo.Log(r).Error("sso", "err", err)
		ssoBack(w, r, "sso-down")
		return
	}
	raw, _ := json.Marshal(trip)
	http.SetCookie(w, &http.Cookie{
		Name: ssoCookie, Value: url.QueryEscape(string(raw)), Path: "/api/sso", MaxAge: 600,
		HttpOnly: true, SameSite: http.SameSiteLaxMode, Secure: strings.HasPrefix(instance.publicURL, "https://"),
	})
	w.Header().Set("Cache-Control", "no-store")
	http.Redirect(w, r, to, http.StatusSeeOther)
}

func ssoCallback(w http.ResponseWriter, r *http.Request) {
	if sso == nil {
		fail(w, http.StatusNotFound, "this server signs nobody in that way")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	var trip ssoTrip
	if c, err := r.Cookie(ssoCookie); err == nil {
		if raw, err := url.QueryUnescape(c.Value); err == nil {
			_ = json.Unmarshal([]byte(raw), &trip)
		}
	}
	q := r.URL.Query()
	// the browser that comes back must be the one that left: a link to this
	// address carrying somebody else's code signs nobody in
	if trip.State == "" || subtle.ConstantTimeCompare([]byte(trip.State), []byte(q.Get("state"))) != 1 || q.Get("code") == "" {
		ssoBack(w, r, "sso-failed")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	claims, err := sso.Exchange(ctx, q.Get("code"), trip.Verifier, trip.Nonce)
	if err != nil {
		borgo.Log(r).Error("sso", "err", err)
		ssoBack(w, r, "sso-failed")
		return
	}
	// an address the provider has not verified is whatever somebody typed
	// there: it names no account here
	if claims.Email == "" || !claims.EmailVerified {
		ssoBack(w, r, "sso-unverified")
		return
	}
	person := personOfClaims(claims)
	me, note := ssoAccount(ctx, person, lang.FromBrowser(r.Header.Get("Accept-Language")))
	if note != "" {
		ssoBack(w, r, note)
		return
	}
	// the provider vouched for them now, and said which groups they are in:
	// the workspaces whose rules name those groups hear of it
	// (api/directory.go), before the browser is let in anywhere
	directoryAtSignIn(ctx, me.UserID, person)
	// SSO_SECOND_STEP: where the second step is piazza's and this account
	// has one, the provider's word is half a sign-in, and the code is asked
	held, err := ssoHeld(w, r, me, trip.Next)
	if err != nil {
		borgo.Log(r).Error("sso", "err", err)
		ssoBack(w, r, "sso-failed")
		return
	}
	if held {
		return
	}
	if err := ssoSignIn(w, r, me); err != nil {
		ssoBack(w, r, "sso-failed")
		return
	}
	audit(r, Event{Kind: "signin.provider", Actor: me.UserID})
	http.SetCookie(w, &http.Cookie{Name: ssoCookie, Path: "/api/sso", MaxAge: -1})
	http.Redirect(w, r, safeNextPath(trip.Next), http.StatusSeeOther)
}

// linkableByAddress is whether an account found by its address may be
// linked to the provider's person who has that address: the address was
// confirmed here, or the account is a shell nobody has used - no password,
// no second step, never signed in, linked to nobody - as SCIM and an
// import make them.
const linkableByAddress = `(email_verified_at is not null or (
	hash = '!' and totp_enabled_at is null
	and not exists (select 1 from passkeys p where p.user_id = users.id)
	and not exists (select 1 from sessions s where s.user_id = users.id)
	and not exists (select 1 from user_identities i where i.user_id = users.id)))`

// signOutEverywhere ends every session of an account: the line moves past
// now, and the rows say so. The browser about to be signed in is signed in
// past the line.
func signOutEverywhere(ctx context.Context, userID int64) error {
	line := time.Now().Truncate(time.Millisecond).Add(time.Millisecond)
	if _, err := db.DB.ExecContext(ctx, `update users set sessions_valid_from = $1 where id = $2`, line, userID); err != nil {
		return err
	}
	if _, err := db.DB.ExecContext(ctx, `update sessions set revoked_at = now() where user_id = $1 and revoked_at is null`, userID); err != nil {
		return err
	}
	recheckSockets(userID)
	time.Sleep(time.Until(line))
	return nil
}

var notUsername = regexp.MustCompile(`[^a-z0-9._-]+`)

// providerPerson is somebody an identity provider vouched for, whichever
// way it speaks: OIDC here, SAML (api/saml.go), an LDAP directory
// (api/ldap.go). The same rules find their account and apply their groups,
// whichever it was.
type providerPerson struct {
	// who the provider is, and who it says this is there: together they
	// name the person in user_identities
	Issuer, Subject string
	// the address the provider vouched for, and the name it gave
	Email, Name string
	// what the account's name here is made from, where one is made: "" for
	// the address's local part
	Username string
	// the groups it said, and whether it said anything of groups at all
	Groups      []string
	GroupsKnown bool
}

func personOfClaims(claims oidc.Claims) providerPerson {
	groups, known := groupsOf(claims.Raw, directoryConf.groupsClaim)
	return providerPerson{Issuer: sso.Issuer, Subject: claims.Subject, Email: claims.Email, Name: claims.Name, Groups: groups, GroupsKnown: known}
}

// ssoAccount finds the account a provider's person has here, or makes one:
// by who the provider says they are, then by the address it verified, then
// - where this server takes new accounts - a new one. The second return is
// the note the sign-in page shows when there is none to be had. browser is
// the language the browser asked for, for an account made here
func ssoAccount(ctx context.Context, claims providerPerson, browser string) (Me, string) {
	var me Me
	var suspended bool
	// the language they chose rides in the session, as it does after a password
	scan := func(row *sql.Row) error {
		return row.Scan(&me.UserID, &me.Username, &me.DisplayName, &suspended, &me.Lang)
	}
	err := scan(db.DB.QueryRowContext(ctx,
		`select u.id, u.username, u.display_name, u.suspended_at is not null, u.language
		   from user_identities i join users u on u.id = i.user_id where i.issuer = $1 and i.subject = $2`, claims.Issuer, claims.Subject))
	if errors.Is(err, sql.ErrNoRows) {
		if !domainAllowed(claims.Email) {
			return Me{}, "sso-domain"
		}
		var linkable bool
		err = db.DB.QueryRowContext(ctx,
			`select id, username, display_name, suspended_at is not null, language, `+linkableByAddress+`
			   from users where email = $1`, claims.Email).Scan(&me.UserID, &me.Username, &me.DisplayName, &suspended, &me.Lang, &linkable)
		linked := err == nil
		if errors.Is(err, sql.ErrNoRows) {
			if live().signups != "open" && !instanceEmpty(ctx) {
				return Me{}, "sso-no-account"
			}
			me, err = ssoCreate(ctx, claims, browser)
		}
		// an address typed into a form here and never confirmed is anybody's:
		// somebody who signed up with it, or moved an account to it, before
		// its owner came through the provider is not handed that owner's
		// sign-ins. The owner confirms it - a reset link to the address does,
		// and takes from the account whatever its holder set up - and comes
		// back
		if linked && !linkable {
			log.Printf("sso: an account here has the address the provider vouched for, never confirmed: not linked")
			return Me{}, "sso-unconfirmed"
		}
		if err == nil {
			// the provider vouched for the address: from now on this person
			// is found by who they are there, whatever address they carry
			_, err = db.DB.ExecContext(ctx,
				`insert into user_identities (issuer, subject, user_id) values ($1, $2, $3) on conflict do nothing`, claims.Issuer, claims.Subject, me.UserID)
			if err == nil {
				_, err = db.DB.ExecContext(ctx, `update users set email_verified_at = coalesce(email_verified_at, now()) where id = $1`, me.UserID)
			}
			// an account that was here before is a way in more from now on:
			// the browsers signed in before it are signed out, and the
			// account's security log says so
			if err == nil && linked {
				err = signOutEverywhere(ctx, me.UserID)
				auditFrom(ctx, Event{Kind: "signin.linked", Subject: me.UserID, Nobody: true})
			}
		}
	}
	if err != nil {
		log.Printf("sso account: %v", err)
		return Me{}, "sso-failed"
	}
	if suspended {
		return Me{}, "sso-failed"
	}
	return me, ""
}

// a new account for somebody the provider vouched for. It has no password:
// the hash is one no password matches, until its owner sets one by mail.
// browser is the language the browser asked for, for the letters to the
// account it makes: "" for none piazza speaks
func ssoCreate(ctx context.Context, claims providerPerson, browser string) (Me, error) {
	local := claims.Email[:strings.IndexByte(claims.Email, '@')]
	from := local
	if claims.Username != "" {
		from = claims.Username
	}
	base := strings.Trim(notUsername.ReplaceAllString(strings.ToLower(from), "-"), "-._")
	if len(base) < 2 {
		base = "member"
	}
	if len(base) > 24 {
		base = base[:24]
	}
	display := claims.Name
	if display == "" || len(display) > 60 {
		display = local
		if len(display) > 60 {
			display = display[:60]
		}
	}
	for try := 0; try < 20; try++ {
		username := base
		if try > 0 {
			username = base + randomHex(2)
		}
		var me Me
		err := db.DB.QueryRowContext(ctx,
			`insert into users (email, username, display_name, hash, instance_admin, email_verified_at, browser_language)
			 values ($1, $2, $3, '!', not exists (select 1 from users where demo = ''), now(), $4)
			 on conflict (username) do nothing returning id, username, display_name`,
			claims.Email, username, display, browser).Scan(&me.UserID, &me.Username, &me.DisplayName)
		if err == nil {
			revalidateStats()
			return me, nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return Me{}, err
		}
	}
	return Me{}, errors.New("no free username")
}

func init() {
	borgo.Handle("GET /api/sso/start", ssoStart)
	borgo.Handle("GET /api/sso/callback", ssoCallback)
}
