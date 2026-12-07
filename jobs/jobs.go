// Package jobs is work that is done after the request that caused it, kept
// in Postgres until it is: a letter, a push, a post to somebody's address.
// No other server is needed for it. A job is a row; a worker claims rows
// with FOR UPDATE SKIP LOCKED, so two processes on one database never take
// the same one; one that fails is tried again later, each time later than
// the last, and after the last try it is dead, with what went wrong kept for
// an admin to read.
//
// A job is written with the change that causes it where the caller can, in
// the same transaction: the message and the post about it are both kept or
// neither is. Its key makes it the only one of its kind: writing it twice
// writes it once.
package jobs

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"math"
	mrand "math/rand/v2"
	"sort"
	"sync"
	"time"
)

// Kind is one kind of work and how it is done.
type Kind struct {
	Name string
	// how many of this kind run at once in this process
	Workers int
	// runs before it is dead, the first included
	Attempts int
	// the wait before the second run; each after doubles it, up to MaxBackoff
	Backoff    time.Duration
	MaxBackoff time.Duration
	// how long one run may take before its context is done
	Timeout time.Duration
	Run     func(ctx context.Context, j Job) error
}

// Job is what a run is given.
type Job struct {
	ID      int64
	Kind    string
	Key     string
	Payload string
	// this run's number, from 1
	Attempt int
	// no run comes after this one if it fails
	Final bool
}

type permanent struct{ err error }

func (p permanent) Error() string { return p.err.Error() }
func (p permanent) Unwrap() error { return p.err }

// Permanent says that trying again would fail the same way: the job is
// dead at once, with this error.
func Permanent(err error) error {
	if err == nil {
		return nil
	}
	return permanent{err}
}

// IsPermanent says whether a run's error was marked Permanent.
func IsPermanent(err error) bool {
	var p permanent
	return errors.As(err, &p)
}

// Execer is a database or a transaction: a job written in a transaction
// is there when the transaction is, and not otherwise.
type Execer interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
}

// Enqueue writes a job, to be done as soon as a worker is free. A key
// already written, of whatever kind, is not written again, and false says
// so: keys are unique across kinds, and begin with the kind by custom.
func Enqueue(ctx context.Context, ex Execer, kind, key, payload string) (bool, error) {
	res, err := ex.ExecContext(ctx,
		`insert into jobs (kind, key, payload) values ($1, $2, $3) on conflict (key) do nothing`, kind, key, payload)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n == 1, nil
}

// Queue runs the kinds registered with it.
type Queue struct {
	db *sql.DB
	// how often the table is looked at when nothing woke the queue
	Poll time.Duration
	// how often what a dead worker held is let go, and old rows swept
	Reap time.Duration
	// how long a finished job is kept, its key with it: a retry of the same
	// event in that time is still the same job
	KeepDone time.Duration
	// how long a dead one is kept for an admin to read, retry or discard
	KeepDead time.Duration
	// said when a job dies; the log by default
	Logf func(format string, args ...any)

	kinds map[string]*worker
	wake  chan struct{}

	mu       sync.Mutex
	started  bool
	stopping bool
	// what this process is running now, by job
	running map[int64]*run
	// done once the loop has stopped claiming
	loop     chan struct{}
	stopLoop context.CancelFunc
	// the context every run's is made from: cancelled when the grace is over
	runs       context.Context
	cancelRuns context.CancelFunc
	wg         sync.WaitGroup
}

type worker struct {
	Kind
	busy int
}

type run struct {
	claim  string
	cancel context.CancelFunc
}

// New is a queue on this database, with nothing registered yet.
func New(db *sql.DB) *Queue {
	return &Queue{
		db: db, Poll: time.Second, Reap: time.Minute,
		KeepDone: 7 * 24 * time.Hour, KeepDead: 30 * 24 * time.Hour,
		Logf:  log.Printf,
		kinds: map[string]*worker{}, wake: make(chan struct{}, 1), running: map[int64]*run{},
	}
}

// Register adds a kind; before Start.
func (q *Queue) Register(k Kind) {
	if k.Name == "" || k.Run == nil {
		panic("jobs: a kind needs a name and a run")
	}
	if k.Workers < 1 {
		k.Workers = 1
	}
	if k.Attempts < 1 {
		k.Attempts = 1
	}
	if k.Backoff <= 0 {
		k.Backoff = 10 * time.Second
	}
	if k.MaxBackoff < k.Backoff {
		k.MaxBackoff = k.Backoff
	}
	if k.Timeout <= 0 {
		k.Timeout = time.Minute
	}
	q.mu.Lock()
	defer q.mu.Unlock()
	if q.started {
		panic("jobs: Register after Start")
	}
	q.kinds[k.Name] = &worker{Kind: k}
}

// Wake has the queue look for work now instead of at its next poll: after
// a transaction that wrote a job commits, it is picked up at once.
func (q *Queue) Wake() {
	select {
	case q.wake <- struct{}{}:
	default:
	}
}

// Start begins claiming and running jobs, until Stop.
func (q *Queue) Start() {
	q.mu.Lock()
	defer q.mu.Unlock()
	if q.started {
		return
	}
	q.started = true
	ctx, cancel := context.WithCancel(context.Background())
	q.stopLoop = cancel
	q.runs, q.cancelRuns = context.WithCancel(context.Background())
	q.loop = make(chan struct{})
	go q.serve(ctx)
}

// Stop claims nothing more and waits, until ctx is done, for what is
// running to finish. What has not finished by then is told to stop, and
// given back to the queue as if it had never been claimed: the next
// process to start runs it, and its attempt is not counted.
func (q *Queue) Stop(ctx context.Context) {
	q.mu.Lock()
	if !q.started || q.stopping {
		q.mu.Unlock()
		return
	}
	q.stopping = true
	q.stopLoop()
	q.mu.Unlock()
	<-q.loop

	finished := make(chan struct{})
	go func() { q.wg.Wait(); close(finished) }()
	select {
	case <-finished:
		return
	case <-ctx.Done():
	}
	q.cancelRuns()
	// a run told to stop returns at once, or is let go regardless: what it
	// held is given back now, and whatever it writes later is refused, the
	// claim being no longer its own
	select {
	case <-finished:
	case <-time.After(2 * time.Second):
	}
	q.mu.Lock()
	left := make(map[int64]string, len(q.running))
	for id, r := range q.running {
		left[id] = r.claim
	}
	q.mu.Unlock()
	for id, claim := range left {
		q.release(id, claim)
	}
}

func (q *Queue) serve(ctx context.Context) {
	defer close(q.loop)
	// what a process that died left running is looked at first: it is due
	q.reap(ctx)
	reaped := time.Now()
	poll := time.NewTicker(q.Poll)
	defer poll.Stop()
	for {
		q.claimDue(ctx)
		if time.Since(reaped) >= q.Reap {
			q.reap(ctx)
			reaped = time.Now()
		}
		select {
		case <-ctx.Done():
			return
		case <-q.wake:
		case <-poll.C:
		}
	}
}

// claimDue takes, for each kind with a free worker, as many due jobs as it
// has free workers. One query says which kinds have anything due, so a
// quiet queue costs one look per poll.
func (q *Queue) claimDue(ctx context.Context) {
	rows, err := q.db.QueryContext(ctx, `select distinct kind from jobs where state = 'ready' and run_at <= now()`)
	if err != nil {
		if ctx.Err() == nil {
			q.Logf("jobs: what is due: %v", err)
		}
		return
	}
	var due []string
	for rows.Next() {
		var kind string
		if rows.Scan(&kind) == nil {
			due = append(due, kind)
		}
	}
	rows.Close()
	sort.Strings(due)
	for _, name := range due {
		q.mu.Lock()
		w := q.kinds[name]
		free := 0
		if w != nil {
			free = w.Workers - w.busy
		}
		q.mu.Unlock()
		if free > 0 {
			q.claim(ctx, w, free)
		}
	}
}

func (q *Queue) claim(ctx context.Context, w *worker, n int) {
	claim := token()
	// the lock outlasts the run's own deadline: a run is stopped by its
	// context well before another process may take the job from it
	hold := w.Timeout + 30*time.Second
	rows, err := q.db.QueryContext(ctx,
		`update jobs j set state = 'running', attempts = j.attempts + 1, claim = $3,
		        locked_until = now() + make_interval(secs => $4), updated_at = now()
		  where j.id in (select id from jobs where state = 'ready' and kind = $1 and run_at <= now()
		                  order by run_at, id limit $2 for update skip locked)
		 returning j.id, j.key, j.payload, j.attempts`, w.Name, n, claim, hold.Seconds())
	if err != nil {
		if ctx.Err() == nil {
			q.Logf("jobs: claim %s: %v", w.Name, err)
		}
		return
	}
	var got []Job
	for rows.Next() {
		j := Job{Kind: w.Name}
		if rows.Scan(&j.ID, &j.Key, &j.Payload, &j.Attempt) == nil {
			j.Final = j.Attempt >= w.Attempts
			got = append(got, j)
		}
	}
	rows.Close()
	for _, j := range got {
		runCtx, cancel := context.WithTimeout(q.runs, w.Timeout)
		q.mu.Lock()
		w.busy++
		q.running[j.ID] = &run{claim: claim, cancel: cancel}
		q.mu.Unlock()
		q.wg.Add(1)
		go q.do(runCtx, cancel, w, j, claim)
	}
}

func (q *Queue) do(ctx context.Context, cancel context.CancelFunc, w *worker, j Job, claim string) {
	defer q.wg.Done()
	defer cancel()
	err := safely(ctx, w.Run, j)
	// a run stopped by the shutdown is given back, not counted: it did not
	// fail, it was not let finish
	stopped := q.runs.Err() != nil
	q.mu.Lock()
	w.busy--
	delete(q.running, j.ID)
	q.mu.Unlock()
	switch {
	case stopped && err != nil:
		q.release(j.ID, claim)
	case err == nil:
		q.finish(j.ID, claim)
	default:
		q.failed(w, j, claim, err)
	}
	// a worker is free: what waits for it need not wait for the next poll
	q.Wake()
}

// safely is a run that panics failing, instead of taking the process down
func safely(ctx context.Context, run func(context.Context, Job) error, j Job) (err error) {
	defer func() {
		if p := recover(); p != nil {
			err = fmt.Errorf("it panicked: %v", p)
		}
	}()
	return run(ctx, j)
}

// what is written when a run ends is written even when the shutdown has
// begun: a context of its own, short
func (q *Queue) write(query string, args ...any) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if _, err := q.db.ExecContext(ctx, query, args...); err != nil {
		q.Logf("jobs: %v", err)
	}
}

func (q *Queue) finish(id int64, claim string) {
	// what it carried is not kept: a letter's link is no use to anybody now
	q.write(`update jobs set state = 'done', payload = '', claim = null, locked_until = null, last_error = '',
	                finished_at = now(), updated_at = now() where id = $1 and claim = $2`, id, claim)
}

func (q *Queue) failed(w *worker, j Job, claim string, err error) {
	said := Scrub(err.Error())
	if j.Final || IsPermanent(err) {
		q.Logf("jobs: %s %d given up at attempt %d: %s", j.Kind, j.ID, j.Attempt, said)
		q.write(`update jobs set state = 'dead', claim = null, locked_until = null, last_error = $3,
		                finished_at = now(), updated_at = now() where id = $1 and claim = $2`, j.ID, claim, said)
		return
	}
	wait := Backoff(w.Backoff, w.MaxBackoff, j.Attempt)
	q.write(`update jobs set state = 'ready', claim = null, locked_until = null, last_error = $3,
	                run_at = now() + make_interval(secs => $4), updated_at = now() where id = $1 and claim = $2`,
		j.ID, claim, said, wait.Seconds())
}

func (q *Queue) release(id int64, claim string) {
	q.write(`update jobs set state = 'ready', attempts = greatest(attempts - 1, 0), claim = null, locked_until = null,
	                run_at = now(), updated_at = now() where id = $1 and claim = $2`, id, claim)
}

// reap gives back what a process that died was running, counting the run
// it did not finish, and sweeps what is old enough to go
func (q *Queue) reap(ctx context.Context) {
	q.mu.Lock()
	kinds := make([]Kind, 0, len(q.kinds))
	for _, w := range q.kinds {
		kinds = append(kinds, w.Kind)
	}
	q.mu.Unlock()
	for _, k := range kinds {
		if _, err := q.db.ExecContext(ctx,
			`update jobs set state = case when attempts >= $2 then 'dead' else 'ready' end,
			        finished_at = case when attempts >= $2 then now() end,
			        last_error = 'the process running it stopped before it finished',
			        claim = null, locked_until = null, run_at = now(), updated_at = now()
			  where kind = $1 and state = 'running' and locked_until < now()`, k.Name, k.Attempts); err != nil && ctx.Err() == nil {
			q.Logf("jobs: reap %s: %v", k.Name, err)
		}
	}
	if _, err := q.db.ExecContext(ctx,
		`delete from jobs where (state = 'done' and finished_at < now() - make_interval(secs => $1))
		                     or (state = 'dead' and finished_at < now() - make_interval(secs => $2))`,
		q.KeepDone.Seconds(), q.KeepDead.Seconds()); err != nil && ctx.Err() == nil {
		q.Logf("jobs: sweep: %v", err)
	}
}

// Backoff is the wait after the given failed attempt: base, doubled for
// each attempt after the first, at most max, and from half of that to all
// of it - so that a thousand jobs that failed together do not all come
// back together.
func Backoff(base, max time.Duration, attempt int) time.Duration {
	if attempt < 1 {
		attempt = 1
	}
	d := float64(base) * math.Pow(2, float64(attempt-1))
	if d > float64(max) || math.IsInf(d, 0) {
		d = float64(max)
	}
	half := d / 2
	return time.Duration(half + mrand.Float64()*half)
}

func token() string {
	b := make([]byte, 12)
	rand.Read(b)
	return hex.EncodeToString(b)
}
