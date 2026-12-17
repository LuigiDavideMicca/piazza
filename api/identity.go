package api

import (
	"strings"

	"piazza/env"
)

// The identity providers a server may sign people in through, side by side:
// OIDC (api/sso.go), SAML 2.0 (api/saml.go) and an LDAP directory
// (api/ldap.go). Each says who somebody is in its own way; from there the
// same rules hold for all three - an account is found by who the provider
// says they are, then by an address confirmed here (ssoAccount), the groups
// it said place them in workspaces (api/directory.go), SSO_SECOND_STEP says
// whether piazza asks its own code after it, SIGNIN=provider makes it the
// only door, and OIDC_RECHECK how long its word holds.

// the issuers of user_identities for the two that are not OIDC: one
// directory and one SAML provider per server. The subject says which person
// - and for SAML, of which provider
const (
	ldapIssuer = "ldap"
	samlIssuer = "saml"
)

// anyProvider says whether somebody may sign in through an identity provider at all
func anyProvider() bool { return sso != nil || ldapConf != nil || samlConf != nil }

// directoryIssuers is every provider set, as user_identities names them
func directoryIssuers() []string {
	out := []string{}
	if sso != nil {
		out = append(out, sso.Issuer)
	}
	if ldapConf != nil {
		out = append(out, ldapIssuer)
	}
	if samlConf != nil {
		out = append(out, samlIssuer)
	}
	return out
}

// groupIssuers is the providers whose groups are read now: what they said
// before counts only while they are
func groupIssuers() []string {
	out := []string{}
	if sso != nil && directoryConf.groupsClaim != "" {
		out = append(out, sso.Issuer)
	}
	if ldapConf != nil && ldapConf.groups {
		out = append(out, ldapIssuer)
	}
	if samlConf != nil && samlConf.groupsAttr != "" {
		out = append(out, samlIssuer)
	}
	return out
}

// groupsSource says where the groups come from, for the directory page:
// "" where no provider says
func groupsSource() string {
	var out []string
	if sso != nil && directoryConf.groupsClaim != "" {
		out = append(out, directoryConf.groupsClaim)
	}
	if ldapConf != nil && ldapConf.groups {
		out = append(out, ldapConf.groupsFrom)
	}
	if samlConf != nil && samlConf.groupsAttr != "" {
		out = append(out, samlConf.groupsAttr)
	}
	return strings.Join(out, ", ")
}

// providerNames is the providers by the names the sign-in page gives them
func providerNames() string {
	var out []string
	if sso != nil {
		out = append(out, strings.TrimSpace(env.Must().OIDC_NAME))
	}
	if samlConf != nil {
		out = append(out, samlConf.name)
	}
	if ldapConf != nil {
		out = append(out, ldapConf.name)
	}
	return strings.Join(out, ", ")
}

// the words for each note a sign-in through a provider may end with, as the
// sign-in page says them: an answer of the api carries the same
var providerNotes = map[string]string{
	"sso-domain":      "Accounts on this server are for other addresses than the one you signed in with.",
	"sso-no-account":  "There is no account here for that address. This server makes new ones from an invite link: follow yours and create the account there, then sign in this way.",
	"sso-unconfirmed": "An account here has your address, but the address was never confirmed, so the sign-in service does not open it. If the account is yours, ask for a new password with that address: the link confirms it. Then sign in this way again.",
	"sso-unverified":  "The sign-in service has not confirmed your email address, so it names no account here.",
	"sso-failed":      "That sign-in did not complete. Try it again.",
}
