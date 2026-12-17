package api

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/storage"
)

// A route added without a line in api/demoroutes.go fails here, as for
// tokens: whether a visitor of the demo may call it is decided by somebody.
func TestEveryRouteIsDecidedForTheDemo(t *testing.T) {
	declared := declaredRoutes(t)
	known := map[string]bool{}
	for _, route := range declared {
		known[route] = true
		if _, ok := demoRoutes[route]; !ok {
			t.Errorf("%s is not in api/demoroutes.go: say whether a visitor of the demo may call it", route)
		}
	}
	for route := range demoRoutes {
		if !known[route] {
			t.Errorf("api/demoroutes.go has %s, which is no route of the api", route)
		}
	}
}

// What a visitor is let do is talking in the demo; what reaches outside it,
// or changes it for the next visitor, is closed - each of the abuse rules of
// docs/demo.md, by the route it would take.
func TestWhatAVisitorMayCall(t *testing.T) {
	may := func(method, path string) bool { return demoMay(httptest.NewRequest(method, path, nil)) }
	for _, c := range []struct {
		method, path string
		open         bool
	}{
		// talking
		{"GET", "/api/w/demo", true},
		{"GET", "/api/w/demo/channels/7/messages", true},
		{"POST", "/api/w/demo/channels/7/messages", true},
		{"PATCH", "/api/w/demo/channels/7/messages/9", true},
		{"POST", "/api/w/demo/channels/7/messages/9/reactions", true},
		{"POST", "/api/w/demo/channels/7/messages/9/vote", true},
		{"POST", "/api/w/demo/channels/7/polls", true},
		{"POST", "/api/w/demo/channels/7/attachments", true},
		{"POST", "/api/w/demo/dms", true},
		{"GET", "/api/w/demo/search", true},
		{"POST", "/api/logout", true},
		// no invite, written or taken, and no other workspace
		{"POST", "/api/w/demo/invites", false},
		{"POST", "/api/w/demo/invites/bulk", false},
		{"POST", "/api/invites/abc/accept", false},
		{"POST", "/api/workspaces", false},
		{"POST", "/api/imports", false},
		// no token, bot, webhook or integration
		{"POST", "/api/w/demo/tokens", false},
		{"POST", "/api/w/demo/bots", false},
		{"POST", "/api/w/demo/webhooks", false},
		{"POST", "/api/w/demo/outgoing", false},
		{"GET", "/api/w/demo/integrations", false},
		// no letter, no push, no gif search, no call
		{"POST", "/api/profile/email", false},
		{"POST", "/api/password/forgot", false},
		{"POST", "/api/push/subscriptions", false},
		{"GET", "/api/gifs", false},
		{"POST", "/api/w/demo/channels/7/voice/join", false},
		// no export, no identity provider, no SCIM
		{"GET", "/api/w/demo/export", false},
		{"POST", "/api/w/demo/exports", false},
		{"GET", "/api/profile/export", false},
		{"GET", "/api/scim/v2/Users", false},
		{"POST", "/api/w/demo/directory/tokens", false},
		// nothing that changes the demo for the next visitor
		{"POST", "/api/w/demo/channels", false},
		{"PATCH", "/api/w/demo/channels/7", false},
		{"PUT", "/api/w/demo/channels/7/links", false},
		{"POST", "/api/w/demo/channels/7/messages/9/pin", false},
		{"POST", "/api/w/demo/emoji", false},
		{"PATCH", "/api/w/demo", false},
		{"POST", "/api/profile/avatar", false},
		{"PATCH", "/api/profile", false},
		// no account of their own to change, and no other door
		{"POST", "/api/profile/password", false},
		{"POST", "/api/profile/two-step/begin", false},
		{"POST", "/api/profile/passkeys/begin", false},
		{"POST", "/api/signup", false},
		{"POST", "/api/login", false},
		{"GET", "/api/admin/overview", false},
	} {
		if got := may(c.method, c.path); got != c.open {
			t.Errorf("%s %s: open %v, want %v", c.method, c.path, got, c.open)
		}
	}
}

// The gate answers for a visitor alone, and keeps them in the demo's own
// workspace even on a route the list opens.
func TestTheDemoGate(t *testing.T) {
	on := demoConf.on
	demoConf.on = true
	defer func() { demoConf.on = on }()
	ask := func(me Me, method, path string) int {
		r := httptest.NewRequest(method, path, nil)
		if me.UserID != 0 {
			r = borgo.WithSession(r, me)
		}
		w := httptest.NewRecorder()
		if demoGate(w, r) {
			return 0
		}
		return w.Code
	}
	visitor := Me{UserID: 9, Username: "visitor-1", Demo: true}
	person := Me{UserID: 8, Username: "someone"}
	if code := ask(visitor, "GET", "/api/w/demo/channels/1/messages"); code != 0 {
		t.Errorf("a visitor reading the demo: %d", code)
	}
	if code := ask(visitor, "GET", "/api/w/acme/channels/1/messages"); code != http.StatusNotFound {
		t.Errorf("a visitor reading another workspace: %d", code)
	}
	if code := ask(visitor, "GET", "/api/w/demo/../acme/channels/1/messages"); code != http.StatusNotFound {
		t.Errorf("a visitor walking out of the demo by its path: %d", code)
	}
	if code := ask(visitor, "POST", "/api/w/demo/invites"); code != http.StatusForbidden {
		t.Errorf("a visitor inviting: %d", code)
	}
	if code := ask(person, "POST", "/api/w/acme/invites"); code != 0 {
		t.Errorf("somebody who is no visitor is not the gate's: %d", code)
	}
	demoConf.on = false
	if code := ask(visitor, "GET", "/api/w/demo"); code != http.StatusUnauthorized {
		t.Errorf("a visitor once the demo is off: %d", code)
	}
}

func TestDemoSettingsAreReadStrictly(t *testing.T) {
	if !strings.HasSuffix("someone@demo.invalid", ".invalid") || !undeliverable("Bot@Bots.INVALID ") || undeliverable("a@example.com") {
		t.Error("the addresses no letter reaches")
	}
}

// The demo is made, a visitor walks in under the cap and not past it, and
// the night takes all of it away and makes it again; off, nothing is left.
// None of it counts on the real instance.
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run Demo -v
func TestDemoIsMadeVisitedAndMadeAgain(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	saved := demoConf
	demoConf = demoConfig{on: true, visitors: 1000, uploadBytes: 512 << 10}
	defer func() {
		removeDemo(ctx)
		demoConf = saved
	}()
	// whatever an earlier run left, and the numbers of the instance before
	if err := removeDemo(ctx); err != nil {
		t.Fatal(err)
	}
	statsNow := func() Stats {
		w := httptest.NewRecorder()
		stats(w, httptest.NewRequest("GET", "/api/stats", nil))
		var s Stats
		json.Unmarshal(w.Body.Bytes(), &s)
		return s
	}
	before := statsNow()
	// the counts of an earlier run of this test, within its hour, are forgotten
	db_(t, `delete from borgo_limits where key like 'demo%' returning 1`).Scan(new(int))

	if err := resetDemo(ctx); err != nil {
		t.Fatal(err)
	}
	var ws int64
	if err := db_(t, `select id from workspaces where demo and slug = 'demo'`).Scan(&ws); err != nil {
		t.Fatalf("no demo workspace: %v", err)
	}
	count := func(q string, args ...any) int {
		t.Helper()
		var n int
		if err := db_(t, q, args...).Scan(&n); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
		return n
	}
	for what, c := range map[string]struct{ got, want int }{
		"rooms":          {count(`select count(*) from channels where workspace_id = $1`, ws), len(demoRooms)},
		"messages":       {count(`select count(*) from messages m join channels c on c.id = m.channel_id where c.workspace_id = $1`, ws), len(demoLines)},
		"people":         {count(`select count(*) from memberships where workspace_id = $1`, ws), len(demoCast) + len(demoBots)},
		"faces":          {count(`select count(*) from users where demo = 'cast' and avatar is not null`), len(demoCast)},
		"bots":           {count(`select count(*) from users where demo = 'cast' and bot_of = $1`, ws), len(demoBots)},
		"emoji":          {count(`select count(*) from custom_emoji where workspace_id = $1`, ws), 2},
		"files":          {count(`select count(*) from attachments a join channels c on c.id = a.channel_id where c.workspace_id = $1`, ws), 6},
		"pictures":       {count(`select count(*) from attachments a join channels c on c.id = a.channel_id where c.workspace_id = $1 and a.width > 0`, ws), 4},
		"a question":     {count(`select count(*) from polls p join messages m on m.id = p.message_id join channels c on c.id = m.channel_id where c.workspace_id = $1`, ws), 1},
		"a pin":          {count(`select count(*) from messages m join channels c on c.id = m.channel_id where c.workspace_id = $1 and m.pinned_at is not null`, ws), 1},
		"links":          {count(`select count(*) from room_links l join channels c on c.id = l.channel_id where c.workspace_id = $1`, ws), len(demoLinks)},
		"threads":        {count(`select count(distinct m.thread_root) from messages m join channels c on c.id = m.channel_id where c.workspace_id = $1`, ws), 4},
		"an edit":        {count(`select count(*) from message_edits e join messages m on m.id = e.message_id join channels c on c.id = m.channel_id where c.workspace_id = $1`, ws), 1},
		"outsiders":      {count(`select count(*) from memberships m join users u on u.id = m.user_id where m.workspace_id = $1 and u.demo = ''`, ws), 0},
		"real addresses": {count(`select count(*) from users where demo <> '' and email not like '%@demo.invalid'`), 0},
	} {
		if c.got != c.want {
			t.Errorf("%s: %d, want %d", what, c.got, c.want)
		}
	}
	// the files are kept where the server keeps them, and read back
	var file string
	db_(t, `select a.id from attachments a join channels c on c.id = a.channel_id where c.workspace_id = $1 and a.filename = 'launch-checklist.md'`, ws).Scan(&file)
	kept := func(key string) (string, error) {
		obj, err := store.Open(ctx, key)
		if err != nil {
			return "", err
		}
		defer obj.Close()
		raw, err := io.ReadAll(obj)
		return string(raw), err
	}
	if _, err := kept(file); err != nil {
		t.Errorf("the checklist as kept: %v", err)
	}

	// a visitor walks in, and is a member of the demo and of nothing else
	enter := func(address string, me *Me) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "/api/demo", strings.NewReader(`{"language":"it"}`))
		r.Header.Set("Content-Type", "application/json")
		r.RemoteAddr = address + ":5000"
		if me != nil {
			r = borgo.WithSession(r, *me)
		}
		w := httptest.NewRecorder()
		enterDemo(w, r)
		return w
	}
	address := "198.51.100." + itoa(int64(randomByteForTest()))
	res := enter(address, nil)
	if res.Code != http.StatusCreated {
		t.Fatalf("a visitor: %d %s", res.Code, res.Body)
	}
	in := decode[DemoEntered](t, res)
	if in.Workspace != "demo" || in.UserID == 0 || !strings.Contains(res.Header().Get("Set-Cookie"), "=") {
		t.Fatalf("what a visitor is told: %+v", in)
	}
	if n := count(`select count(*) from memberships where user_id = $1`, in.UserID); n != 1 {
		t.Errorf("a visitor in %d workspaces", n)
	}
	if n := count(`select count(*) from users where id = $1 and demo = 'visitor' and email like '%@demo.invalid' and hash = '!' and not notify_email`, in.UserID); n != 1 {
		t.Error("a visitor is an account with no address and no password")
	}
	if n := count(`select count(*) from messages m join channels c on c.id = m.channel_id where c.kind = 'dm' and c.workspace_id = $1 and c.slug like '%-' || $2`, ws, itoa(in.UserID)); n != 1 {
		t.Error("the host's welcome")
	}
	// somebody signed in with a real account is not signed out by it
	real := Me{UserID: 1, Username: "real"}
	if res := enter(address, &real); res.Code != http.StatusConflict {
		t.Errorf("a real account asking for the demo: %d", res.Code)
	}
	// the cap: nobody past it
	demoConf.visitors = 1
	if res := enter("203.0.113."+itoa(int64(randomByteForTest())), nil); res.Code != http.StatusServiceUnavailable {
		t.Errorf("past the cap: %d %s", res.Code, res.Body)
	}
	demoConf.visitors = 1000

	// the address is counted: five visits an hour, and the sixth waits
	if instance.rateLimits {
		for i := 0; i < 4; i++ {
			if res := enter(address, nil); res.Code != http.StatusCreated {
				t.Fatalf("visit %d from one address: %d %s", i+2, res.Code, res.Body)
			}
		}
		if res := enter(address, nil); res.Code != http.StatusTooManyRequests {
			t.Errorf("a sixth visit within the hour from one address: %d", res.Code)
		}
	}
	// the demo is known as the demo, where a link would be fetched
	if !inDemo(ctx, ws) || inDemo(ctx, ws+1000000) {
		t.Error("which workspace is the demo's")
	}
	// what a visitor does is not written in the security log
	r := borgo.WithSession(httptest.NewRequest("POST", "/api/w/demo/channels/1/messages", nil), Me{UserID: in.UserID, Username: "visitor", Demo: true})
	audit(r, Event{Kind: "demo.test", Workspace: ws})
	if n := count(`select count(*) from security_events where kind = 'demo.test'`); n != 0 {
		t.Error("a visitor's doing in the security log")
	}

	// counted nowhere on the instance
	if after := statsNow(); after != before {
		t.Errorf("the about page counts the demo: %+v, then %+v", before, after)
	}

	// the night: all of it again, and the visitor gone
	if err := resetDemo(ctx); err != nil {
		t.Fatal(err)
	}
	var again int64
	db_(t, `select id from workspaces where demo`).Scan(&again)
	if again == ws || again == 0 {
		t.Errorf("the demo made again: %d, was %d", again, ws)
	}
	if n := count(`select count(*) from users where id = $1`, in.UserID); n != 0 {
		t.Error("the visitor outlived the night")
	}
	if n := count(`select count(*) from workspaces where id = $1`, ws); n != 0 {
		t.Error("last night's workspace is still there")
	}
	// the files go after the rows, behind the night's transaction
	gone := false
	for try := 0; try < 50 && !gone; try++ {
		_, err := store.Stat(ctx, file)
		gone = errors.Is(err, storage.ErrNotFound)
		time.Sleep(100 * time.Millisecond)
	}
	if !gone {
		t.Error("last night's files are still kept")
	}
	// and off: nothing left
	if err := removeDemo(ctx); err != nil {
		t.Fatal(err)
	}
	if n := count(`select (select count(*) from workspaces where demo) + (select count(*) from users where demo <> '')`); n != 0 {
		t.Errorf("%d rows of the demo after it was turned off", n)
	}
}

func randomByteForTest() byte {
	b := []byte(randomHex(1))
	return b[0]%200 + 1
}
