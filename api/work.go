package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/textproto"
	"strconv"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/jobs"
	"piazza/sealed"
)

// What is done after the request that causes it - a letter, a push to a
// closed browser, a post to an outgoing webhook, the card under a link - is
// a row in the jobs table (package jobs) before it is anything else. A
// relay that is down, a push service that answers 503, an address that
// times out: each is tried again later, each time later than the last,
// and a restart loses none of it. What fails every time is kept, dead,
// with what went wrong, for an instance admin to retry or throw away.

// the kinds, and how each is done: how many at once, how many times, and
// how long between them. A letter can wait an hour for a relay to come
// back; a push about a message is worth little after ten minutes of trying
var workKinds = []jobs.Kind{
	{Name: "mail", Workers: 2, Attempts: 8, Backoff: time.Minute, MaxBackoff: time.Hour, Timeout: time.Minute, Run: runMail},
	{Name: "push", Workers: 8, Attempts: 5, Backoff: 30 * time.Second, MaxBackoff: 10 * time.Minute, Timeout: 30 * time.Second, Run: runPush},
	{Name: "webhook", Workers: 8, Attempts: 10, Backoff: 5 * time.Second, MaxBackoff: time.Hour, Timeout: 30 * time.Second, Run: runWebhook},
	{Name: "preview", Workers: 8, Attempts: 3, Backoff: 30 * time.Second, MaxBackoff: 5 * time.Minute, Timeout: 30 * time.Second, Run: runPreview},
	// one picture at a time: decoding a large one takes a few hundred
	// megabytes for a moment, and a small server has no more to give
	{Name: "thumb", Workers: 1, Attempts: 4, Backoff: 30 * time.Second, MaxBackoff: 10 * time.Minute, Timeout: 2 * time.Minute, Run: runThumb},
	// one file at a time too: a pdf is read whole into memory, 32 MB at
	// most, and its reading stops itself after thirty seconds
	{Name: "words", Workers: 1, Attempts: 3, Backoff: time.Minute, MaxBackoff: 30 * time.Minute, Timeout: time.Minute, Run: runWords},
}

var work *jobs.Queue

// StartWork is called once the database is open: whatever an earlier run
// left undone is taken up first.
func StartWork() {
	work = jobs.New(db.DB)
	for _, k := range workKinds {
		work.Register(k)
	}
	work.Start()
	// the pictures that came before their copies did
	go backfillThumbs()
	// the files whose words were not read yet, or forgotten with FILE_SEARCH off
	go startWords()
}

// StopWork is called once the server has stopped taking requests: what is
// running is given until ctx is done to finish, and what has not is put
// back for the next start.
func StopWork(ctx context.Context) {
	if work != nil {
		work.Stop(ctx)
	}
}

// wakeWork is called after a transaction that wrote a job commits: it is
// done now, not at the next look at the table
func wakeWork() {
	if work != nil {
		work.Wake()
	}
}

// enqueue writes a job of a kind, its key begun with the kind, carrying
// what it needs sealed. Written on the database itself, it is woken at
// once; written in a transaction, the caller wakes it after the commit.
func enqueue(ctx context.Context, ex jobs.Execer, kind, key string, payload any) error {
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	key = kind + ":" + key
	box, err := sealed.Seal(sealed.Purpose(sealJob, key), string(raw))
	if err != nil {
		return fmt.Errorf("%s of row %s was not sealed, and not kept: %w", sealJob, key, err)
	}
	if _, err := jobs.Enqueue(ctx, ex, kind, key, box); err != nil {
		return err
	}
	if _, plain := ex.(*sql.DB); plain {
		wakeWork()
	}
	return nil
}

// payloadOf opens what a job carries. One that does not open will not
// open next time either: the key that sealed it is gone
func payloadOf(j jobs.Job, into any) error {
	plain, err := sealed.Open(sealed.Purpose(sealJob, j.Key), j.Payload)
	if err != nil {
		return jobs.Permanent(fmt.Errorf("what it carries cannot be opened: %w", err))
	}
	if err := json.Unmarshal([]byte(plain), into); err != nil {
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
	counts, err := jobs.Counts(r.Context(), db.DB)
	var dead []jobs.Dead
	if err == nil {
		dead, err = jobs.DeadJobs(r.Context(), db.DB, adminPage)
	}
	if err != nil {
		log.Printf("admin jobs: %v", err)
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
	found, err := jobs.Retry(r.Context(), db.DB, id)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not retry it")
		return
	}
	if !found {
		fail(w, http.StatusNotFound, "no job given up under that number")
		return
	}
	wakeWork()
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
	found, err := jobs.Discard(r.Context(), db.DB, id)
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
