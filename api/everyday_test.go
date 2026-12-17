package api

import (
	"context"
	"sort"
	"strings"
	"testing"
	"time"

	"piazza/db"
	"piazza/query"
)

// Against a database, as the transfers' tests are:
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run Everyday -v

// what a search by these words finds, as the page asks it
func everydayFound(t *testing.T, ctx context.Context, ws, user int64, role, q string) []string {
	t.Helper()
	a := searchAsk{query.Ask{Workspace: ws, User: user, Role: role, Query: query.Parse(q), At: time.Now(), Limit: searchPage + 1}}
	if err := a.folds(ctx); err != nil {
		t.Fatal(err)
	}
	if a.Grams == "{}" {
		return nil
	}
	statement, args := a.statement()
	rows, err := db.DB.QueryContext(ctx, statement, args...)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var hit SearchHit
		var score float64
		if err := scanMessage(rows, &hit.Message, &hit.ChannelName, &hit.ChannelKind, &score); err != nil {
			t.Fatal(err)
		}
		out = append(out, hit.Message.Body)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	sort.Strings(out)
	return out
}

// A word typed without its accents finds it written with them, and the
// other way round; a mark on a letter of another script is the letter's own.
func TestEverydaySearchFindsWordsWithoutTheirAccents(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()
	owner := w.user("Olga", false)
	ws := w.id(`insert into workspaces (slug, name) values ($1, 'Accents') returning id`, "accents-"+randomHex(4))
	w.wss = append(w.wss, ws)
	w.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner')`, ws, owner)
	general := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'general', 'general', 'public') returning id`, ws)
	for _, body := range []string{"Perché no?", "la acción de mañana", "NÃO É ASSIM", "Herr Müller kommt", "perche senza accento", "йод и мёд", "иод", "ガイドを読む", "カイト"} {
		w.exec(`insert into messages (channel_id, user_id, body) values ($1, $2, $3)`, general, owner, body)
	}
	cases := map[string][]string{
		"perche":          {"Perché no?", "perche senza accento"},
		"perché":          {"Perché no?", "perche senza accento"},
		"accion":          {"la acción de mañana"},
		"manana":          {"la acción de mañana"},
		"nao":             {"NÃO É ASSIM"},
		"muller":          {"Herr Müller kommt"},
		`"nao e"`:         {"NÃO É ASSIM"},
		"йод":             {"йод и мёд"},
		"иод":             {"иод"},
		"ガイド":             {"ガイドを読む"},
		"カイ":              {"カイト"},
		"mañana sort:new": {"la acción de mañana"},
	}
	for q, want := range cases {
		got := everydayFound(t, ctx, ws, owner, "owner", q)
		sort.Strings(want)
		if strings.Join(got, "|") != strings.Join(want, "|") {
			t.Errorf("%q found %q, not %q", q, got, want)
		}
	}
	// the index is the one built over the bare text: the plan names it
	var plan string
	a := searchAsk{query.Ask{Workspace: ws, User: owner, Role: "owner", Query: query.Parse("perche"), At: time.Now(), Limit: searchPage + 1}}
	if err := a.folds(ctx); err != nil {
		t.Fatal(err)
	}
	statement, args := a.statement()
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	tx.ExecContext(ctx, `set local enable_seqscan = off`)
	rows, err := tx.QueryContext(ctx, `explain `+statement, args...)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var line string
		rows.Scan(&line)
		plan += line + "\n"
	}
	rows.Close()
	if !strings.Contains(plan, "messages_body_plain") {
		t.Errorf("the search does not read the index of the bare text:\n%s", plan)
	}
	var old int
	db.DB.QueryRowContext(ctx, `select count(*) from pg_indexes where indexname in ('messages_body_grams', 'attachment_words_grams')`).Scan(&old)
	if old != 0 {
		t.Errorf("the indexes of the fold with its accents are still there: %d", old)
	}
}

// Every room of the workspace is read, and only what this person may
// read: a guest is given no row in a room they were not let into, a
// private room somebody is not in stays out of reach, and another
// workspace is not touched.
func TestEverydayEveryRoomReadAtOnce(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()
	owner, member, guest := w.user("Olga", false), w.user("Marco", false), w.user("Gina", false)
	ws := w.id(`insert into workspaces (slug, name) values ($1, 'Holiday') returning id`, "holiday-"+randomHex(4))
	other := w.id(`insert into workspaces (slug, name) values ($1, 'Elsewhere') returning id`, "elsewhere-"+randomHex(4))
	w.wss = append(w.wss, ws, other)
	w.exec(`insert into memberships (workspace_id, user_id, role, created_at) values ($1, $2, 'owner', now() - interval '1 day'), ($1, $3, 'member', now() - interval '1 day'), ($1, $4, 'guest', now() - interval '1 day'), ($5, $3, 'member', now() - interval '1 day')`, ws, owner, member, guest, other)
	general := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'general', 'general', 'public') returning id`, ws)
	news := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'news', 'news', 'public') returning id`, ws)
	left := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'left', 'left', 'public') returning id`, ws)
	vault := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'vault', 'vault', 'private') returning id`, ws)
	quiet := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'quiet', 'quiet', 'public') returning id`, ws)
	away := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'away', 'away', 'public') returning id`, other)
	w.exec(`insert into channel_members (channel_id, user_id, last_read_at) values ($1, $2, now() - interval '1 day'), ($3, $2, now() - interval '1 day'), ($1, $4, now() - interval '1 day')`, general, member, vault, guest)
	w.exec(`insert into channel_left (channel_id, user_id) values ($1, $2)`, left, member)
	for _, c := range []int64{general, news, left, vault, away} {
		w.exec(`insert into messages (channel_id, user_id, body) values ($1, $2, 'news @'||(select username from users where id = $3))`, c, owner, member)
	}
	// a thread followed, with an answer not read
	root := w.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'a question') returning id`, general, owner)
	answer := w.id(`insert into messages (channel_id, user_id, body, thread_root) values ($1, $2, 'an answer', $3) returning id`, general, owner, root)
	w.exec(`insert into thread_follows (root_id, user_id, read_upto) values ($1, $2, 0)`, root, member)

	unread := func(m Membership) map[string]int {
		rooms, err := channelsFor(ctx, m)
		if err != nil {
			t.Fatal(err)
		}
		out := map[string]int{}
		for _, c := range rooms {
			out[c.Slug] = c.Unread
		}
		return out
	}
	m := Membership{WorkspaceID: ws, UserID: member, Role: RoleMember}
	if before := unread(m); before["general"] == 0 || before["news"] == 0 || before["vault"] == 0 {
		t.Fatalf("nothing was unread to begin with: %v", before)
	}
	n, err := readEverything(ctx, m)
	if err != nil {
		t.Fatal(err)
	}
	// general, news, vault, and left: the room left still names them
	if n != 4 {
		t.Errorf("%d rooms read, not 4", n)
	}
	for slug, count := range unread(m) {
		if count != 0 {
			t.Errorf("%s still has %d unread", slug, count)
		}
	}
	var upto int64
	db.DB.QueryRowContext(ctx, `select read_upto from thread_follows where root_id = $1 and user_id = $2`, root, member).Scan(&upto)
	if upto != answer {
		t.Errorf("the thread is read up to %d, not %d", upto, answer)
	}
	// a room with nothing new is given no row; the other workspace is as it was
	var rows int
	db.DB.QueryRowContext(ctx, `select count(*) from channel_members where user_id = $1 and channel_id = any($2)`, member, []int64{quiet, away}).Scan(&rows)
	if rows != 0 {
		t.Errorf("rows were written where nothing was unread, or in another workspace: %d", rows)
	}
	if other := unread(Membership{WorkspaceID: other, UserID: member, Role: RoleMember}); other["away"] == 0 {
		t.Error("another workspace was read too")
	}

	// a guest reads what they were let into, and is let into nothing more
	g := Membership{WorkspaceID: ws, UserID: guest, Role: RoleGuest}
	if _, err := readEverything(ctx, g); err != nil {
		t.Fatal(err)
	}
	var guestRows []int64
	r, err := db.DB.QueryContext(ctx, `select channel_id from channel_members where user_id = $1`, guest)
	if err != nil {
		t.Fatal(err)
	}
	for r.Next() {
		var id int64
		r.Scan(&id)
		guestRows = append(guestRows, id)
	}
	r.Close()
	if len(guestRows) != 1 || guestRows[0] != general {
		t.Errorf("the guest has rows in %v: only in general, where they were let in", guestRows)
	}
	if after := unread(g); after["general"] != 0 {
		t.Errorf("the guest's room is still unread: %v", after)
	}
	// the owner, who is in no private room, is given no row in it
	if _, err := readEverything(ctx, Membership{WorkspaceID: ws, UserID: owner, Role: RoleOwner}); err != nil {
		t.Fatal(err)
	}
	var inVault bool
	db.DB.QueryRowContext(ctx, `select exists (select 1 from channel_members where channel_id = $1 and user_id = $2)`, vault, owner).Scan(&inVault)
	if inVault {
		t.Error("reading everything let the owner into a private room")
	}
}

// A reaction may be one of the workspace's own pictures, by its :name:, and
// only one this workspace has now.
func TestEverydayAReactionMayBeTheWorkspacesOwnEmoji(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()
	owner := w.user("Olga", false)
	ws := w.id(`insert into workspaces (slug, name) values ($1, 'Pictures') returning id`, "pictures-"+randomHex(4))
	other := w.id(`insert into workspaces (slug, name) values ($1, 'Others') returning id`, "others-"+randomHex(4))
	w.wss = append(w.wss, ws, other)
	w.exec(`insert into custom_emoji (workspace_id, name, key, type, created_by) values ($1, 'party-parrot', $2, 'image/png', $3), ($4, 'theirs', $5, 'image/png', $3)`,
		ws, "k"+randomHex(8), owner, other, "k"+randomHex(8))
	for s, want := range map[string]bool{
		":party-parrot:":                  true,
		":theirs:":                        false,
		":nosuch:":                        false,
		"party-parrot":                    false,
		"::":                              false,
		":a:":                             false,
		":Party-Parrot:":                  false,
		":party parrot:":                  false,
		":x'); drop table reactions; --:": false,
	} {
		got, err := ownEmoji(ctx, ws, s)
		if err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Errorf("%q: %v, not %v", s, got, want)
		}
	}
}
