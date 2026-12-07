package jobs

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
)

func TestScrubCutsWhatMayBeASecret(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{`Post "https://hooks.example.com/services/T0001/B0002/abcdefghijklmnopqrstuvwx": dial tcp: refused`,
			`Post "https://hooks.example.com/…": dial tcp: refused`},
		{`Post "https://user:pw@example.com/x?token=s3cret": EOF`, `Post "https://example.com/…": EOF`},
		{`550 5.1.1 <ada.lovelace@example.org>: mailbox unavailable`, `550 5.1.1 <…@example.org>: mailbox unavailable`},
		{`key 0123456789abcdef0123456789abcdef refused`, `key … refused`},
		{`the address answered 503`, `the address answered 503`},
		{"two\n  lines", "two lines"},
	} {
		if got := Scrub(c.in); got != c.want {
			t.Errorf("Scrub(%q) = %q, want %q", c.in, got, c.want)
		}
	}
	if got := Scrub(strings.Repeat("ab ", 400)); len([]rune(got)) != 501 {
		t.Errorf("a long error is not cut: %d", len([]rune(got)))
	}
}

func TestBackoffDoublesWithinItsBounds(t *testing.T) {
	base, max := 10*time.Second, 5*time.Minute
	for attempt, want := range map[int]time.Duration{1: 10 * time.Second, 2: 20 * time.Second, 3: 40 * time.Second, 9: max, 400: max} {
		for range 50 {
			got := Backoff(base, max, attempt)
			if got < want/2 || got > want {
				t.Fatalf("attempt %d waited %v, want between %v and %v", attempt, got, want/2, want)
			}
		}
	}
}

// The queue against a real Postgres, in a schema of its own inside the
// database DATABASE_URL names, made here and dropped at the end. Without a
// database these are skipped.
//
//	DATABASE_URL=postgres://... go test ./jobs
func database(t *testing.T) *sql.DB {
	t.Helper()
	raw := os.Getenv("DATABASE_URL")
	if raw == "" {
		t.Skip("DATABASE_URL is not set: the queue is not run")
	}
	admin, err := sql.Open("pgx", raw)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()
	schema := fmt.Sprintf("jobs_test_%d", time.Now().UnixNano())
	if _, err := admin.Exec(`create schema ` + schema); err != nil {
		t.Skipf("no database to run the queue on: %v", err)
	}
	u, err := url.Parse(raw)
	if err != nil {
		t.Fatal(err)
	}
	query := u.Query()
	query.Set("search_path", schema)
	u.RawQuery = query.Encode()
	pool, err := sql.Open("pgx", u.String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		pool.Close()
		if again, err := sql.Open("pgx", raw); err == nil {
			again.Exec(`drop schema ` + schema + ` cascade`)
			again.Close()
		}
	})
	body, err := os.ReadFile("../db/migrations/0037_jobs.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(string(body)); err != nil {
		t.Fatal(err)
	}
	return pool
}

func quick(db *sql.DB) *Queue {
	q := New(db)
	q.Poll = 20 * time.Millisecond
	q.Reap = 50 * time.Millisecond
	q.Logf = func(string, ...any) {}
	return q
}

func eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for deadline := time.Now().Add(10 * time.Second); time.Now().Before(deadline); time.Sleep(20 * time.Millisecond) {
		if ok() {
			return
		}
	}
	t.Fatalf("%s: not within ten seconds", what)
}

type row struct {
	state, payload, lastError string
	attempts                  int
}

func read(t *testing.T, db *sql.DB, kind, key string) row {
	t.Helper()
	var r row
	err := db.QueryRow(`select state, payload, last_error, attempts from jobs where kind = $1 and key = $2`, kind, key).Scan(&r.state, &r.payload, &r.lastError, &r.attempts)
	if err != nil {
		t.Fatalf("%s %s: %v", kind, key, err)
	}
	return r
}

func TestAJobIsRunOnceAndItsPayloadNotKept(t *testing.T) {
	db := database(t)
	q := quick(db)
	var got sync.Map
	var runs atomic.Int32
	q.Register(Kind{Name: "mail", Workers: 2, Attempts: 3, Run: func(_ context.Context, j Job) error {
		runs.Add(1)
		got.Store(j.Key, j.Payload)
		return nil
	}})
	ctx := context.Background()
	if fresh, err := Enqueue(ctx, db, "mail", "letter-1", "the words"); err != nil || !fresh {
		t.Fatalf("enqueue: %v %v", fresh, err)
	}
	// the same key again is the same job: not written, not run twice
	if fresh, err := Enqueue(ctx, db, "mail", "letter-1", "the words again"); err != nil || fresh {
		t.Fatalf("enqueue twice: %v %v", fresh, err)
	}
	q.Start()
	defer q.Stop(ctx)
	eventually(t, "the job is done", func() bool { return read(t, db, "mail", "letter-1").state == "done" })
	if payload, _ := got.Load("letter-1"); payload != "the words" || runs.Load() != 1 {
		t.Fatalf("ran %d times with %v", runs.Load(), payload)
	}
	if r := read(t, db, "mail", "letter-1"); r.payload != "" || r.attempts != 1 {
		t.Fatalf("done, it keeps %+v", r)
	}
	// and once done, the key is still taken: the event that wrote it, said
	// again, writes nothing
	if fresh, _ := Enqueue(ctx, db, "mail", "letter-1", "late"); fresh {
		t.Fatal("a done job's key was taken again")
	}
	time.Sleep(100 * time.Millisecond)
	if runs.Load() != 1 {
		t.Fatalf("ran %d times", runs.Load())
	}
}

func TestAFailedJobIsTriedAgainLaterUntilItWorks(t *testing.T) {
	db := database(t)
	q := quick(db)
	var tries atomic.Int32
	var at []time.Time
	var mu sync.Mutex
	q.Register(Kind{Name: "webhook", Attempts: 5, Backoff: 200 * time.Millisecond, MaxBackoff: time.Second, Run: func(_ context.Context, j Job) error {
		mu.Lock()
		at = append(at, time.Now())
		mu.Unlock()
		if n := tries.Add(1); int(n) != j.Attempt {
			return Permanent(fmt.Errorf("attempt %d said it was %d", n, j.Attempt))
		}
		if j.Attempt < 3 {
			return errors.New("the address answered 503")
		}
		return nil
	}})
	Enqueue(context.Background(), db, "webhook", "post-1", "{}")
	q.Start()
	defer q.Stop(context.Background())
	eventually(t, "the job is done", func() bool { return read(t, db, "webhook", "post-1").state == "done" })
	if r := read(t, db, "webhook", "post-1"); r.attempts != 3 || tries.Load() != 3 {
		t.Fatalf("done after %d tries, %d counted", tries.Load(), r.attempts)
	}
	mu.Lock()
	defer mu.Unlock()
	// the first retry waits at least half the backoff, the second half of twice it
	if gap := at[1].Sub(at[0]); gap < 100*time.Millisecond {
		t.Errorf("the second try came %v after the first", gap)
	}
	if gap := at[2].Sub(at[1]); gap < 200*time.Millisecond {
		t.Errorf("the third try came %v after the second", gap)
	}
}

func TestAJobThatKeepsFailingDiesWithItsErrorScrubbed(t *testing.T) {
	db := database(t)
	q := quick(db)
	var tries, final atomic.Int32
	q.Register(Kind{Name: "push", Attempts: 3, Backoff: 10 * time.Millisecond, Run: func(_ context.Context, j Job) error {
		tries.Add(1)
		if j.Final {
			final.Add(1)
		}
		return errors.New(`Post "https://push.example.net/send/abcdefghijklmnopqrstuvwxyz0123": the push service answered 500`)
	}})
	q.Register(Kind{Name: "refused", Attempts: 9, Backoff: 10 * time.Millisecond, Run: func(context.Context, Job) error {
		return Permanent(errors.New("the address answered 410"))
	}})
	Enqueue(context.Background(), db, "push", "p", "{}")
	Enqueue(context.Background(), db, "refused", "r", "{}")
	q.Start()
	defer q.Stop(context.Background())
	eventually(t, "the job dies", func() bool { return read(t, db, "push", "p").state == "dead" })
	r := read(t, db, "push", "p")
	if r.attempts != 3 || tries.Load() != 3 || final.Load() != 1 {
		t.Fatalf("dead after %d tries, %d counted, %d said final", tries.Load(), r.attempts, final.Load())
	}
	if r.lastError != `Post "https://push.example.net/…": the push service answered 500` || r.payload == "" {
		t.Fatalf("dead, it keeps %+v", r)
	}
	eventually(t, "a permanent failure dies at once", func() bool { return read(t, db, "refused", "r").state == "dead" })
	if r := read(t, db, "refused", "r"); r.attempts != 1 || r.lastError != "the address answered 410" {
		t.Fatalf("refused: %+v", r)
	}

	// what an admin does with it
	dead, err := DeadJobs(context.Background(), db, 10)
	if err != nil || len(dead) != 2 {
		t.Fatalf("dead jobs: %v %+v", err, dead)
	}
	var push int64
	for _, d := range dead {
		if d.Kind == "push" {
			push = d.ID
		}
	}
	counts, _ := Counts(context.Background(), db)
	if len(counts) != 2 || counts[0].State != "dead" || counts[0].N != 1 {
		t.Fatalf("counts: %+v", counts)
	}
	if ok, err := Retry(context.Background(), db, push); !ok || err != nil {
		t.Fatalf("retry: %v %v", ok, err)
	}
	eventually(t, "retried, it dies again after all its attempts", func() bool {
		return read(t, db, "push", "p").state == "dead" && tries.Load() == 6
	})
	if ok, _ := Retry(context.Background(), db, push+1000); ok {
		t.Fatal("a job nobody has was retried")
	}
	if ok, err := Discard(context.Background(), db, push); !ok || err != nil {
		t.Fatalf("discard: %v %v", ok, err)
	}
	if ok, _ := Discard(context.Background(), db, push); ok {
		t.Fatal("discarded twice")
	}
}

func TestTwoWorkersNeverTakeTheSameJob(t *testing.T) {
	db := database(t)
	ctx := context.Background()
	const n = 300
	for i := range n {
		if _, err := Enqueue(ctx, db, "webhook", fmt.Sprint(i), ""); err != nil {
			t.Fatal(err)
		}
	}
	var runs sync.Map
	var total atomic.Int32
	var by [2]atomic.Int32
	queues := make([]*Queue, 2)
	for w := range queues {
		q := quick(db)
		q.Poll = 5 * time.Millisecond
		q.Register(Kind{Name: "webhook", Workers: 6, Attempts: 1, Run: func(_ context.Context, j Job) error {
			if _, again := runs.LoadOrStore(j.Key, w); again {
				t.Errorf("job %s ran twice", j.Key)
			}
			total.Add(1)
			by[w].Add(1)
			time.Sleep(time.Millisecond)
			return nil
		}})
		queues[w] = q
	}
	for _, q := range queues {
		q.Start()
		defer q.Stop(ctx)
	}
	eventually(t, "every job is done", func() bool {
		var done int
		db.QueryRow(`select count(*) from jobs where state = 'done'`).Scan(&done)
		return done == n
	})
	if total.Load() != n {
		t.Fatalf("%d runs for %d jobs", total.Load(), n)
	}
	if by[0].Load() == 0 || by[1].Load() == 0 {
		t.Logf("one worker took all of it (%d, %d): the test still holds, but proved less", by[0].Load(), by[1].Load())
	}
}

func TestAKindRunsNoMoreAtOnceThanItsWorkers(t *testing.T) {
	db := database(t)
	ctx := context.Background()
	for i := range 20 {
		Enqueue(ctx, db, "preview", fmt.Sprint(i), "")
	}
	var now, most atomic.Int32
	q := quick(db)
	q.Register(Kind{Name: "preview", Workers: 3, Run: func(context.Context, Job) error {
		n := now.Add(1)
		for {
			m := most.Load()
			if n <= m || most.CompareAndSwap(m, n) {
				break
			}
		}
		time.Sleep(20 * time.Millisecond)
		now.Add(-1)
		return nil
	}})
	q.Start()
	defer q.Stop(ctx)
	eventually(t, "every job is done", func() bool {
		var done int
		db.QueryRow(`select count(*) from jobs where state = 'done'`).Scan(&done)
		return done == 20
	})
	if most.Load() != 3 {
		t.Fatalf("%d ran at once, with three workers", most.Load())
	}
}

func TestAStopLetsRunsFinishAndGivesBackTheRest(t *testing.T) {
	db := database(t)
	ctx := context.Background()
	Enqueue(ctx, db, "slow", "finishes", "")
	Enqueue(ctx, db, "stuck", "is-given-back", "")
	started := make(chan string, 2)
	q := quick(db)
	q.Register(Kind{Name: "slow", Attempts: 3, Run: func(context.Context, Job) error {
		started <- "slow"
		time.Sleep(300 * time.Millisecond)
		return nil
	}})
	q.Register(Kind{Name: "stuck", Attempts: 3, Run: func(ctx context.Context, _ Job) error {
		started <- "stuck"
		<-ctx.Done()
		return ctx.Err()
	}})
	q.Start()
	<-started
	<-started
	stop, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()
	q.Stop(stop)
	// the one that could finish did, inside the grace
	if r := read(t, db, "slow", "finishes"); r.state != "done" {
		t.Fatalf("the slow one: %+v", r)
	}
	// the one that could not is back in the queue, its run not counted
	if r := read(t, db, "stuck", "is-given-back"); r.state != "ready" || r.attempts != 0 {
		t.Fatalf("the stuck one: %+v", r)
	}

	// the next process runs it
	var ran atomic.Bool
	next := quick(db)
	next.Register(Kind{Name: "stuck", Attempts: 3, Run: func(context.Context, Job) error { ran.Store(true); return nil }})
	next.Register(Kind{Name: "slow", Run: func(context.Context, Job) error { t.Error("a done job ran again"); return nil }})
	next.Start()
	defer next.Stop(ctx)
	eventually(t, "the next process runs it", func() bool { return read(t, db, "stuck", "is-given-back").state == "done" })
	if r := read(t, db, "stuck", "is-given-back"); !ran.Load() || r.attempts != 1 {
		t.Fatalf("after: %+v", r)
	}
}

// A process killed without a stop leaves its jobs running, held until a
// time: when that time is past, the next process takes them, and the run
// that never finished counts.
func TestWhatADeadProcessHeldIsTakenWhenItsHoldRunsOut(t *testing.T) {
	db := database(t)
	ctx := context.Background()
	_, err := db.Exec(`insert into jobs (kind, key, state, attempts, claim, locked_until) values
		('mail', 'held', 'running', 1, 'gone', now() - interval '1 second'),
		('mail', 'last', 'running', 2, 'gone', now() - interval '1 second'),
		('mail', 'still-held', 'running', 1, 'other', now() + interval '1 hour')`)
	if err != nil {
		t.Fatal(err)
	}
	var ran sync.Map
	q := quick(db)
	q.Register(Kind{Name: "mail", Attempts: 2, Run: func(_ context.Context, j Job) error { ran.Store(j.Key, j.Attempt); return nil }})
	q.Start()
	defer q.Stop(ctx)
	eventually(t, "the held job runs", func() bool { return read(t, db, "mail", "held").state == "done" })
	if attempt, _ := ran.Load("held"); attempt != 2 {
		t.Fatalf("run as attempt %v", attempt)
	}
	if r := read(t, db, "mail", "last"); r.state != "dead" || !strings.Contains(r.lastError, "stopped before it finished") {
		t.Fatalf("the one on its last attempt: %+v", r)
	}
	if r := read(t, db, "mail", "still-held"); r.state != "running" {
		t.Fatalf("a job another process holds was taken: %+v", r)
	}
	if _, ok := ran.Load("still-held"); ok {
		t.Fatal("a job another process holds ran")
	}
}

func TestAPanicIsAFailure(t *testing.T) {
	db := database(t)
	q := quick(db)
	q.Register(Kind{Name: "mail", Attempts: 1, Run: func(context.Context, Job) error { panic("boom") }})
	Enqueue(context.Background(), db, "mail", "x", "")
	q.Start()
	defer q.Stop(context.Background())
	eventually(t, "it dies", func() bool { return read(t, db, "mail", "x").state == "dead" })
	if r := read(t, db, "mail", "x"); r.lastError != "it panicked: boom" {
		t.Fatalf("%+v", r)
	}
}

func TestOldJobsAreSwept(t *testing.T) {
	db := database(t)
	_, err := db.Exec(`insert into jobs (kind, key, state, finished_at) values
		('mail', 'old-done', 'done', now() - interval '8 days'),
		('mail', 'new-done', 'done', now() - interval '1 day'),
		('mail', 'old-dead', 'dead', now() - interval '31 days'),
		('mail', 'new-dead', 'dead', now() - interval '29 days')`)
	if err != nil {
		t.Fatal(err)
	}
	q := quick(db)
	q.Register(Kind{Name: "mail", Run: func(context.Context, Job) error { return nil }})
	q.Start()
	defer q.Stop(context.Background())
	eventually(t, "the old ones go", func() bool {
		var keys string
		db.QueryRow(`select string_agg(key, ',' order by key) from jobs`).Scan(&keys)
		return keys == "new-dead,new-done"
	})
}
