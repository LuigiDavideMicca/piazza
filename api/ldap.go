package api

import (
	"errors"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/env"
	"piazza/lang"
	"piazza/ldap"
)

// Signing in with the name and password somebody has in the organisation's
// directory - OpenLDAP, Active Directory, FreeIPA: LDAP_URL and
// LDAP_USER_BASE, and the rest of LDAP_* (docs/ldap-and-saml.md). The
// directory checks the password; piazza never keeps it, nor a hash of it.
// From there it is a sign-in through a provider like the others
// (api/identity.go): the account found by the directory's ID for the
// person, then by an address confirmed here; their groups placed by the
// workspaces' rules; SSO_SECOND_STEP; SIGNIN=provider.
//
// Somebody the directory no longer knows, or has disabled, signs in no more
// from that moment; the browsers they are already signed in with last until
// OIDC_RECHECK, which holds for the directory too: set it, and nobody stays
// in longer than that without the directory saying yes again.

type ldapSetup struct {
	dir  *ldap.Directory
	name string
	// the directory is asked about groups, and how
	groups     bool
	groupsFrom string
}

var ldapConf = func() *ldapSetup {
	e := env.Must()
	if deref(e.LDAP_URL) == "" {
		if deref(e.LDAP_USER_BASE) != "" || deref(e.LDAP_BIND_DN) != "" {
			log.Fatalf("piazza: LDAP_USER_BASE or LDAP_BIND_DN is set and LDAP_URL is not")
		}
		return nil
	}
	password := deref(e.LDAP_BIND_PASSWORD)
	if file := deref(e.LDAP_BIND_PASSWORD_FILE); file != "" {
		if password != "" {
			log.Fatalf("piazza: LDAP_BIND_PASSWORD and LDAP_BIND_PASSWORD_FILE are both set: one of the two")
		}
		raw, err := os.ReadFile(file)
		if err != nil {
			log.Fatalf("piazza: LDAP_BIND_PASSWORD_FILE: %v", err)
		}
		password = strings.TrimRight(string(raw), "\r\n")
	}
	if deref(e.LDAP_BIND_DN) != "" && password == "" {
		log.Fatalf("piazza: LDAP_BIND_DN is set and its password is not: LDAP_BIND_PASSWORD or LDAP_BIND_PASSWORD_FILE")
	}
	cfg := ldap.Config{
		URL: deref(e.LDAP_URL), StartTLS: e.LDAP_STARTTLS, Insecure: e.LDAP_INSECURE, CAFile: deref(e.LDAP_CA_FILE),
		BindDN: deref(e.LDAP_BIND_DN), BindPassword: password,
		UserBase: deref(e.LDAP_USER_BASE), UserFilter: e.LDAP_USER_FILTER,
		UsernameAttr: e.LDAP_USERNAME_ATTRIBUTE, EmailAttr: e.LDAP_EMAIL_ATTRIBUTE, NameAttr: e.LDAP_NAME_ATTRIBUTE, IDAttr: deref(e.LDAP_ID_ATTRIBUTE),
		GroupAttr: deref(e.LDAP_GROUP_ATTRIBUTE), GroupBase: deref(e.LDAP_GROUP_BASE), GroupFilter: deref(e.LDAP_GROUP_FILTER),
		Nested: e.LDAP_NESTED_GROUPS, GroupName: e.LDAP_GROUP_NAME,
	}
	dir, err := ldap.New(cfg)
	if err != nil {
		log.Fatalf("piazza: %v", err)
	}
	if dir.Insecure() {
		log.Printf("piazza: LDAP_INSECURE: passwords cross the network to the directory unencrypted. For a lab only")
	}
	s := &ldapSetup{dir: dir, name: strings.TrimSpace(e.LDAP_NAME)}
	var from []string
	if cfg.GroupAttr != "" {
		from = append(from, cfg.GroupAttr)
	}
	if cfg.Nested {
		from = append(from, "nested groups under "+cfg.GroupBase)
	} else if cfg.GroupFilter != "" {
		from = append(from, cfg.GroupFilter)
	}
	s.groups, s.groupsFrom = len(from) > 0, strings.Join(from, " + ")
	return s
}()

type LDAPSignIn struct {
	Username string `json:"username"`
	Password string `json:"password"`
	// where to go afterwards: a path of this server
	Next string `json:"next"`
}

type LDAPSignedIn struct {
	// where to go now
	Next string `json:"next"`
	// piazza asks its own second step first (SSO_SECOND_STEP=piazza): the
	// page goes to /login/code, where the sign-in waits for five minutes
	Held bool `json:"held"`
}

// A sign-in with the name and password of the directory. Wrong name and
// wrong password are one answer, and each name is held to five tries in a
// quarter of an hour: a guesser here would otherwise lock the person out
// of the directory, and of everything else it opens.
//
//borgo:route POST /api/login/ldap
func ldapSignIn(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if ldapConf == nil {
		fail(w, http.StatusNotFound, "this server signs nobody in that way")
		return
	}
	if !throttleIP(w, r, "login", 10, time.Minute, "too many attempts to sign in") ||
		!throttleIP(w, r, "login-hour", 60, time.Hour, "too many attempts to sign in") {
		return
	}
	in, err := borgo.Bind[LDAPSignIn](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	name := strings.ToLower(strings.TrimSpace(in.Username))
	if len(name) > 256 {
		name = name[:256]
	}
	if ok, wait := limits.allow("ldap|name|"+name, 5, 15*time.Minute); !ok {
		audit(r, Event{Kind: "signin.provider", Failed: true, Nobody: true, Reason: "too many tries", Target: "ldap"})
		w.Header().Set("Retry-After", strconv.Itoa(int(wait/time.Second)+1))
		fail(w, http.StatusTooManyRequests, "too many tries for that name: wait a few minutes")
		return
	}
	person, err := ldapConf.dir.Authenticate(r.Context(), in.Username, in.Password)
	switch {
	case errors.Is(err, ldap.ErrInvalid):
		audit(r, Event{Kind: "signin.provider", Failed: true, Nobody: true, Reason: "wrong name or password", Target: "ldap"})
		failField(w, http.StatusUnauthorized, "password", "wrong name or password")
		return
	case err != nil:
		borgo.Log(r).Error("ldap", "err", err)
		audit(r, Event{Kind: "signin.provider", Failed: true, Nobody: true, Reason: "provider unreachable", Target: "ldap"})
		fail(w, http.StatusServiceUnavailable, "the directory could not be reached: try again in a moment")
		return
	}
	// the directory keeps no address for them: there is nothing an account
	// here could be found or made by
	if person.Email == "" || !strings.Contains(person.Email, "@") {
		audit(r, Event{Kind: "signin.provider", Failed: true, Nobody: true, Reason: "address not verified", Target: "ldap"})
		fail(w, http.StatusForbidden, "the directory holds no email address for you: ask whoever runs it to add one")
		return
	}
	p := providerPerson{
		Issuer: ldapIssuer, Subject: person.ID, Email: person.Email, Name: person.Name, Username: person.Username,
		Groups: person.Groups, GroupsKnown: person.GroupsKnown,
	}
	me, note := ssoAccount(r.Context(), p, lang.FromBrowser(r.Header.Get("Accept-Language")))
	if note != "" {
		audit(r, Event{Kind: "signin.provider", Failed: true, Nobody: true, Reason: ssoReasons[note], Target: "ldap"})
		fail(w, http.StatusForbidden, providerNotes[note])
		return
	}
	directoryAtSignIn(r.Context(), me.UserID, p)
	next := safeNextPath(in.Next)
	held, err := ssoHold(w, r, me, next, "")
	if err != nil {
		borgo.Log(r).Error("ldap", "err", err)
		fail(w, http.StatusInternalServerError, "could not sign you in")
		return
	}
	if held {
		borgo.JSON(w, http.StatusOK, LDAPSignedIn{Held: true})
		return
	}
	if err := ssoSignIn(w, r, me, ""); err != nil {
		fail(w, http.StatusInternalServerError, "could not sign you in")
		return
	}
	audit(r, Event{Kind: "signin.provider", Actor: me.UserID, Target: "ldap"})
	borgo.JSON(w, http.StatusOK, LDAPSignedIn{Next: next})
}
