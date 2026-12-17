package api

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

// Against a database, as the transfers' tests are:
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run 'RoomLinks|Look' -v

func TestRoomLinksTakeOnlyAddressesThatSayWhereTheyGo(t *testing.T) {
	for _, c := range []struct {
		in, url, host string
	}{
		{"https://board.example/plan", "https://board.example/plan", "board.example"},
		{"  HTTPS://Board.Example/Plan?x=1#y  ", "https://board.example/Plan?x=1#y", "board.example"},
		{"http://intranet:8080/", "http://intranet:8080/", "intranet"},
		{"https://münchen.example:8443/", "https://xn--mnchen-3ya.example:8443/", "xn--mnchen-3ya.example"},
		// a Cyrillic а: the domain shows what it really is
		{"https://аpple.com/", "https://xn--pple-43d.com/", "xn--pple-43d.com"},
		{"https://[2001:db8::1]/", "https://[2001:db8::1]/", "2001:db8::1"},
	} {
		url, host, err := linkURL(c.in)
		if err != nil || url != c.url || host != c.host {
			t.Errorf("%q: %q, %q, %v; want %q, %q", c.in, url, host, err, c.url, c.host)
		}
	}
	for _, bad := range []string{
		"", "javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,hi", "vbscript:x", "file:///etc/passwd", "ftp://files.example/",
		"//board.example/plan", "board.example", "https://", "https://bank.example@evil.example/", "https://user:pw@evil.example/",
		"https://board.example/a b", "https://board.example/\u202ereversed", "https://board.example/\x00", "https:\\\\evil.example",
		"https://" + strings.Repeat("a", maxLinkURL),
	} {
		if url, host, err := linkURL(bad); err == nil {
			t.Errorf("%q was taken as %q, %q", bad, url, host)
		}
	}
}

func TestRoomLinksHostsAreInTheirXnForm(t *testing.T) {
	// RFC 3492's own samples, and the look-alike a bar must not pass off
	for in, want := range map[string]string{
		"münchen.de":     "xn--mnchen-3ya.de",
		"bücher.example": "xn--bcher-kva.example",
		"例え.jp":          "xn--r8jz45g.jp",
		"пример.рф":      "xn--e1afmkfd.xn--p1ai",
		"аpple.com":      "xn--pple-43d.com",
		"Example.COM.":   "example.com",
	} {
		if got, err := asciiHost(in); err != nil || got != want {
			t.Errorf("%q: %q, %v; want %q", in, got, err, want)
		}
	}
}

func TestRoomLinksNamesAreOneLineOfWords(t *testing.T) {
	for in, want := range map[string]string{
		"  The plan  ":             "The plan",
		"two\nlines\tand a tab":    "two lines and a tab",
		"hidden\u202e\u200bmarks":  "hiddenmarks",
		"a family 👨\u200d👩\u200d👧": "a family 👨\u200d👩\u200d👧",
	} {
		if got, err := linkTitle(in); err != nil || got != want {
			t.Errorf("%q: %q, %v; want %q", in, got, err, want)
		}
	}
	for _, bad := range []string{"", "   ", "\u200b", strings.Repeat("é", maxLinkTitle+1)} {
		if _, err := linkTitle(bad); err == nil {
			t.Errorf("%q was taken as a name", bad)
		}
	}
}

// what the room's bar is, as the api answers it to somebody
func linksAs(t *testing.T, slug string, room int64, me Me, body any) *httptest.ResponseRecorder {
	t.Helper()
	path := "/api/w/" + slug + "/channels/" + strconv.FormatInt(room, 10) + "/links"
	if body == nil {
		return callAt(t, listRoomLinks, "GET /api/w/{workspace}/channels/{channel}/links", path, me, nil)
	}
	return callAt(t, setRoomLinks, "PUT /api/w/{workspace}/channels/{channel}/links", path, me, body)
}

func TestRoomLinksAreForWhoeverMayPin(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()

	owner, member, guest, outsider := w.user("Olga", false), w.user("Marco", false), w.user("Gina", false), w.user("Otto", false)
	slug := "links-" + randomHex(4)
	ws := w.id(`insert into workspaces (slug, name) values ($1, 'Links') returning id`, slug)
	w.wss = append(w.wss, ws)
	w.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'member'), ($1, $4, 'guest')`, ws, owner, member, guest)
	general := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'general', 'general', 'public') returning id`, ws)
	other := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'other', 'other', 'public') returning id`, ws)
	vault := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'vault', 'vault', 'private') returning id`, ws)
	w.exec(`insert into channel_members (channel_id, user_id) values ($1, $2), ($3, $4)`, vault, owner, general, guest)
	said := w.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'the plan') returning id`, general, owner)
	elsewhere := w.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'not here') returning id`, other, owner)
	answer := w.id(`insert into messages (channel_id, user_id, body, thread_root) values ($1, $2, 'in a thread', $3) returning id`, general, owner, said)
	me := func(id int64) Me { return Me{UserID: id, Username: "u" + strconv.FormatInt(id, 10), DisplayName: "U"} }

	bar := RoomLinksChange{Links: []RoomLinkInput{
		{Title: "Board", URL: "https://board.example/plan"},
		{Title: "The plan", MessageID: said},
	}}
	res := linksAs(t, slug, general, me(member), bar)
	if res.Code != http.StatusOK {
		t.Fatalf("a member may pin, so may keep links: %d %s", res.Code, res.Body)
	}
	got := decode[RoomLinkList](t, res)
	if len(got.Links) != 2 || got.Links[0].Host != "board.example" || got.Links[1].MessageID != said || got.Links[1].URL != "" {
		t.Fatalf("the bar: %+v", got.Links)
	}
	// and every reader of the room sees it, in its order, with the channel too
	if got := decode[RoomLinkList](t, linksAs(t, slug, general, me(guest), nil)); len(got.Links) != 2 || got.Links[0].Title != "Board" {
		t.Errorf("a guest in the room reads the bar as %+v", got.Links)
	}
	// put in another order, renamed, one taken away: written whole
	bar = RoomLinksChange{Links: []RoomLinkInput{{Title: "Our plan", MessageID: said}, {Title: "Board", URL: "https://board.example/plan"}}}
	if res := linksAs(t, slug, general, me(owner), bar); res.Code != http.StatusOK {
		t.Fatalf("reordering: %d %s", res.Code, res.Body)
	}
	if got := decode[RoomLinkList](t, linksAs(t, slug, general, me(member), nil)); len(got.Links) != 2 || got.Links[0].Title != "Our plan" || got.Links[1].Title != "Board" {
		t.Errorf("after reordering: %+v", got.Links)
	}

	// who may not: a guest, somebody of no workspace, a private room's outsider
	for _, c := range []struct {
		who  int64
		room int64
		code int
	}{
		{guest, general, http.StatusForbidden},
		{outsider, general, http.StatusNotFound},
		{member, vault, http.StatusNotFound},
	} {
		if res := linksAs(t, slug, c.room, me(c.who), RoomLinksChange{Links: []RoomLinkInput{}}); res.Code != c.code {
			t.Errorf("user %d on room %d: %d, want %d", c.who, c.room, res.Code, c.code)
		}
	}
	// pinning kept for admins: links too
	w.exec(`insert into workspace_permissions (workspace_id, permission, level) values ($1, 'pin', 'admins')`, ws)
	if res := linksAs(t, slug, general, me(member), RoomLinksChange{Links: []RoomLinkInput{}}); res.Code != http.StatusForbidden {
		t.Errorf("a member where pinning is for admins: %d", res.Code)
	}
	w.exec(`delete from workspace_permissions where workspace_id = $1`, ws)
	// a public room left, and an archived one
	w.exec(`insert into channel_left (channel_id, user_id) values ($1, $2)`, general, member)
	if res := linksAs(t, slug, general, me(member), RoomLinksChange{Links: []RoomLinkInput{}}); res.Code != http.StatusForbidden {
		t.Errorf("from outside a room left: %d", res.Code)
	}
	w.exec(`delete from channel_left where channel_id = $1 and user_id = $2`, general, member)
	w.exec(`update channels set archived_at = now() where id = $1`, other)
	if res := linksAs(t, slug, other, me(owner), RoomLinksChange{Links: []RoomLinkInput{}}); res.Code != http.StatusForbidden {
		t.Errorf("in an archived room: %d", res.Code)
	}

	// what is refused, and leaves the bar as it was
	many := make([]RoomLinkInput, maxRoomLinks+1)
	for i := range many {
		many[i] = RoomLinkInput{Title: "n" + strconv.Itoa(i), URL: "https://e.example/" + strconv.Itoa(i)}
	}
	for name, links := range map[string][]RoomLinkInput{
		"javascript":            {{Title: "x", URL: "javascript:alert(1)"}},
		"no name":               {{Title: " ", URL: "https://e.example"}},
		"both":                  {{Title: "x", URL: "https://e.example", MessageID: said}},
		"neither":               {{Title: "x"}},
		"another room's":        {{Title: "x", MessageID: elsewhere}},
		"an answer in a thread": {{Title: "x", MessageID: answer}},
		"twice":                 {{Title: "a", URL: "https://e.example"}, {Title: "b", URL: "https://e.example"}},
		"too many":              many,
	} {
		res := linksAs(t, slug, general, me(owner), RoomLinksChange{Links: links})
		if res.Code != http.StatusBadRequest || !strings.Contains(res.Body.String(), `"field":"links"`) {
			t.Errorf("%s: %d %s", name, res.Code, res.Body)
		}
	}
	if got := decode[RoomLinkList](t, linksAs(t, slug, general, me(member), nil)); len(got.Links) != 2 {
		t.Errorf("a refused bar changed the one kept: %+v", got.Links)
	}

	// a message deleted takes its link off the bar
	w.exec(`update messages set deleted_at = now() where id = $1`, said)
	if got := decode[RoomLinkList](t, linksAs(t, slug, general, me(member), nil)); len(got.Links) != 1 || got.Links[0].Title != "Board" {
		t.Errorf("after the message was deleted: %+v", got.Links)
	}
	var kept int
	db.DB.QueryRowContext(ctx, `select count(*) from room_links where channel_id = $1`, general).Scan(&kept)
	if kept != 2 {
		t.Errorf("%d rows kept: a deleted message's link stays until the room's bar is written again", kept)
	}
}

func TestRoomLinksGoAndComeBackWithTheWorkspace(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	useStore(t)
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()

	owner := w.user("Olga", true)
	ws := w.id(`insert into workspaces (slug, name) values ($1, 'Origin') returning id`, "orig-"+randomHex(4))
	w.wss = append(w.wss, ws)
	w.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner')`, ws, owner)
	general := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'general', 'general', 'public') returning id`, ws)
	said := w.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'the plan') returning id`, general, owner)
	gone := w.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'gone') returning id`, general, owner)
	if err := saveRoomLinks(ctx, general, owner, []RoomLinkInput{
		{Title: "Board", URL: "https://board.example/plan"},
		{Title: "The plan", MessageID: said},
		{Title: "Gone", MessageID: gone},
	}); err != nil {
		t.Fatal(err)
	}
	w.exec(`update messages set deleted_at = now() where id = $1`, gone)

	path := filepath.Join(t.TempDir(), "export.zip")
	f, _ := os.Create(path)
	if err := writeWorkspaceArchive(ctx, f, ws, nil); err != nil {
		t.Fatal(err)
	}
	f.Close()
	_, copy, err := importInto(t, w, "import", path, owner)
	if err != nil {
		t.Fatal(err)
	}
	room := w.id(`select id from channels where workspace_id = $1 and slug = 'general'`, copy)
	links, err := roomLinks(ctx, db.DB, room)
	if err != nil {
		t.Fatal(err)
	}
	if len(links) != 2 || links[0].Title != "Board" || links[0].URL != "https://board.example/plan" || links[1].Title != "The plan" {
		t.Fatalf("the bar came back as %+v", links)
	}
	var body string
	db.DB.QueryRowContext(ctx, `select body from messages where id = $1 and channel_id = $2`, links[1].MessageID, room).Scan(&body)
	if body != "the plan" {
		t.Errorf("the message link points at %q", body)
	}
}

func TestLookIsTheAccountsOnEveryPage(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()
	who := w.user("Ada", false)
	me := Me{UserID: who, Username: "ada", DisplayName: "Ada"}

	set := func(body any) *httptest.ResponseRecorder {
		return callAt(t, setLook, "PUT /api/profile/look", "/api/profile/look", me, body)
	}
	// nobody chose yet: the hour's, dark at night
	if l, err := LookOf(ctx, who); err != nil || *l != (Look{Theme: "hour", Density: "comfortable", Contrast: "system"}) {
		t.Errorf("a new account looks %+v, %v", l, err)
	}
	for _, bad := range []Look{
		{Theme: "neon", Density: "compact", Contrast: "more"},
		{Theme: "dark", Density: "tiny", Contrast: "more"},
		{Theme: "dark", Density: "compact", Contrast: "less"},
	} {
		if res := set(bad); res.Code != http.StatusBadRequest {
			t.Errorf("%+v: %d", bad, res.Code)
		}
	}
	res := set(Look{Theme: "dark", Density: "compact", Contrast: "more"})
	if res.Code != http.StatusOK || !strings.Contains(res.Header().Get("Set-Cookie"), "borgo_theme=dark") {
		t.Fatalf("a look chosen: %d %s %q", res.Code, res.Body, res.Header().Get("Set-Cookie"))
	}
	if l, err := LookOf(ctx, who); err != nil || *l != (Look{Theme: "dark", Density: "compact", Contrast: "more"}) {
		t.Errorf("kept as %+v, %v", l, err)
	}

	// a page: the front is handed the account's theme in borgo's cookie,
	// whatever this browser held, and the browser is told to keep it
	page := func(target, cookie string) (*http.Request, *httptest.ResponseRecorder) {
		r := httptest.NewRequest("GET", target, nil)
		if cookie != "" {
			r.Header.Set("Cookie", cookie)
		}
		r = borgo.WithSession(r, me)
		rec := httptest.NewRecorder()
		return inChosenTheme(rec, r), rec
	}
	r, rec := page("/w/acme", "piazza_lang=it; borgo_theme=light; other=1")
	if c, err := r.Cookie(themeCookie); err != nil || c.Value != "dark" {
		t.Errorf("the page is painted in %v, %v", c, err)
	}
	if c, err := r.Cookie("piazza_lang"); err != nil || c.Value != "it" {
		t.Errorf("another cookie was lost: %v %v", c, err)
	}
	if !strings.Contains(rec.Header().Get("Set-Cookie"), "borgo_theme=dark") {
		t.Errorf("the browser was not told: %q", rec.Header().Get("Set-Cookie"))
	}
	// already right, a file, or nobody signed in: left as it came
	if _, rec := page("/w/acme", "borgo_theme=dark"); rec.Header().Get("Set-Cookie") != "" {
		t.Errorf("a page already in the account's theme set %q", rec.Header().Get("Set-Cookie"))
	}
	if r, rec := page("/assets/style.css", "borgo_theme=light"); rec.Header().Get("Set-Cookie") != "" || r.Header.Get("Cookie") != "borgo_theme=light" {
		t.Error("a file was given a theme")
	}

	// the system's is a cookie now: no cookie is the hour's
	set(Look{Theme: "system", Density: "comfortable", Contrast: "system"})
	if r, rec := page("/w/acme", "other=1"); !strings.Contains(rec.Header().Get("Set-Cookie"), "borgo_theme=system") || r.Header.Get("Cookie") != "other=1; borgo_theme=system" {
		t.Errorf("the system's, from no cookie: %q %q", rec.Header().Get("Set-Cookie"), r.Header.Get("Cookie"))
	}

	// the hour's is no cookie at all: chosen, the browser's is taken away,
	// and a page is painted in borgo's default, which phase.js follows
	res = set(Look{Theme: "hour", Density: "comfortable", Contrast: "system"})
	if got := res.Header().Get("Set-Cookie"); res.Code != http.StatusOK || !strings.Contains(got, "borgo_theme=;") || !strings.Contains(got, "Max-Age=0") {
		t.Fatalf("the hour chosen: %d %s %q", res.Code, res.Body, got)
	}
	r, rec = page("/w/acme", "piazza_lang=it; borgo_theme=dark")
	if _, err := r.Cookie(themeCookie); err == nil || r.Header.Get("Cookie") != "piazza_lang=it" {
		t.Errorf("a page of the hour was painted with %q", r.Header.Get("Cookie"))
	}
	if got := rec.Header().Get("Set-Cookie"); !strings.Contains(got, "borgo_theme=;") || !strings.Contains(got, "Max-Age=0") {
		t.Errorf("the browser kept its theme: %q", got)
	}
	if r, rec := page("/w/acme", "borgo_theme=light"); rec.Header().Get("Set-Cookie") == "" || r.Header.Get("Cookie") != "" {
		t.Errorf("the only cookie, taken away: %q %q", rec.Header().Get("Set-Cookie"), r.Header.Get("Cookie"))
	}
	for _, cookie := range []string{"", "other=1", "borgo_theme=neon"} {
		if r, rec := page("/w/acme", cookie); rec.Header().Get("Set-Cookie") != "" || r.Header.Get("Cookie") != cookie {
			t.Errorf("%q: a page already of the hour was told %q", cookie, rec.Header().Get("Set-Cookie"))
		}
	}

	anon := httptest.NewRequest("GET", "/", nil)
	anon.Header.Set("Cookie", "borgo_theme=light")
	if got := inChosenTheme(httptest.NewRecorder(), anon); got.Header.Get("Cookie") != "borgo_theme=light" {
		t.Error("a visitor nobody signed in was painted in somebody's theme")
	}
}

func TestLookCookieKeepsTheOthers(t *testing.T) {
	got := withCookie([]string{"a=1; borgo_theme=light", "b=2;borgo_theme=x"}, "borgo_theme", "dark")
	if got != "a=1; b=2; borgo_theme=dark" {
		t.Errorf("%q", got)
	}
	if got := withCookie([]string{"a=1; borgo_theme=light"}, "borgo_theme", ""); got != "a=1" {
		t.Errorf("taken away: %q", got)
	}
}
