package secondstep

import "testing"

func TestParseRequire(t *testing.T) {
	for raw, want := range map[string]Require{"off": Off, "admins": Admins, "everyone": Everyone, " Everyone ": Everyone, "ADMINS": Admins} {
		if got, err := ParseRequire(raw); err != nil || got != want {
			t.Errorf("ParseRequire(%q) = %q, %v; want %q", raw, got, err, want)
		}
	}
	// a typo is not "off", and neither is nothing at all: the default is env.ts's to give
	for _, raw := range []string{"", "on", "true", "1", "all", "admin", "everybody", "off,admins"} {
		if got, err := ParseRequire(raw); err == nil {
			t.Errorf("ParseRequire(%q) = %q; want it refused", raw, got)
		}
	}
}

func TestParseAfterProvider(t *testing.T) {
	for raw, want := range map[string]AfterProvider{"provider": Provider, "piazza": Piazza, " Piazza": Piazza} {
		if got, err := ParseAfterProvider(raw); err != nil || got != want {
			t.Errorf("ParseAfterProvider(%q) = %q, %v; want %q", raw, got, err, want)
		}
	}
	for _, raw := range []string{"", "idp", "both", "off", "true"} {
		if got, err := ParseAfterProvider(raw); err == nil {
			t.Errorf("ParseAfterProvider(%q) = %q; want it refused", raw, got)
		}
	}
}

func TestMustEnrol(t *testing.T) {
	member := Account{}
	admin := Account{Admin: true}
	for _, c := range []struct {
		what    string
		require Require
		after   AfterProvider
		who     Account
		want    bool
	}{
		{"off asks nobody", Off, Provider, member, false},
		{"off asks no admin", Off, Provider, admin, false},
		{"off asks nobody, whoever the step belongs to", Off, Piazza, Account{Admin: true, ThroughProvider: true}, false},

		{"admins asks an admin", Admins, Provider, admin, true},
		{"admins leaves a member alone", Admins, Provider, member, false},
		{"admins is content with an admin who has one", Admins, Provider, Account{Admin: true, Enrolled: true}, false},

		{"everyone asks a member", Everyone, Provider, member, true},
		{"everyone asks an admin", Everyone, Provider, admin, true},
		{"everyone is content with whoever has one", Everyone, Provider, Account{Enrolled: true}, false},

		{"a bot's token has no phone", Everyone, Piazza, Account{Script: true}, false},
		{"nor has an admin's", Admins, Piazza, Account{Script: true, Admin: true}, false},

		{"somebody the provider signed in is the provider's to ask", Everyone, Provider, Account{ThroughProvider: true}, false},
		{"an admin too", Admins, Provider, Account{ThroughProvider: true, Admin: true}, false},
		{"unless the step is piazza's", Everyone, Piazza, Account{ThroughProvider: true}, true},
		{"for an admin too", Admins, Piazza, Account{ThroughProvider: true, Admin: true}, true},
		{"and then a member is still left alone where only admins are asked", Admins, Piazza, Account{ThroughProvider: true}, false},
		{"and whoever has one is through", Everyone, Piazza, Account{ThroughProvider: true, Enrolled: true}, false},

		{"the same account by its password is asked, whoever the provider's people belong to", Everyone, Provider, Account{ThroughProvider: false}, true},
		{"a policy nobody parsed asks nobody", Require("sometimes"), Provider, admin, false},
	} {
		if got := MustEnrol(c.require, c.after, c.who); got != c.want {
			t.Errorf("%s: MustEnrol(%q, %q, %+v) = %v", c.what, c.require, c.after, c.who, got)
		}
	}
}

func TestAsksAfterProvider(t *testing.T) {
	for _, c := range []struct {
		after    AfterProvider
		enrolled bool
		want     bool
	}{
		{Provider, false, false},
		{Provider, true, false},
		{Piazza, false, false},
		{Piazza, true, true},
	} {
		if got := AsksAfterProvider(c.after, c.enrolled); got != c.want {
			t.Errorf("AsksAfterProvider(%q, %v) = %v", c.after, c.enrolled, got)
		}
	}
}

func TestOpen(t *testing.T) {
	for _, c := range []struct {
		method, path string
		want         bool
	}{
		// setting it up, and nothing else of the second step
		{"POST", "/api/profile/two-step/begin", true},
		{"POST", "/api/profile/two-step/confirm", true},
		{"POST", "/api/profile/two-step/off", false},
		{"GET", "/api/profile/two-step/begin", false},
		// who one is, read and not written
		{"GET", "/api/profile", true},
		{"HEAD", "/api/profile", true},
		{"PATCH", "/api/profile", false},
		{"GET", "/api/me", true},
		{"GET", "/api/instance", true},
		{"GET", "/api/stats", true},
		// what an invite says, and not taking it up
		{"GET", "/api/invites/abc123", true},
		{"POST", "/api/invites/abc123/accept", false},
		{"GET", "/api/invites/abc123/accept", false},
		{"GET", "/api/invites", false},
		// leaving, and coming back in
		{"POST", "/api/logout", true},
		{"POST", "/api/login", true},
		{"GET", "/api/sso/start", true},
		{"GET", "/api/sso/callback", true},
		{"POST", "/api/sso/second-step", true},
		{"POST", "/api/login/ldap", true},
		{"GET", "/api/saml/start", true},
		{"POST", "/api/saml/acs", true},
		{"GET", "/api/saml/finish", true},
		// what a letter's link opens
		{"POST", "/api/password/forgot", true},
		{"GET", "/api/password/reset/abc123", true},
		{"POST", "/api/password/reset/abc123", true},
		{"POST", "/api/verify/abc123", true},
		{"POST", "/api/verify/", false},
		{"POST", "/api/verify/abc/def", false},
		{"DELETE", "/api/verify/abc123", false},
		// the rest of the account
		{"POST", "/api/profile/password", false},
		{"POST", "/api/profile/email", false},
		{"POST", "/api/profile/delete", false},
		{"GET", "/api/profile/export", false},
		{"GET", "/api/profile/sessions", false},
		{"POST", "/api/profile/sessions/revoke", false},
		{"DELETE", "/api/profile/sessions/abc", false},
		{"POST", "/api/profile/avatar", false},
		{"PUT", "/api/profile/language", false},
		// the workspaces and what is said in them
		{"GET", "/api/workspaces", false},
		{"POST", "/api/workspaces", false},
		{"GET", "/api/w/acme", false},
		{"GET", "/api/w/acme/channels/1/messages", false},
		{"POST", "/api/w/acme/channels/1/messages", false},
		{"GET", "/api/w/acme/export", false},
		{"GET", "/api/attachments/7", false},
		{"GET", "/api/avatars/abc", false},
		{"POST", "/api/push/subscriptions", false},
		// the instance
		{"GET", "/api/admin/overview", false},
		{"POST", "/api/admin/users/3/two-step-off", false},
		// a route nobody wrote yet
		{"GET", "/api/something/new", false},
		{"GET", "/api", false},
		{"GET", "", false},
		// a path that is an open one only until it is read as the router reads it
		{"GET", "/api/profile/../w/acme", false},
		{"GET", "/api/profile/../../api/w/acme/export", false},
		{"POST", "/api/verify/../admin/users/3/suspend", false},
		{"POST", "/api/verify/..", false},
		{"GET", "/api/password/reset/../../admin/overview", false},
		{"GET", "/api/profile/x", false},
		{"GET", "/api/profilex", false},
		{"GET", "/api/me/../w/acme", false},
		// and the same door however its slashes are doubled
		{"GET", "/api/profile/", true},
		{"GET", "//api//profile", true},
		{"POST", "/api/w/../logout", true},
		// a method written another way is another method
		{"get", "/api/profile", false},
		{"POST", "/api/me", false},
	} {
		if got := Open(c.method, c.path); got != c.want {
			t.Errorf("Open(%q, %q) = %v, want %v", c.method, c.path, got, c.want)
		}
	}
}
