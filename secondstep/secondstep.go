// Package secondstep is what an instance decides about the second step at
// sign-in, apart from anything that reads a database: who must have one, what
// stays open to an account that must and has none yet, and whose step it is
// for somebody who came through an identity provider.
package secondstep

import (
	"fmt"
	"path"
	"strings"
)

// Require is REQUIRE_TWO_STEP: who must have a second step.
type Require string

const (
	// each account decides for itself
	Off Require = "off"
	// instance admins must
	Admins Require = "admins"
	// every account must
	Everyone Require = "everyone"
)

// ParseRequire reads REQUIRE_TWO_STEP. A value nobody recognises is an
// error, to be refused at boot: a typo must not read as "off".
func ParseRequire(raw string) (Require, error) {
	switch v := Require(strings.ToLower(strings.TrimSpace(raw))); v {
	case Off, Admins, Everyone:
		return v, nil
	}
	return "", fmt.Errorf(`REQUIRE_TWO_STEP: expected "off", "admins" or "everyone", got %q`, raw)
}

// AfterProvider is SSO_SECOND_STEP: whose the second step is for somebody
// the identity provider signed in.
type AfterProvider string

const (
	// the provider's: piazza asks nothing after it
	Provider AfterProvider = "provider"
	// piazza's own, asked after the provider too
	Piazza AfterProvider = "piazza"
)

// ParseAfterProvider reads SSO_SECOND_STEP, and refuses what it does not know.
func ParseAfterProvider(raw string) (AfterProvider, error) {
	switch v := AfterProvider(strings.ToLower(strings.TrimSpace(raw))); v {
	case Provider, Piazza:
		return v, nil
	}
	return "", fmt.Errorf(`SSO_SECOND_STEP: expected "provider" or "piazza", got %q`, raw)
}

// Account is what the policy needs to know of whoever is signed in.
type Account struct {
	// an instance admin
	Admin bool
	// has a second step turned on
	Enrolled bool
	// this browser was signed in by the identity provider, not by a password
	ThroughProvider bool
	// a script speaking with a bot's token: it has no phone
	Script bool
}

// MustEnrol says whether an account is held at the door until it has set a
// second step up. Somebody the provider signed in is the provider's to ask,
// unless the instance said the step is piazza's.
func MustEnrol(require Require, after AfterProvider, a Account) bool {
	if a.Enrolled || a.Script {
		return false
	}
	if a.ThroughProvider && after != Piazza {
		return false
	}
	switch require {
	case Everyone:
		return true
	case Admins:
		return a.Admin
	}
	return false
}

// AsksAfterProvider says whether somebody back from the identity provider
// is asked for piazza's code before being signed in.
func AsksAfterProvider(after AfterProvider, enrolled bool) bool {
	return after == Piazza && enrolled
}

// what the api still answers to an account that must set a second step up
// and has not: setting it up - the app's code or a passkey -, reading who
// one is, leaving, and the doors
// that ask for no account at all, which the public pages are written from
var open = map[string]bool{
	"POST /api/profile/two-step/begin":   true,
	"POST /api/profile/two-step/confirm": true,
	"GET /api/profile/passkeys":          true,
	"POST /api/profile/passkeys/begin":   true,
	"POST /api/profile/passkeys":         true,
	"POST /api/login/passkey/begin":      true,
	"POST /api/login/passkey":            true,
	"GET /api/sso/second-step/passkey":   true,
	"GET /api/profile":                   true,
	"GET /api/me":                        true,
	"GET /api/instance":                  true,
	"GET /api/stats":                     true,
	"POST /api/logout":                   true,
	"POST /api/login":                    true,
	"POST /api/signup":                   true,
	"GET /api/sso/start":                 true,
	"GET /api/sso/callback":              true,
	"POST /api/sso/second-step":          true,
	"POST /api/login/ldap":               true,
	"GET /api/saml/metadata":             true,
	"GET /api/saml/start":                true,
	"POST /api/saml/acs":                 true,
	"GET /api/saml/finish":               true,
	"POST /api/password/forgot":          true,
}

// the links a letter carries: a reset, a confirmed address; and what an
// invite says, which anybody holding its link may read - taking it up is
// not here. One path element follows, the token
var openUnder = map[string]bool{
	"GET /api/invites/":         true,
	"GET /api/password/reset/":  true,
	"POST /api/password/reset/": true,
	"POST /api/verify/":         true,
}

// Open says whether a request is answered while enrolment is pending.
// Everything it does not name is closed: a route added tomorrow is closed
// until somebody opens it here.
func Open(method, requestPath string) bool {
	// as the router reads it: no doubled slash, no dot segments to hide behind
	clean := path.Clean("/" + requestPath)
	// a HEAD is a GET without its body
	if method == "HEAD" {
		method = "GET"
	}
	if open[method+" "+clean] {
		return true
	}
	dir, token := path.Split(clean)
	return token != "" && openUnder[method+" "+dir]
}
