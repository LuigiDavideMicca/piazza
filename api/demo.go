package api

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"math"
	"math/rand/v2"
	"net/http"
	"path"
	"strings"
	"sync/atomic"
	"time"

	"github.com/LuigiDavideMicca/borgo"
	"github.com/LuigiDavideMicca/borgo/cron"

	"piazza/db"
	"piazza/env"
	"piazza/policy"
	"piazza/secondstep"
)

// The demo: DEMO=on, docs/demo.md.
//
// One workspace of a made-up company, filled by the server (api/demoseed.go)
// and wiped and filled again every night, and "Try the demo" on the landing,
// which lets anybody in with no address and no password. Whoever comes in is
// a visitor: an account of its own, a member of the demo workspace and of
// nothing else, that goes with the demo at night or after two hours of
// nobody using it.
//
// On a public server that is a door anybody walks through, so what a
// visitor may do is a list, as for a token (api/demoroutes.go): a route
// that is not on it is closed to visitors, and a route added tomorrow is
// closed until somebody decides, which a test asks for. What the list opens
// is talking in the demo: reading, writing, answering, reacting, voting,
// sending a small file. What it keeps closed is everything that reaches
// outside it - an invite, a workspace, a token, a webhook, a bot, a letter,
// a push, a call, a gif search, an export, an import - and everything that
// changes the demo for the next visitor: its rooms, its pins, its links, its
// emoji. The links a visitor writes get no card, so the server fetches
// nothing a visitor asked for.
//
// Nothing of the demo counts on the real instance: its accounts and its
// workspace are left out of the statistics, the about page, the admin
// pages and the security log, and a letter to one of its addresses (all
// .invalid) is never written.

// demoSlug is the demo workspace's address: /w/demo
const demoSlug = "demo"

// how long a visitor nobody uses is kept, and how long their browser stays
// signed in at most
const (
	demoIdle     = 2 * time.Hour
	demoLifetime = 24 * time.Hour
)

type demoConfig struct {
	on       bool
	visitors int
	// the largest file a visitor may send; 0 sends none
	uploadBytes int64
}

var demoConf = readDemo(env.Must())

func readDemo(e env.Server) demoConfig {
	var c demoConfig
	switch strings.ToLower(strings.TrimSpace(e.DEMO)) {
	case "on":
		c.on = true
	case "off", "":
	default:
		// a typo must not open a door, nor leave it open unnoticed
		log.Fatalf("piazza: DEMO: expected on or off, got %q", e.DEMO)
	}
	if e.DEMO_VISITORS < 1 || e.DEMO_VISITORS > 1000 || e.DEMO_VISITORS != math.Trunc(e.DEMO_VISITORS) {
		log.Fatalf("piazza: DEMO_VISITORS: a whole number from 1 to 1000, got %v", e.DEMO_VISITORS)
	}
	c.visitors = int(e.DEMO_VISITORS)
	if e.DEMO_UPLOAD_KB < 0 || e.DEMO_UPLOAD_KB > 10240 || e.DEMO_UPLOAD_KB != math.Trunc(e.DEMO_UPLOAD_KB) {
		log.Fatalf("piazza: DEMO_UPLOAD_KB: a whole number from 0 to 10240, got %v", e.DEMO_UPLOAD_KB)
	}
	c.uploadBytes = int64(e.DEMO_UPLOAD_KB) << 10
	if !c.on {
		return c
	}
	// a visitor has no password, no second step and no provider: where the
	// server asks for one of them of everybody, a visitor could not be let
	// in without making an exception of the door, and the demo stays off
	if signin, err := policy.ParseSignin(e.SIGNIN); err == nil && signin == policy.Provider {
		log.Printf("piazza: DEMO=on is ignored: SIGNIN=provider lets nobody in without the provider, and a visitor of the demo has none")
		c.on = false
	}
	if req, err := secondstep.ParseRequire(e.REQUIRE_TWO_STEP); err == nil && req != secondstep.Off {
		log.Printf("piazza: DEMO=on is ignored: REQUIRE_TWO_STEP asks a second step of accounts a visitor of the demo does not have")
		c.on = false
	}
	return c
}

// outsideDemo is a condition on a channel's alias: it is not the demo's.
// What the instance counts of itself leaves the demo out
func outsideDemo(channel string) string {
	return `not exists (select 1 from workspaces dw where dw.id = ` + channel + `.workspace_id and dw.demo)`
}

// demoOn says whether this server runs the demo
func demoOn() bool { return demoConf.on }

// demoWorkspaceID is the demo workspace's id as this process last saw it:
// 0 where there is none. Read again from the database where it matters.
var demoWorkspaceID atomic.Int64

// inDemo says whether a workspace is the demo's
func inDemo(ctx context.Context, workspaceID int64) bool {
	if id := demoWorkspaceID.Load(); id != 0 && id == workspaceID {
		return true
	}
	if !demoOn() {
		// with the demo off there is none: the start took it away
		return false
	}
	var demo bool
	if err := db.DB.QueryRowContext(ctx, `select demo from workspaces where id = $1`, workspaceID).Scan(&demo); err != nil {
		return false
	}
	if demo {
		demoWorkspaceID.Store(workspaceID)
	}
	return demo
}

// ---------------------------------------------------------------------------
// what a visitor may call

// demoGate is asked of every request to the api, after the token and the
// second step: a visitor's request is let through only to a route
// api/demoroutes.go opens, and only in the demo workspace. Returns false
// having answered.
func demoGate(w http.ResponseWriter, r *http.Request) bool {
	me, ok := borgo.GetSession[Me](r)
	if !ok || !me.Demo {
		return true
	}
	if !demoOn() {
		fail(w, http.StatusUnauthorized, "the demo is closed on this server")
		return false
	}
	if !demoMay(r) {
		fail(w, http.StatusForbidden, "that is not part of the demo: install piazza to try it")
		return false
	}
	// a visitor is in no other workspace; asked here too, by the path, so a
	// mistake elsewhere still opens nothing but the demo
	if rest, ok := strings.CutPrefix(path.Clean(r.URL.Path), "/api/w/"); ok {
		if named, _, _ := strings.Cut(rest, "/"); named != demoSlug {
			fail(w, http.StatusNotFound, "no such workspace")
			return false
		}
	}
	return true
}

// demoMay answers whether a visitor may make this request, by the route the
// api's own patterns find for it
func demoMay(r *http.Request) bool {
	_, pattern := demoMux.Handler(r)
	return demoRoutes[pattern] || demoBorgoRoutes[pattern]
}

var demoMux = func() *http.ServeMux {
	mux := http.NewServeMux()
	for pattern, open := range demoRoutes {
		if open {
			mux.Handle(pattern, http.NotFoundHandler())
		}
	}
	for pattern := range demoBorgoRoutes {
		mux.Handle(pattern, http.NotFoundHandler())
	}
	return mux
}()

// ---------------------------------------------------------------------------
// "Try the demo"

type DemoEntry struct {
	// the language the page was asked in, and the one chosen in the header
	// of the pages, as for a sign-up: what the visitor's pages are in
	Language string `json:"language"`
	Chosen   string `json:"chosen"`
}

type DemoEntered struct {
	// the workspace to go to: /w/<workspace>
	Workspace   string `json:"workspace"`
	UserID      int64  `json:"userId"`
	DisplayName string `json:"displayName"`
}

// a visitor's name: a word for how they came and a bird, as a guest book
// would have it. Nobody's real name
var (
	demoMoods = []string{"Curious", "Patient", "Cheerful", "Quiet", "Bold", "Gentle", "Brisk", "Thoughtful", "Sunny", "Steady", "Merry", "Clever"}
	demoBirds = []string{"Heron", "Wren", "Swift", "Kestrel", "Robin", "Finch", "Plover", "Lark", "Starling", "Dipper", "Avocet", "Linnet"}
)

// Somebody walks in: an account with no address and no password, a member
// of the demo workspace, signed in on this browser. Counted by address with
// the server's own limits, and all together against DEMO_VISITORS.
//
//borgo:route POST /api/demo
func enterDemo(w http.ResponseWriter, r *http.Request) {
	if !demoOn() {
		fail(w, http.StatusNotFound, "there is no demo on this server")
		return
	}
	if me, ok := borgo.GetSession[Me](r); ok {
		if me.Demo {
			borgo.JSON(w, http.StatusOK, DemoEntered{Workspace: demoSlug, UserID: me.UserID, DisplayName: me.DisplayName})
			return
		}
		// the demo would sign this browser out of a real account
		fail(w, http.StatusConflict, "you are signed in: sign out first to try the demo")
		return
	}
	if !throttleIP(w, r, "demo", 5, time.Hour, "that is a lot of visits to the demo from this address") ||
		!throttleIP(w, r, "demo-day", 20, 24*time.Hour, "that is a lot of visits to the demo from this address") {
		return
	}
	in, err := borgo.Bind[DemoEntry](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	const broke = "could not open the demo"
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer tx.Rollback()
	// one visitor at a time is counted against the cap, and the reset waits
	// for them: the same lock
	if _, err := tx.ExecContext(r.Context(), `select pg_advisory_xact_lock(hashtextextended('piazza.demo', 0))`); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	var wsID, host int64
	err = tx.QueryRowContext(r.Context(),
		`select w.id, coalesce((select m.user_id from memberships m join users u on u.id = m.user_id
		                         where m.workspace_id = w.id and m.role = 'owner' and u.demo = 'cast' order by u.id limit 1), 0)
		   from workspaces w where w.demo and w.slug = $1`, demoSlug).Scan(&wsID, &host)
	if errors.Is(err, sql.ErrNoRows) {
		w.Header().Set("Retry-After", "60")
		fail(w, http.StatusServiceUnavailable, "the demo is being made again: try again in a minute")
		return
	}
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	var inside int
	if err := tx.QueryRowContext(r.Context(), `select count(*) from users where demo = 'visitor'`).Scan(&inside); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if inside >= demoConf.visitors {
		w.Header().Set("Retry-After", "900")
		fail(w, http.StatusServiceUnavailable, "the demo is full: try again in a while")
		return
	}
	me := Me{SID: randomHex(16), Demo: true, Lang: spokenOrNone(in.Chosen)}
	for try := 0; try < 10; try++ {
		me.DisplayName = demoMoods[rand.IntN(len(demoMoods))] + " " + demoBirds[rand.IntN(len(demoBirds))]
		username := "visitor-" + randomHex(4)
		err = tx.QueryRowContext(r.Context(),
			`insert into users (email, username, display_name, hash, email_verified_at, notify_email, browser_language, language, demo)
			 values ($1, $2, $3, '!', now(), false, $4, $5, 'visitor')
			 on conflict do nothing returning id, username`,
			username+"@demo.invalid", username, me.DisplayName, spokenOrNone(in.Language), me.Lang).Scan(&me.UserID, &me.Username)
		if !errors.Is(err, sql.ErrNoRows) {
			break
		}
	}
	if err != nil {
		borgo.Log(r).Error("demo: a visitor", "err", err)
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if err := seatVisitor(r.Context(), tx, wsID, host, me); err != nil {
		borgo.Log(r).Error("demo: seating a visitor", "err", err)
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if err := tx.Commit(); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	demoWorkspaceID.Store(wsID)
	if err := borgo.SetSession(w, me, min(auth.MaxAge, demoLifetime)); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`insert into sessions (id, user_id, user_agent, ip) values ($1, $2, $3, $4) on conflict (id) do nothing`,
		me.SID, me.UserID, cutTo(r.UserAgent(), 200), borgo.ClientIP(r)); err != nil {
		log.Printf("demo: session row: %v", err)
	}
	workspaceChanged(wsID, demoSlug)
	borgo.JSON(w, http.StatusCreated, DemoEntered{Workspace: demoSlug, UserID: me.UserID, DisplayName: me.DisplayName})
}

// seatVisitor makes a visitor a member of the demo, with the rooms read up
// to now but the first, and a word of welcome from its host in a
// conversation of their own
func seatVisitor(ctx context.Context, tx *sql.Tx, wsID, host int64, me Me) error {
	if _, err := tx.ExecContext(ctx, `insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, wsID, me.UserID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx,
		`insert into channel_members (channel_id, user_id, last_read_at)
		 select c.id, $2, case when c.slug = 'general' then now() - interval '1 day' else now() end
		   from channels c where c.workspace_id = $1 and c.kind = 'public'`, wsID, me.UserID); err != nil {
		return err
	}
	if host == 0 {
		return nil
	}
	a, b := min(host, me.UserID), max(host, me.UserID)
	slug := "dm-" + itoa(a) + "-" + itoa(b)
	var dm int64
	if err := tx.QueryRowContext(ctx,
		`insert into channels (workspace_id, slug, name, kind, created_by) values ($1, $2, $2, 'dm', $3) returning id`,
		wsID, slug, host).Scan(&dm); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx,
		`insert into channel_members (channel_id, user_id, last_read_at) values ($1, $2, now()), ($1, $3, 'epoch')`, dm, host, me.UserID); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, `insert into messages (channel_id, user_id, body) values ($1, $2, $3)`, dm, host, demoWelcome(me.DisplayName))
	return err
}

// ---------------------------------------------------------------------------
// the night, and the visitors nobody uses

// demoSchedule puts the demo on borgo's schedule: made again every night at
// 03:00 UTC, and every ten minutes the visitors gone quiet let go. Off, the
// demo is taken away once, at the start, if an earlier run left one.
func demoSchedule(shared *cron.Store) {
	if !demoOn() {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
			defer cancel()
			if err := removeDemo(ctx); err != nil {
				log.Printf("demo: what an earlier run left was not taken away: %v", err)
			}
		}()
		return
	}
	// at the start: made, unless it is there already
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
		defer cancel()
		if err := ensureDemo(ctx); err != nil {
			log.Printf("demo: not made: %v", err)
		}
	}()
	nightly := borgo.Cron("0 3 * * *", "piazza.demo.reset", func(ctx context.Context) error {
		return resetDemo(ctx)
	})
	nightly.Store = shared
	nightly.Timeout = 10 * time.Minute
	quiet := borgo.Cron("@every 10m", "piazza.demo.visitors", func(ctx context.Context) error {
		return sweepVisitors(ctx)
	})
	quiet.Store = shared
}

// ensureDemo makes the demo if there is none
func ensureDemo(ctx context.Context) error {
	var id int64
	err := db.DB.QueryRowContext(ctx, `select id from workspaces where demo and slug = $1`, demoSlug).Scan(&id)
	if err == nil {
		demoWorkspaceID.Store(id)
		return nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	return resetDemo(ctx)
}

// resetDemo takes the demo away - its workspace, its cast, its visitors and
// their files - and makes it again, in one transaction: a visitor walking in
// meanwhile waits for it, and finds the new one
func resetDemo(ctx context.Context) error {
	return redoDemo(ctx, true)
}

// removeDemo takes it away and makes nothing
func removeDemo(ctx context.Context) error {
	var any bool
	if err := db.DB.QueryRowContext(ctx,
		`select exists (select 1 from workspaces where demo) or exists (select 1 from users where demo <> '')`).Scan(&any); err != nil || !any {
		return err
	}
	return redoDemo(ctx, false)
}

func redoDemo(ctx context.Context, again bool) error {
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `select pg_advisory_xact_lock(hashtextextended('piazza.demo', 0))`); err != nil {
		return err
	}
	// the files that go with it, once the rows are gone: the emoji of the
	// workspace and the faces of its people (its attachments are
	// dropWorkspace's own)
	var files []string
	var faces []string
	collect := func(q string, into *[]string) error {
		rows, err := tx.QueryContext(ctx, q)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var key string
			if rows.Scan(&key) == nil && key != "" {
				*into = append(*into, key)
			}
		}
		return rows.Err()
	}
	if err := collect(`select e.key from custom_emoji e join workspaces w on w.id = e.workspace_id where w.demo`, &files); err != nil {
		return err
	}
	if err := collect(`select avatar from users where demo <> '' and avatar is not null`, &faces); err != nil {
		return err
	}
	var swept []func()
	rows, err := tx.QueryContext(ctx, `select id from workspaces where demo`)
	if err != nil {
		return err
	}
	var old []int64
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			old = append(old, id)
		}
	}
	rows.Close()
	for _, id := range old {
		done, err := dropWorkspace(ctx, tx, id)
		if err != nil {
			return err
		}
		swept = append(swept, done)
	}
	// its bots went with it; its cast and its visitors go now
	if _, err := tx.ExecContext(ctx, `delete from users where demo <> ''`); err != nil {
		return err
	}
	var made *seeded
	if again {
		if made, err = seedDemo(ctx, tx); err != nil {
			if made != nil {
				made.forget()
			}
			return err
		}
	}
	if err := tx.Commit(); err != nil {
		if made != nil {
			made.forget()
		}
		return err
	}
	demoWorkspaceID.Store(0)
	for _, done := range swept {
		done()
	}
	for _, key := range files {
		emojiFiles.Remove(key)
	}
	for _, key := range faces {
		avatars.Remove(key)
	}
	// every visitor's browser is signed out of its sockets: their account is gone
	borgo.Disconnect(func(held Me, _ []string) bool { return held.Demo })
	if made != nil {
		demoWorkspaceID.Store(made.workspace)
		made.finish(ctx)
		log.Printf("demo: made again: %d people, %d rooms, %d messages, %d files", made.people, made.rooms, made.messages, made.files)
	} else {
		log.Printf("demo: taken away (DEMO is off)")
	}
	return nil
}

// sweepVisitors lets go of the visitors nobody has used for two hours, so
// that the places DEMO_VISITORS counts come free during the day. What they
// wrote stays until the night, as an account deleted leaves its words
func sweepVisitors(ctx context.Context) error {
	rows, err := db.DB.QueryContext(ctx,
		`delete from users u
		  where u.demo = 'visitor' and u.created_at < now() - $1::interval
		    and not exists (select 1 from sessions s where s.user_id = u.id and s.revoked_at is null and s.last_seen_at > now() - $1::interval)
		 returning u.id`, demoIdle.String())
	if err != nil {
		return err
	}
	gone := map[int64]bool{}
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			gone[id] = true
		}
	}
	rows.Close()
	if len(gone) == 0 {
		return rows.Err()
	}
	borgo.Disconnect(func(held Me, _ []string) bool { return held.Demo && gone[held.UserID] })
	if id := demoWorkspaceID.Load(); id != 0 {
		workspaceChanged(id, demoSlug)
	}
	return rows.Err()
}
