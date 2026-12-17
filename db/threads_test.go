package db

import (
	"context"
	"database/sql"
	"fmt"
	"math/rand"
	"os"
	"reflect"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/LuigiDavideMicca/borgo/migrate"

	"piazza/thread"
)

// The migration that turns chains of answers into threads, run on a real
// Postgres over messages written the way they were before it: in a schema
// of its own, inside the database DATABASE_URL names, made here and dropped
// at the end. Without a database it is skipped.
//
//	DATABASE_URL=postgres://... go test ./db
func TestRepliesBecomeThreads(t *testing.T) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("DATABASE_URL is not set: the migration is not run")
	}
	pool, err := sql.Open("pgx", url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	ctx := context.Background()
	// one connection: the schema it works in is a setting of the session
	conn, err := pool.Conn(ctx)
	if err != nil {
		t.Skipf("no database to run the migration on: %v", err)
	}
	defer conn.Close()
	schema := fmt.Sprintf("threads_migration_%d", time.Now().UnixNano())
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := conn.ExecContext(ctx, query, args...); err != nil {
			t.Fatalf("%s: %v", query, err)
		}
	}
	exec(`create schema ` + schema)
	defer conn.ExecContext(ctx, `drop schema `+schema+` cascade`)
	// public stays in sight for what an extension put there
	exec(`set search_path to ` + schema + `, public`)

	entries, err := migrations.ReadDir("migrations")
	if err != nil {
		t.Fatal(err)
	}
	var before, after []string
	for _, e := range entries {
		if e.Name() < "0030" {
			before = append(before, e.Name())
		} else {
			after = append(after, e.Name())
		}
	}
	sort.Strings(before)
	sort.Strings(after)
	apply := func(names []string) {
		t.Helper()
		for _, name := range names {
			body, err := migrations.ReadFile("migrations/" + name)
			if err != nil {
				t.Fatal(err)
			}
			// as the runner applies it: whole, or - for one that cannot run in
			// a transaction, which several statements sent together are - a
			// statement at a time
			parts := []string{string(body)}
			if strings.HasPrefix(string(body), migrate.Outside) {
				parts = statements(string(body))
			}
			for _, part := range parts {
				// the index a file drops first is this schema's: unqualified,
				// one this schema has not built yet is looked for in public,
				// and the database's own search index went with it
				if name, ok := strings.CutPrefix(part, "drop index concurrently if exists "); ok {
					part = "drop index concurrently if exists " + schema + "." + name
				}
				if _, err := conn.ExecContext(ctx, part); err != nil {
					t.Fatalf("migration %s: %v", name, err)
				}
			}
		}
	}
	apply(before)

	// ---- a workspace as it was: two rooms, three people, and what they said
	var ada, bruno, carla, ws int64
	one := func(dest *int64, query string, args ...any) {
		t.Helper()
		if err := conn.QueryRowContext(ctx, query, args...).Scan(dest); err != nil {
			t.Fatalf("%s: %v", query, err)
		}
	}
	for i, who := range []*int64{&ada, &bruno, &carla} {
		name := fmt.Sprintf("person%d", i)
		one(who, `insert into users (email, username, display_name, hash) values ($1, $2, $2, 'x') returning id`, name+"@example.test", name)
	}
	one(&ws, `insert into workspaces (slug, name) values ('bottega', 'Bottega') returning id`)
	people := []int64{ada, bruno, carla}
	for _, id := range people {
		exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, ws, id)
	}
	var rooms [2]int64
	one(&rooms[0], `insert into channels (workspace_id, slug, name, kind) values ($1, 'general', 'general', 'public') returning id`, ws)
	one(&rooms[1], `insert into channels (workspace_id, slug, name, kind) values ($1, 'board', 'board', 'private') returning id`, ws)

	type row struct {
		ID, Room, By int64
		Body         string
		At           time.Time
		ReplyTo      int64
		Deleted      bool
	}
	var said []row
	start := time.Now().Add(-48 * time.Hour).Truncate(time.Second)
	say := func(room int, by int64, body string, replyTo int64, deleted bool) int64 {
		t.Helper()
		var id int64
		var reply any
		if replyTo != 0 {
			reply = replyTo
		}
		at := start.Add(time.Duration(len(said)) * time.Minute)
		var gone any
		if deleted {
			body, gone = "", at.Add(time.Second)
		}
		one(&id, `insert into messages (channel_id, user_id, body, created_at, reply_to, deleted_at) values ($1, $2, $3, $4, $5, $6) returning id`,
			rooms[room], by, body, at, reply, gone)
		said = append(said, row{ID: id, Room: rooms[room], By: by, Body: body, At: at, ReplyTo: replyTo, Deleted: deleted})
		return id
	}
	// by hand: a chain three deep with a second branch, a deleted answer
	// with something under it, a deleted start, and a message nobody answered
	lunch := say(0, ada, "where do we eat", 0, false)
	usual := say(0, bruno, "the usual place", lunch, false)
	closed := say(0, carla, "it is closed on mondays", usual, false)
	mine := say(0, ada, "or mine", lunch, false)
	then := say(0, bruno, "then yours", closed, false)
	say(0, carla, "unrelated, about the budget", 0, false)
	offer := say(1, ada, "the offer is 40", 0, false)
	low := say(1, bruno, "", offer, true)
	why := say(1, carla, "why too low?", low, false)
	because := say(1, ada, "because of last year", why, false)
	gone := say(1, bruno, "", 0, true)
	orphan := say(1, carla, "an answer to what is gone", gone, false)
	// and a few hundred as they fall
	rng := rand.New(rand.NewSource(30))
	for i := 0; i < 400; i++ {
		room := rng.Intn(2)
		var replyTo int64
		if rng.Intn(100) < 55 {
			var earlier []int64
			for _, m := range said {
				if m.Room == rooms[room] {
					earlier = append(earlier, m.ID)
				}
			}
			replyTo = earlier[rng.Intn(len(earlier))]
		}
		say(room, people[rng.Intn(3)], fmt.Sprintf("line %d", i), replyTo, rng.Intn(100) < 12)
	}
	// who followed what, as it was kept: on the message a chain started from
	exec(`insert into thread_follows (root_id, user_id) values ($1, $2), ($1, $3)`, lunch, ada, bruno)
	exec(`insert into thread_follows (root_id, user_id, following) values ($1, $2, false)`, lunch, carla)
	exec(`insert into thread_follows (root_id, user_id) values ($1, $2)`, why, carla)

	type kept struct {
		ID, Room int64
		By       sql.NullInt64
		Body     string
		At       time.Time
		ReplyTo  sql.NullInt64
		Deleted  bool
	}
	read := func() []kept {
		t.Helper()
		rows, err := conn.QueryContext(ctx, `select id, channel_id, user_id, body, created_at, reply_to, deleted_at is not null from messages order by id`)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		var out []kept
		for rows.Next() {
			var k kept
			if err := rows.Scan(&k.ID, &k.Room, &k.By, &k.Body, &k.At, &k.ReplyTo, &k.Deleted); err != nil {
				t.Fatal(err)
			}
			k.At = k.At.UTC()
			out = append(out, k)
		}
		return out
	}
	ids := func(query string, args ...any) []int64 {
		t.Helper()
		rows, err := conn.QueryContext(ctx, query, args...)
		if err != nil {
			t.Fatalf("%s: %v", query, err)
		}
		defer rows.Close()
		out := []int64{}
		for rows.Next() {
			var id int64
			if err := rows.Scan(&id); err != nil {
				t.Fatal(err)
			}
			out = append(out, id)
		}
		return out
	}
	was := read()
	// what each room showed: everything not deleted, in the order it was said
	var showed [2][]int64
	for i, room := range rooms {
		showed[i] = ids(`select id from messages where channel_id = $1 and deleted_at is null order by id`, room)
	}

	apply(after)

	// ---- nothing is lost, changed or reordered
	is := read()
	if !reflect.DeepEqual(was, is) {
		t.Fatalf("the messages are not what they were: %d before, %d after", len(was), len(is))
	}
	// ---- every chain is a thread under its first message
	facts := make([]thread.Said, len(said))
	for i, m := range said {
		facts[i] = thread.Said{ID: m.ID, ReplyTo: m.ReplyTo, Room: m.Room, Deleted: m.Deleted}
	}
	want := thread.Roots(facts)
	got := map[int64]int64{}
	rows, err := conn.QueryContext(ctx, `select id, thread_root, also_in_room from messages order by id`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var id int64
		var root sql.NullInt64
		var inRoom bool
		if err := rows.Scan(&id, &root, &inRoom); err != nil {
			t.Fatal(err)
		}
		if root.Valid {
			got[id] = root.Int64
		}
		// every answer written before threads was written in the room
		if inRoom != root.Valid {
			t.Errorf("message %d: in a thread %v, also in the room %v", id, root.Valid, inRoom)
		}
	}
	rows.Close()
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("threads: %d answers placed, %d expected", len(got), len(want))
	}
	if len(want) < 100 {
		t.Fatalf("the seed made only %d answers: not much of a test", len(want))
	}
	threads := map[int64]bool{}
	for _, root := range got {
		threads[root] = true
	}
	t.Logf("%d messages, %d of them answers, now in %d threads", len(is), len(got), len(threads))
	for answer, root := range map[int64]int64{usual: lunch, closed: lunch, mine: lunch, then: lunch, because: why} {
		if got[answer] != root {
			t.Errorf("answer %d hangs under %d, not under %d", answer, got[answer], root)
		}
	}
	for _, alone := range []int64{lunch, offer, low, why, gone, orphan} {
		if root, in := got[alone]; in {
			t.Errorf("message %d stands alone, and was put under %d", alone, root)
		}
	}
	// the four written by hand, then whatever the seed hung under them later
	if order := ids(`select id from messages where thread_root = $1 order by id`, lunch); len(order) < 4 || !reflect.DeepEqual(order[:4], []int64{usual, closed, mine, then}) {
		t.Errorf("the answers of a thread are not in the order they were said: %v", order)
	}
	// ---- the rooms read as they did
	for i, room := range rooms {
		shows := ids(`select m.id from messages m where m.channel_id = $1 and`+thread.RoomShows+` order by m.id`, room)
		if !reflect.DeepEqual(shows, showed[i]) {
			t.Errorf("room %d showed %d messages and shows %d", room, len(showed[i]), len(shows))
		}
	}
	// ---- what was followed is still followed, by the same people, and
	// nothing said before is unread a second time
	follows, err := conn.QueryContext(ctx, `select root_id, user_id, following, read_upto from thread_follows order by root_id, user_id`)
	if err != nil {
		t.Fatal(err)
	}
	n := 0
	for follows.Next() {
		var root, user, upto int64
		var following bool
		if err := follows.Scan(&root, &user, &following, &upto); err != nil {
			t.Fatal(err)
		}
		n++
		if following == (root == lunch && user == carla) {
			t.Errorf("thread %d: what person %d chose was not kept", root, user)
		}
		var answers []thread.Answer
		for _, m := range said {
			if want[m.ID] == root {
				answers = append(answers, thread.Answer{ID: m.ID, By: m.By, Deleted: m.Deleted})
			}
		}
		if unread := thread.Unread(following, upto, user, answers); unread != 0 {
			t.Errorf("thread %d: %d answers are unread for person %d after the migration", root, unread, user)
		}
	}
	follows.Close()
	if n != 4 {
		t.Errorf("%d rows of followers, 4 before", n)
	}

	// ---- and from here on: an answer that stays in its thread
	var apart int64
	one(&apart, `insert into messages (channel_id, user_id, body, reply_to, thread_root) values ($1, $2, 'said in the thread only', $3, $3) returning id`, rooms[0], carla, lunch)
	shows := ids(`select m.id from messages m where m.channel_id = $1 and`+thread.RoomShows+` order by m.id`, rooms[0])
	if !reflect.DeepEqual(shows, showed[0]) {
		t.Errorf("an answer that stays in its thread shows in the room")
	}
	var unread int
	if err := conn.QueryRowContext(ctx,
		`select count(*) from thread_follows tf join messages a on a.thread_root = tf.root_id and a.deleted_at is null
		        and a.id > tf.read_upto and a.user_id is distinct from tf.user_id
		  where tf.root_id = $1 and tf.user_id = $2 and tf.following`, lunch, ada).Scan(&unread); err != nil || unread != 1 {
		t.Errorf("a new answer is unread for a follower of before: %d (%v)", unread, err)
	}
	if _, err := conn.ExecContext(ctx, `insert into messages (channel_id, user_id, body, also_in_room) values ($1, $2, 'in the room of what thread?', true)`, rooms[0], carla); err == nil {
		t.Errorf("a message in no thread was marked as also said in the room")
	}
	// a deleted message with answers under it is still shown, as their place
	exec(`update messages set deleted_at = now(), body = '' where id = $1`, lunch)
	if shows := ids(`select m.id from messages m where m.id = $1 and`+thread.RoomShows, lunch); len(shows) != 1 {
		t.Errorf("a message deleted with answers under it left the room")
	}
	// removed for good, a message takes its thread with it
	exec(`delete from messages where id = $1`, lunch)
	if left := ids(`select id from messages where thread_root = $1 or id = any($2)`, lunch, []int64{usual, closed, mine, then, apart}); len(left) != 0 {
		t.Errorf("%d answers outlived the message they hung under", len(left))
	}
}
