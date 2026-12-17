package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/textproto"
	"strconv"
	"sync"
	"sync/atomic"
	"time"

	"github.com/LuigiDavideMicca/borgo"
	"github.com/LuigiDavideMicca/borgo/jobs"

	"piazza/db"
	"piazza/sealed"
)

// What is done after the request that causes it - a letter, a push to a
// closed browser, a post to an outgoing webhook, the card under a link - is
// a row in the borgo_jobs table (borgo's package jobs, which began as
// piazza's own) before it is anything else. A
// relay that is down, a push service that answers 503, an address that
// times out: each is tried again later, each time later than the last,
// and a restart loses none of it. What fails every time is kept, dead,
// with what went wrong, for an instance admin to retry or throw away.

// the kinds, and how each is done: how many at once, how many times, and
// how long between them. A letter can wait an hour for a relay to come
// back; a push about a message is worth little after ten minutes of trying
var workKinds []jobs.Kind

// added in an init, as transfer.go adds its own: the kinds name the
// functions that enqueue, which ask for the queue these kinds make
func init() {
	workKinds = append(workKinds, []jobs.Kind{
		{Name: "mail", Concurrency: 2, Attempts: 8, Backoff: time.Minute, MaxBackoff: time.Hour, Timeout: time.Minute, Run: runMail},
		{Name: "push", Concurrency: 8, Attempts: 5, Backoff: 30 * time.Second, MaxBackoff: 10 * time.Minute, Timeout: 30 * time.Second, Run: runPush},
		{Name: "webhook", Concurrency: 8, Attempts: 10, Backoff: 5 * time.Second, MaxBackoff: time.Hour, Timeout: 30 * time.Second, Run: runWebhook},
		{Name: "preview", Concurrency: 8, Attempts: 3, Backoff: 30 * time.Second, MaxBackoff: 5 * time.Minute, Timeout: 30 * time.Second, Run: runPreview},
		// one picture at a time: decoding a large one takes a few hundred
		// megabytes for a moment, and a small server has no more to give
		{Name: "thumb", Concurrency: 1, Attempts: 4, Backoff: 30 * time.Second, MaxBackoff: 10 * time.Minute, Timeout: 2 * time.Minute, Run: runThumb},
		// one file at a time too: a pdf is read whole into memory, 32 MB at
		// most, and its reading stops itself after thirty seconds
		{Name: "words", Concurrency: 1, Attempts: 3, Backoff: time.Minute, MaxBackoff: 30 * time.Minute, Timeout: time.Minute, Run: runWords},
	}...)
}

// the queue, made the first time it is asked for: by then every file's
// init has added its kinds to workKinds, and a job may be written before
// StartWork - a kind is known to the queue from its registration, not from
// its start
var (
	workOnce sync.Once
	work     atomic.Pointer[jobs.Queue]
)

func queue() *jobs.Queue {
	workOnce.Do(func() {
		q := jobs.New(db.DB)
		// what a job carries is sealed with its key, as every secret the
		// database keeps is: a letter holds the link it is about. A payload
		// that does not open is dead at once - the key that sealed it is gone,
		// and it will not open next time either
		q.Seal = func(kind, key, payload string) (string, error) {
			return sealed.Seal(sealed.Purpose(sealJob, key), payload)
		}
		q.Open = func(kind, key, stored string) (string, error) {
			return sealed.Open(sealed.Purpose(sealJob, key), stored)
		}
		for _, k := range workKinds {
			q.Register(countJobs(k))
		}
		work.Store(q)
	})
	return work.Load()
}

// StartWork is called once the database is open: whatever an earlier run
// left undone is taken up first. The queue stops with the server, after
// BORGO_SHUTDOWN_DELAY, and what is running is given BORGO_SHUTDOWN_TIMEOUT
// to finish, as the requests in flight are; what has not is put back for
// the next start
func StartWork() {
	if err := queue().Start(context.Background()); err != nil {
		log.Fatalf("piazza: %v", err)
	}
	// the pictures that came before their copies did
	go backfillThumbs()
	// the files whose words were not read yet, or forgotten with FILE_SEARCH off
	go startWords()
	// what was kept before files were sealed, or sealed with a previous key
	go startSealFiles()
}

// fairLater puts a file's job behind the ones its workspace already has
// waiting, a slot for each: the thumbnails and the words of files are made
// one at a time for the whole server, in the order they are due, and one
// account's hundred files would otherwise come before everybody else's one
// (I12 of the attack round). A workspace with nothing waiting is done at
// once; one with n waiting gets its next in n slots, and whatever another
// workspace sends meanwhile goes in between
func fairLater(ctx context.Context, kind, attachment string, slot time.Duration) {
	_, err := db.DB.ExecContext(ctx,
		`update borgo_jobs j set run_at = now() + make_interval(secs => q.waiting * $3::float8)
		   from (select count(*) as waiting
		           from borgo_jobs o
		           join attachments a on a.id = split_part(o.key, ':', 2)
		           join channels c on c.id = a.channel_id
		          where o.kind = $1 and o.state = 'ready' and o.key <> $1 || ':' || $2
		            and c.workspace_id = (select c2.workspace_id from attachments a2
		                                    join channels c2 on c2.id = a2.channel_id where a2.id = $2)) q
		  where j.kind = $1 and j.key = $1 || ':' || $2 and j.state = 'ready' and q.waiting > 0`,
		kind, attachment, slot.Seconds())
	if err != nil {
		borgo.LogContext(ctx).Error(fmt.Sprintf("%s: %s: in its turn", kind, attachment), "err", err)
	}
}

// wakeWork is called after a transaction that wrote a job commits: it is
// done now, not at the next look at the table. Before anything was written
// there is no queue to wake, and none is made: it is made on the database,
// once that is open
func wakeWork() {
	if q := work.Load(); q != nil {
		q.Wake()
	}
}

// enqueue writes a job of a kind, its key begun with the kind, carrying
// what it needs sealed. Written on the database itself, it is woken at
// once; written in a transaction, the caller wakes it after the commit.
func enqueue(ctx context.Context, ex jobs.Executor, kind, key string, payload any) error {
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	written, err := queue().Enqueue(ctx, ex, kind, kind+":"+key, string(raw))
	if c, ok := jobStats[kind]; ok && written {
		c.enqueued.Inc()
	}
	return err
}

// payloadOf reads what a job carries, opened by the queue before the run
// sees it
func payloadOf(j jobs.Job, into any) error {
	if err := json.Unmarshal([]byte(j.Payload), into); err != nil {
		return jobs.Permanent(fmt.Errorf("what it carries cannot be read: %w", err))
	}
	return nil
}

// ---------------------------------------------------------------------------
// letters

type letterJob struct {
	To      string `json:"to"`
	Subject string `json:"subject"`
	Body    string `json:"body"`
}

func runMail(ctx context.Context, j jobs.Job) error {
	var l letterJob
	if err := payloadOf(j, &l); err != nil {
		return err
	}
	if !mailEnabled() {
		return jobs.Permanent(errors.New("this server sends no mail now: SMTP_HOST, MAIL_FROM or PUBLIC_URL is no longer set"))
	}
	err := outbox.send(ctx, l.To, l.Subject, l.Body, j.Key)
	// a relay that refuses for good says so with a 5xx: the address does not
	// exist, or the relay will not take this letter. Trying again is spam
	var refused *textproto.Error
	if errors.As(err, &refused) && refused.Code >= 500 {
		return jobs.Permanent(err)
	}
	return err
}

// ---------------------------------------------------------------------------
// what an instance admin sees of it

type WorkCount struct {
	Kind  string `json:"kind"`
	State string `json:"state"`
	N     int    `json:"n"`
}

type DeadJob struct {
	ID        int64     `json:"id"`
	Kind      string    `json:"kind"`
	Key       string    `json:"key"`
	Attempts  int       `json:"attempts"`
	LastError string    `json:"lastError"`
	CreatedAt time.Time `json:"createdAt"`
	DiedAt    time.Time `json:"diedAt"`
}

type AdminWork struct {
	Counts []WorkCount `json:"counts"`
	Dead   []DeadJob   `json:"dead"`
}

// The work waiting, running, done and given up, by kind, and what gave up
// with the reason. What a job carries - a letter, a message - is never read
// here: the key names rows by number, and the reason has its addresses cut.
//
//borgo:route GET /api/admin/jobs
func adminJobs(w http.ResponseWriter, r *http.Request) {
	if _, ok := requireAdmin(w, r); !ok {
		return
	}
	counts, err := queue().Counts(r.Context())
	var dead []jobs.Dead
	if err == nil {
		dead, err = queue().Dead(r.Context(), adminPage)
	}
	if err != nil {
		borgo.Log(r).Error("admin jobs", "err", err)
		fail(w, http.StatusInternalServerError, "could not read the work")
		return
	}
	out := AdminWork{Counts: make([]WorkCount, 0, len(counts)), Dead: make([]DeadJob, 0, len(dead))}
	for _, c := range counts {
		out.Counts = append(out.Counts, WorkCount(c))
	}
	for _, d := range dead {
		out.Dead = append(out.Dead, DeadJob(d))
	}
	borgo.JSON(w, http.StatusOK, out)
}

func adminJob(w http.ResponseWriter, r *http.Request) (int64, bool) {
	me, ok := requireAdmin(w, r)
	if !ok {
		return 0, false
	}
	if !throttleUser(w, me.UserID, "admin-jobs", 300, time.Hour, "that is a lot of changes") {
		return 0, false
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		fail(w, http.StatusBadRequest, "job id must be a number")
		return 0, false
	}
	return id, true
}

// a dead job is given all its attempts again, from now
//
//borgo:route POST /api/admin/jobs/{id}/retry
func adminRetryJob(w http.ResponseWriter, r *http.Request) {
	id, ok := adminJob(w, r)
	if !ok {
		return
	}
	found, err := queue().Retry(r.Context(), id)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not retry it")
		return
	}
	if !found {
		fail(w, http.StatusNotFound, "no job given up under that number")
		return
	}
	record(r, "retried", "job "+itoa(id))
	audit(r, Event{Kind: "admin.job-retried", Target: "job " + itoa(id)})
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

//borgo:route DELETE /api/admin/jobs/{id}
func adminDiscardJob(w http.ResponseWriter, r *http.Request) {
	id, ok := adminJob(w, r)
	if !ok {
		return
	}
	found, err := queue().Discard(r.Context(), id)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not throw it away")
		return
	}
	if !found {
		fail(w, http.StatusNotFound, "no job given up under that number")
		return
	}
	record(r, "threw away", "job "+itoa(id))
	audit(r, Event{Kind: "admin.job-discarded", Target: "job " + itoa(id)})
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}
