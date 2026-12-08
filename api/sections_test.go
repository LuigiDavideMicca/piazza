package api

import (
	"archive/zip"
	"bytes"
	"context"
	"database/sql"
	"errors"
	"io"
	"slices"
	"strings"
	"testing"
	"time"

	"piazza/db"
)

// Against a database, as the transfers' tests are:
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run 'Sections|Drafts|Statistics' -v

func TestSectionsInsertBefore(t *testing.T) {
	for _, c := range []struct {
		order        []int64
		room, before int64
		want         []int64
	}{
		{nil, 5, 0, []int64{5}},
		{[]int64{1, 2, 3}, 5, 0, []int64{1, 2, 3, 5}},
		{[]int64{1, 2, 3}, 5, 2, []int64{1, 5, 2, 3}},
		{[]int64{1, 2, 3}, 3, 1, []int64{3, 1, 2}},
		{[]int64{1, 2, 3}, 1, 9, []int64{2, 3, 1}},
		{[]int64{1, 2, 3}, 2, 2, []int64{1, 3, 2}},
	} {
		if got := insertBefore(slices.Clone(c.order), c.room, c.before); !slices.Equal(got, c.want) {
			t.Errorf("%v, %d before %d: %v, want %v", c.order, c.room, c.before, got, c.want)
		}
	}
}

func TestSectionsAreTheirPersonsAndFollowTheirRooms(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()

	owner, member, other := w.user("Olga", false), w.user("Marco", false), w.user("Otto", false)
	ws := w.id(`insert into workspaces (slug, name) values ($1, 'Sections') returning id`, "sect-"+randomHex(4))
	w.wss = append(w.wss, ws)
	w.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'member'), ($1, $4, 'member')`, ws, owner, member, other)
	general := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'general', 'general', 'public') returning id`, ws)
	news := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'news', 'news', 'public') returning id`, ws)
	vault := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'vault', 'vault', 'private') returning id`, ws)
	w.exec(`insert into channel_members (channel_id, user_id) values ($1, $2), ($1, $3)`, vault, owner, member)

	m := Membership{WorkspaceID: ws, UserID: member, Role: RoleMember}
	clients := w.id(`insert into sidebar_sections (workspace_id, user_id, name, position) values ($1, $2, 'Clients', 0) returning id`, ws, member)
	team := w.id(`insert into sidebar_sections (workspace_id, user_id, name, position) values ($1, $2, 'Team', 1) returning id`, ws, member)
	theirs := w.id(`insert into sidebar_sections (workspace_id, user_id, name) values ($1, $2, 'Mine') returning id`, ws, other)

	for _, p := range []struct {
		room int64
		in   RoomPlacement
	}{
		{general, RoomPlacement{Section: clients}},
		{vault, RoomPlacement{Section: clients}},
		{news, RoomPlacement{Section: clients, Before: vault}},
		{general, RoomPlacement{Section: team}},
	} {
		if err := place(ctx, m, p.room, p.in); err != nil {
			t.Fatal(err)
		}
	}
	read := func() []SidebarSection {
		t.Helper()
		shown, err := channelsFor(ctx, m)
		if err != nil {
			t.Fatal(err)
		}
		out, err := sectionsFor(ctx, m, shown)
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	got := read()
	if len(got) != 2 || got[0].Name != "Clients" || !slices.Equal(got[0].Rooms, []int64{news, vault}) || !slices.Equal(got[1].Rooms, []int64{general}) {
		t.Fatalf("sections: %+v", got)
	}

	// a section of somebody else's takes nothing of this person's, and one
	// of another workspace neither
	if err := place(ctx, m, news, RoomPlacement{Section: theirs}); !errors.Is(err, sql.ErrNoRows) {
		t.Errorf("a room placed in another person's section: %v", err)
	}
	if _, err := db.DB.ExecContext(ctx, `insert into sidebar_rooms (user_id, channel_id, section_id) values ($1, $2, $3)`, member, news, theirs); err == nil {
		t.Error("the database let a room into another person's section")
	}
	// fifty at most, and no two of one name
	if _, err := db.DB.ExecContext(ctx, `insert into sidebar_sections (workspace_id, user_id, name) values ($1, $2, 'clients')`, ws, member); err == nil || !takenName(err) {
		t.Errorf("two sections of one name: %v", err)
	}

	// a public room left is in no section; walking back in, it is there again
	w.exec(`insert into channel_left (channel_id, user_id) values ($1, $2)`, news, member)
	if got := read(); slices.Contains(got[0].Rooms, news) {
		t.Error("a room the person left is still in their section")
	}
	w.exec(`delete from channel_left where channel_id = $1 and user_id = $2`, news, member)

	// put out of the private room: gone from the section, and so is the
	// draft written there; the public rooms stay
	w.exec(`insert into drafts (user_id, channel_id, body) values ($1, $2, 'half a thought'), ($1, $3, 'another')`, member, vault, general)
	w.exec(`delete from channel_members where channel_id = $1 and user_id = $2`, vault, member)
	forgetLost(ctx, member)
	var placed, drafts int
	db.DB.QueryRowContext(ctx, `select count(*) from sidebar_rooms where user_id = $1`, member).Scan(&placed)
	db.DB.QueryRowContext(ctx, `select count(*) from drafts where user_id = $1`, member).Scan(&drafts)
	if placed != 2 || drafts != 1 {
		t.Errorf("after losing the private room: %d rooms placed, %d drafts", placed, drafts)
	}

	// deactivated for now: what they arranged waits for them
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := putAway(ctx, tx, ws, member, "deactivated", owner); err != nil {
		t.Fatal(err)
	}
	tx.Commit()
	forgetLost(ctx)
	var sections int
	db.DB.QueryRowContext(ctx, `select count(*) from sidebar_sections where user_id = $1`, member).Scan(&sections)
	if sections != 2 {
		t.Errorf("a deactivated member lost their sections: %d left", sections)
	}

	// shown the door: their sections go, and nobody else's
	w.exec(`delete from memberships_away where workspace_id = $1 and user_id = $2`, ws, member)
	forgetLost(ctx, member)
	db.DB.QueryRowContext(ctx, `select count(*) from sidebar_sections where user_id = $1`, member).Scan(&sections)
	if sections != 0 {
		t.Errorf("a person removed kept %d sections", sections)
	}
	db.DB.QueryRowContext(ctx, `select count(*) from sidebar_sections where user_id = $1`, other).Scan(&sections)
	if sections != 1 {
		t.Errorf("somebody else's sections went with them: %d left", sections)
	}
}

func TestDraftsAreSweptAndStayOutOfTheWorkspaceExport(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	useStore(t)
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()

	owner, member := w.user("Olga", false), w.user("Marco", false)
	ws := w.id(`insert into workspaces (slug, name) values ($1, 'Drafts') returning id`, "drft-"+randomHex(4))
	w.wss = append(w.wss, ws)
	w.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'member')`, ws, owner, member)
	general := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'general', 'general', 'public') returning id`, ws)
	root := w.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'the plan') returning id`, general, owner)
	w.exec(`insert into drafts (user_id, channel_id, thread_root, body) values ($1, $2, 0, 'zebra secret words'), ($1, $2, $3, 'in the thread')`, member, general, root)
	w.exec(`insert into drafts (user_id, channel_id, body, updated_at) values ($1, $2, 'long forgotten', now() - interval '400 days')`, owner, general)
	w.exec(`insert into sidebar_sections (workspace_id, user_id, name) values ($1, $2, 'Quokka section')`, ws, member)

	// a draft is for its thread: a message of the room, never of another
	if thread, err := draftThread(ctx, general, root); err != nil || thread != root {
		t.Errorf("the thread of a draft: %d %v", thread, err)
	}
	if _, err := draftThread(ctx, general+1_000_000, root); err == nil {
		t.Error("a draft for a thread of another room")
	}

	sweepDrafts(ctx)
	var left int
	db.DB.QueryRowContext(ctx, `select count(*) from drafts where channel_id = $1`, general).Scan(&left)
	if left != 2 {
		t.Errorf("after the sweep: %d drafts, want the two recent ones", left)
	}

	// the owner's export of the workspace holds nobody's drafts or sections
	var archive bytes.Buffer
	if err := writeWorkspaceArchive(ctx, &archive, ws, func(TransferProgress) {}); err != nil {
		t.Fatal(err)
	}
	zr, err := zip.NewReader(bytes.NewReader(archive.Bytes()), int64(archive.Len()))
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range zr.File {
		rc, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(rc)
		rc.Close()
		if strings.Contains(string(body), "zebra secret") || strings.Contains(string(body), "Quokka") {
			t.Errorf("%s carries a draft or a section", f.Name)
		}
	}

	// past the most a person keeps, the drafts untouched the longest go
	w.exec(`insert into drafts (user_id, channel_id, thread_root, body, updated_at)
	        select $1, $2, 1000000 + g, 'old', now() - make_interval(mins => g) from generate_series(1, $3) g`, member, general, maxDrafts)
	newest := Draft{ChannelID: general, Thread: root, Body: "the newest words"}
	if local, err := writeDraft(ctx, member, &newest); local || err != nil {
		t.Fatalf("a draft past the most kept: %v %v", local, err)
	}
	var kept int
	var oldestGone, newestKept bool
	db.DB.QueryRowContext(ctx, `select count(*), not bool_or(thread_root = 1000000 + $2), bool_or(body = 'the newest words')
	                              from drafts where user_id = $1`, member, maxDrafts).Scan(&kept, &oldestGone, &newestKept)
	if kept != maxDrafts || !oldestGone || !newestKept {
		t.Errorf("past the most kept: %d drafts, oldest gone %v, newest kept %v", kept, oldestGone, newestKept)
	}
	w.exec(`delete from drafts where user_id = $1 and thread_root > 1000000`, member)

	// to the device only: every draft on the server goes at once
	w.exec(`update users set drafts_local = true where id = $1`, member)
	// and one saved after that, or on its way as it was turned on, is refused
	late := Draft{ChannelID: general, Body: "on its way"}
	if local, err := writeDraft(ctx, member, &late); !local || err != nil {
		t.Errorf("a draft saved after keeping them on the device: %v %v", local, err)
	}
	db.DB.QueryRowContext(ctx, `select count(*) from drafts where user_id = $1 and body = 'on its way'`, member).Scan(&left)
	if left != 0 {
		t.Error("a draft was kept on the server after keeping them on the device")
	}
	if local, err := draftsLocal(ctx, member); err != nil || !local {
		t.Errorf("drafts kept on the device: %v %v", local, err)
	}

	// the account goes, and its drafts with it
	w.exec(`delete from users where id = $1`, member)
	db.DB.QueryRowContext(ctx, `select count(*) from drafts where user_id = $1`, member).Scan(&left)
	if left != 0 {
		t.Errorf("%d drafts outlived their writer", left)
	}
}

func TestStatisticsCountWithoutNamingAnybody(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	useStore(t)
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()

	least := instance.statsMinCount
	if least < 3 {
		least = 3
		was := instance.statsMinCount
		instance.statsMinCount = 3
		defer func() { instance.statsMinCount = was }()
	}

	people := []int64{w.user("Ada", false), w.user("Bea", false), w.user("Cal", false), w.user("Dan", false)}
	ws := w.id(`insert into workspaces (slug, name, created_at) values ($1, 'Counted', now() - interval '20 days') returning id`, "stat-"+randomHex(4))
	w.wss = append(w.wss, ws)
	for i, p := range people {
		role := "member"
		if i == 0 {
			role = "owner"
		}
		w.exec(`insert into memberships (workspace_id, user_id, role, created_at) values ($1, $2, $3, now() - interval '10 days')`, ws, p, role)
	}
	busy := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'busy', 'busy', 'public') returning id`, ws)
	quiet := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'quiet', 'quiet', 'public') returning id`, ws)
	hidden := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'hidden-plans', 'hidden plans', 'private') returning id`, ws)

	day := func(back int) time.Time { return bucketOf("day", time.Now()).AddDate(0, 0, -back).Add(10 * time.Hour) }
	say := func(channel, who int64, at time.Time, n int) {
		for range n {
			w.exec(`insert into messages (channel_id, user_id, body, created_at) values ($1, $2, 'counted', $3)`, channel, who, at)
		}
	}
	// five days ago: four people wrote in busy; one person alone in quiet
	for _, p := range people {
		say(busy, p, day(5), 3)
	}
	say(quiet, people[0], day(5), 7)
	// three days ago, one person alone wrote twice in the hidden room
	say(hidden, people[1], day(3), 2)
	w.exec(`insert into attachments (id, message_id, channel_id, user_id, filename, mime, bytes, created_at)
	        select 'stat-' || m.id, m.id, m.channel_id, m.user_id, 'a.txt', 'text/plain', 1000, m.created_at
	          from messages m where m.channel_id = $1 limit 3`, busy)
	// the one person in quiet sent a file of a size anybody would know, and
	// started a call: both are theirs alone, and are held back with the room
	w.exec(`insert into attachments (id, message_id, channel_id, user_id, filename, mime, bytes, created_at)
	        select 'stat-' || m.id, m.id, m.channel_id, m.user_id, 'known.pdf', 'application/pdf', 777777, m.created_at
	          from messages m where m.channel_id = $1 limit 1`, quiet)
	w.exec(`insert into voice_sessions (channel_id, message_id, started_by, started_at, ended_at)
	        select m.channel_id, m.id, m.user_id, m.created_at, m.created_at + interval '5 minutes'
	          from messages m where m.channel_id = $1 limit 1`, quiet)

	// counted from scratch, as a first start would: only this workspace's rows
	// are read below, whatever else the database holds
	w.exec(`delete from workspace_stats where workspace_id = $1`, ws)
	for _, period := range []string{"day", "week"} {
		w.exec(`delete from instance_stats where period = $1 and starts >= current_date - 40`, period)
		if err := rollUp(ctx, period, time.Now()); err != nil {
			t.Fatal(err)
		}
	}
	// a second run counts the same, not twice
	if err := rollUp(ctx, "day", time.Now()); err != nil {
		t.Fatal(err)
	}

	from, to := bucketOf("day", time.Now()).AddDate(0, 0, -9), bucketOf("day", time.Now())
	s, err := statistics(ctx, ws, from, to, "day")
	if err != nil {
		t.Fatal(err)
	}
	byDay := map[string]StatsPoint{}
	for _, p := range s.Points {
		byDay[p.Starts] = p
	}
	five := byDay[day(5).Format(time.DateOnly)]
	// busy's twelve: quiet's seven were one person's, and are in no sum
	if five.Messages == nil || *five.Messages != 12 || five.Active == nil || *five.Active != 4 {
		t.Errorf("five days ago: %v messages by %v people, want 12 by 4", deref2(five.Messages), deref2(five.Active))
	}
	if five.Calls != nil {
		t.Errorf("one person's call was counted: %v", deref2(five.Calls))
	}
	if five.FileBytes == nil || *five.FileBytes != 3000 {
		t.Errorf("the bytes of five days ago: %v, want busy's 3000 and nothing of quiet's", five.FileBytes)
	}
	if five.Files == nil || *five.Files != 3 {
		t.Errorf("three files sent among four people: %v", deref2(five.Files))
	}
	three := byDay[day(3).Format(time.DateOnly)]
	if three.Messages != nil || three.Active != nil {
		t.Errorf("one person's two messages were shown: %v by %v", deref2(three.Messages), deref2(three.Active))
	}
	if p := byDay[to.Format(time.DateOnly)]; p.Members != 4 {
		t.Errorf("members today: %d", p.Members)
	}
	rooms := map[string]StatsRoom{}
	for _, r := range s.Rooms {
		rooms[r.Kind+"/"+r.Name] = r
		if strings.Contains(r.Name, "hidden") {
			t.Errorf("a private room is named: %+v", r)
		}
	}
	if r := rooms["public/busy"]; r.Messages == nil || *r.Messages != 12 {
		t.Errorf("busy: %+v", r)
	}
	if r, ok := rooms["public/quiet"]; !ok || r.Messages != nil {
		t.Errorf("a room only one person wrote in shows its count: %+v", r)
	}
	if r, ok := rooms["private/"]; !ok || r.Messages != nil {
		t.Errorf("the private rooms, together: %+v", r)
	}
	if s.Totals.Messages == nil || *s.Totals.Messages != 12 {
		t.Errorf("total: %v", deref2(s.Totals.Messages))
	}

	// No subtraction finds what was held back. Every total is the sum of the
	// points shown, by day and by week; the space the files take never grows
	// by what a held back room sent; a range of one quiet day says nothing;
	// and the rooms add up to no more than the days
	sum := func(s Statistics) (messages, files int) {
		for _, p := range s.Points {
			if p.Messages != nil {
				messages += *p.Messages
			}
			if p.Files != nil {
				files += *p.Files
			}
		}
		return
	}
	for _, by := range []string{"day", "week"} {
		got, err := statistics(ctx, ws, bucketOf(by, from), to, by)
		if err != nil {
			t.Fatal(err)
		}
		m, f := sum(got)
		if got.Totals.Messages == nil || *got.Totals.Messages != m || got.Totals.Files == nil || *got.Totals.Files != f {
			t.Errorf("by %s: totals %v messages %v files, the points %d and %d", by, deref2(got.Totals.Messages), deref2(got.Totals.Files), m, f)
		}
		rooms := 0
		for _, r := range got.Rooms {
			if r.Messages != nil {
				rooms += *r.Messages
			}
		}
		if rooms != m {
			t.Errorf("by %s: the rooms say %d messages, the points %d", by, rooms, m)
		}
		for _, p := range got.Points {
			if p.StorageBytes != 0 && p.StorageBytes != 3000 {
				t.Errorf("by %s: the space on %s is %d: a held back file is in it", by, p.Starts, p.StorageBytes)
			}
		}
	}
	for _, back := range []int{5, 3} {
		one, err := statistics(ctx, ws, bucketOf("day", day(back)), bucketOf("day", day(back)), "day")
		if err != nil {
			t.Fatal(err)
		}
		m, _ := sum(one)
		if one.Totals.Messages != nil && *one.Totals.Messages != m {
			t.Errorf("%d days ago alone: a total of %d beside points of %d", back, *one.Totals.Messages, m)
		}
		if back == 3 && one.Totals.Messages != nil {
			t.Errorf("a day only one person wrote: its total is shown: %v", deref2(one.Totals.Messages))
		}
	}

	// and the instance sees the same workspace among the others
	all, err := statistics(ctx, 0, from, to, "day")
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, r := range all.Rooms {
		found = found || r.ID == ws
	}
	if !found {
		t.Error("the instance does not list the workspace")
	}
}

func deref2(n *int) any {
	if n == nil {
		return "held back"
	}
	return *n
}
