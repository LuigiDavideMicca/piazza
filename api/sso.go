package api

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"net/http"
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

// The sign-in through the provider is borgo's oidc.Flow: it keeps the half
// of a sign-in in the browser that began it, checks the provider's answer,
// and asks ssoWhoIs who that is here. ssoThen signs them in - or, where the
// second step is piazza's, holds them for it (api/secondstep.go). A
// provider that speaks back-channel logout tells ssoSignedOutThere whom it
// signed out.
var ssoFlow = newSSOFlow(sso)

func newSSOFlow(p *oidc.Provider) *oidc.Flow[ssoWho] {
	if p == nil {
		return nil
	}
	return &oidc.Flow[ssoWho]{
		Provider:   p,
		SignIn:     ssoWhoIs,
		Then:       ssoThen,
		Fail:       ssoFail,
		SignOut:    ssoSignedOutThere,
		SeenLogout: ssoLogoutSeen,
		Next:       "/app",
		Cookie:     ssoCookie,
	}
}

// who the provider vouched for, as piazza knows them
type ssoWho struct {
	me Me
	// the provider's session they signed in with (the id token's sid), ""
	// when it names none: what a logout token names, to sign out this
	// browser and not every one of theirs
	providerSession string
}

// a sign-in that ended without one, by the note the sign-in page shows
type ssoNote string

func (n ssoNote) Error() string { return "sso: " + ssoReasons[string(n)] }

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
	http.Redirect(w, r, "/login?note="+note, http.StatusSeeOther)
}

// ssoFail is the flow's Fail: every failure is a note on the sign-in page
func ssoFail(w http.ResponseWriter, r *http.Request, err error) {
	var note ssoNote
	var refused *oidc.ProviderError
	switch {
	case errors.As(err, &note):
	case errors.Is(err, oidc.ErrUnavailable):
		note = "sso-down"
	default:
		note = "sso-failed"
		// the provider's refusals, its tokens and a callback of another
		// browser are logged by the flow; what is left is piazza's own
		if !errors.Is(err, oidc.ErrState) && !errors.Is(err, oidc.ErrToken) && !errors.As(err, &refused) {
			borgo.Log(r).Error("sso", "err", err)
		}
	}
	ssoBack(w, r, string(note))
}

func safeNextPath(raw string) string {
	if raw == "" || !strings.HasPrefix(raw, "/") || strings.HasPrefix(raw, "//") || strings.Contains(raw, "\\") {
		return "/app"
	}
	return raw
}

func ssoStart(w http.ResponseWriter, r *http.Request) {
	if ssoFlow == nil {
		fail(w, http.StatusNotFound, "this server signs nobody in that way")
		return
	}
	if !throttleIP(w, r, "sso", 30, time.Minute, "too many sign-ins begun") {
		return
	}
	ssoFlow.Start(w, r)
}

func ssoCallback(w http.ResponseWriter, r *http.Request) {
	if ssoFlow == nil {
		fail(w, http.StatusNotFound, "this server signs nobody in that way")
		return
	}
	ssoFlow.Callback(w, r)
}

// ssoWhoIs is the flow's SignIn: the account the provider's person has
// here, by the rules of ssoAccount
func ssoWhoIs(ctx context.Context, r *http.Request, claims oidc.Claims) (ssoWho, error) {
	// an address the provider has not verified is whatever somebody typed
	// there: it names no account here
	if claims.Email == "" || !claims.EmailVerified {
		return ssoWho{}, ssoNote("sso-unverified")
	}
	person := personOfClaims(claims)
	me, note := ssoAccount(ctx, person, lang.FromBrowser(r.Header.Get("Accept-Language")))
	if note != "" {
		return ssoWho{}, ssoNote(note)
	}
	// the provider vouched for them now, and said which groups they are in:
	// the workspaces whose rules name those groups hear of it
	// (api/directory.go), before the browser is let in anywhere
	directoryAtSignIn(ctx, me.UserID, person)
	return ssoWho{me: me, providerSession: claims.SessionID}, nil
}

// ssoThen is the flow's Then, and always answers: the session of the
// provider's people is piazza's to set (ssoSignIn), with its row, as after
// SAML and LDAP. SSO_SECOND_STEP: where the second step is piazza's and
// this account has one, the provider's word is half a sign-in, and the
// code is asked.
func ssoThen(w http.ResponseWriter, r *http.Request, who ssoWho, next string) (bool, error) {
	held, err := ssoHeld(w, r, who.me, next, who.providerSession)
	if err != nil || held {
		return held, err
	}
	if err := ssoSignIn(w, r, who.me, who.providerSession); err != nil {
		return false, err
	}
	audit(r, Event{Kind: "signin.provider", Actor: who.me.UserID})
	http.Redirect(w, r, next, http.StatusSeeOther)
	return true, nil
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
			borgo.LogContext(ctx).Warn("sso: an account here has the address the provider vouched for, never confirmed: not linked")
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
		borgo.LogContext(ctx).Error("sso account", "err", err)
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
