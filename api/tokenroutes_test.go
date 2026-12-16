package api

import (
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"
)

var routeComment = regexp.MustCompile(`(?m)^//borgo:route ([A-Z]+ /\S+)\s*$`)

// every route the api's source declares, by its comment: what borgogen reads
func declaredRoutes(t *testing.T) []string {
	t.Helper()
	paths, err := filepath.Glob("*.go")
	if err != nil {
		t.Fatal(err)
	}
	var out []string
	for _, path := range paths {
		if strings.HasSuffix(path, "_test.go") || strings.HasSuffix(path, ".gen.go") {
			continue
		}
		raw, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		for _, m := range routeComment.FindAllStringSubmatch(string(raw), -1) {
			out = append(out, m[1])
		}
	}
	sort.Strings(out)
	return out
}

// A route added without a line in api/tokenroutes.go fails here: whether a
// token may call it is decided by somebody, never by nobody. And a line for
// a route that is gone fails too, so the list stays the routes there are.
func TestEveryRouteIsDecidedForTokens(t *testing.T) {
	declared := declaredRoutes(t)
	if len(declared) < 150 {
		t.Fatalf("only %d routes found: the reading of the source is broken", len(declared))
	}
	known := map[string]bool{}
	for _, route := range declared {
		known[route] = true
		if _, ok := tokenRoutes[route]; !ok {
			t.Errorf("%s is not in api/tokenroutes.go: say whether a token reads it, writes it, or never calls it", route)
		}
	}
	for route := range tokenRoutes {
		if !known[route] {
			t.Errorf("api/tokenroutes.go has %s, which is no route of the api", route)
		}
	}
}

// What a token is for stays open to it, each scope to its own half, and the
// keys of a workspace, an account and the instance stay closed to both.
func TestWhatATokenMayCall(t *testing.T) {
	both := []string{scopeRead, scopeWrite}
	may := func(scopes []string, method, path string) bool {
		return tokenMay(httptest.NewRequest(method, path, nil), scopes)
	}
	for _, c := range []struct {
		method, path string
		read, write  bool
	}{
		{"GET", "/api/me", true, false},
		{"GET", "/api/w/acme", true, false},
		{"GET", "/api/w/acme/channels/7/messages", true, false},
		{"GET", "/api/w/acme/search", true, false},
		{"GET", "/api/attachments/abc", true, false},
		{"GET", "/api/w/acme/events", true, false},
		{"GET", "/api/openapi.json", true, false},
		{"POST", "/api/w/acme/channels/7/messages", false, true},
		{"PATCH", "/api/w/acme/channels/7/messages/9", false, true},
		{"DELETE", "/api/w/acme/channels/7/messages/9", false, true},
		{"POST", "/api/w/acme/channels/7/messages/9/reactions", false, true},
		{"POST", "/api/w/acme/channels/7/attachments", false, true},
	} {
		if got := may([]string{scopeRead}, c.method, c.path); got != c.read {
			t.Errorf("read on %s %s: %v", c.method, c.path, got)
		}
		if got := may([]string{scopeWrite}, c.method, c.path); got != c.write {
			t.Errorf("write on %s %s: %v", c.method, c.path, got)
		}
	}
	for _, c := range [][2]string{
		{"GET", "/api/w/acme/integrations"}, {"POST", "/api/w/acme/bots"}, {"POST", "/api/w/acme/invites"},
		{"GET", "/api/w/acme/actions"}, {"GET", "/api/w/acme/security"}, {"GET", "/api/w/acme/security/export"},
		{"PUT", "/api/w/acme/retention"}, {"PUT", "/api/w/acme/permissions"}, {"DELETE", "/api/w/acme"},
		{"PATCH", "/api/w/acme"}, {"POST", "/api/w/acme/exports"}, {"GET", "/api/w/acme/export"},
		{"POST", "/api/w/acme/members/role"}, {"DELETE", "/api/w/acme/members/3"}, {"DELETE", "/api/w/acme/channels/7"},
		{"PATCH", "/api/w/acme/channels/7"}, {"POST", "/api/w/acme/channels/7/voice/join"},
		{"GET", "/api/w/acme/tokens"}, {"POST", "/api/w/acme/tokens"}, {"DELETE", "/api/w/acme/tokens/1"},
		{"POST", "/api/workspaces"}, {"GET", "/api/workspaces"}, {"PATCH", "/api/profile"}, {"POST", "/api/profile/password"},
		{"POST", "/api/profile/two-step/begin"}, {"GET", "/api/profile/export"}, {"POST", "/api/profile/delete"},
		{"GET", "/api/admin/overview"}, {"GET", "/api/admin/settings"}, {"PUT", "/api/admin/settings/SIGNUPS"},
		// what the phone stream of 0.8 added: how much a notification says is a
		// person's and an owner's to set, and what waits is for a signed-in browser
		{"GET", "/api/w/acme/notify-detail"}, {"PUT", "/api/w/acme/notify-detail"}, {"PUT", "/api/profile/notify-detail"},
		{"GET", "/api/waiting"}, {"GET", "/api/language"},
		{"POST", "/api/login"}, {"POST", "/api/signup"}, {"POST", "/api/logout"}, {"GET", "/api/something/new"},
		// a path that is not what it looks like is found as the mux finds it
		{"GET", "/api/w/acme/channels/7/messages/../../../security"}, {"GET", "/api/w/acme//security"},
	} {
		if may(both, c[0], c[1]) {
			t.Errorf("a token may %s %s", c[0], c[1])
		}
	}
}
