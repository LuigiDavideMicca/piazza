package api

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"sync"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/jobs"
	"piazza/linkpreview"
	"piazza/sealed"
	"piazza/webpush"
)

// Reaching somebody whose tab is closed. A browser that agreed is sent a
// few words through its maker's push service - encrypted for that browser
// alone, so the service carries what it cannot read - when its person is
// named or written to and is not here to see it.

const maxSubscriptions = 10

var pushKeys struct {
	once sync.Once
	keys *webpush.Keys
	err  error
}

// the key is made the first time it is asked for and kept, sealed: a
// browser subscribes to a key, and one that changed would strand every
// browser. One that does not open is an error and not a reason to make
// another: the next start with the right DATA_KEY finds it as it was
func pushIdentity(ctx context.Context) (*webpush.Keys, error) {
	pushKeys.once.Do(func() {
		purpose := sealed.Purpose(sealInstance, "vapid")
		var kept string
		err := db.DB.QueryRowContext(ctx, `select value from instance_secrets where name = 'vapid'`).Scan(&kept)
		if errors.Is(err, sql.ErrNoRows) {
			fresh, err := webpush.NewKeys()
			if err != nil {
				pushKeys.err = err
				return
			}
			box, err := sealed.Seal(purpose, fresh.Export())
			if err != nil {
				pushKeys.err = fmt.Errorf("%s of row vapid was not sealed, and not kept: %w", sealInstance, err)
				return
			}
			// two instances starting together: one key wins, both read it back
			if _, err := db.DB.ExecContext(ctx,
				`insert into instance_secrets (name, value) values ('vapid', $1) on conflict (name) do nothing`, box); err != nil {
				pushKeys.err = err
				return
			}
			err = db.DB.QueryRowContext(ctx, `select value from instance_secrets where name = 'vapid'`).Scan(&kept)
			if err != nil {
				pushKeys.err = err
				return
			}
		} else if err != nil {
			pushKeys.err = err
			return
		}
		exported, err := sealed.Open(purpose, kept)
		if err != nil {
			pushKeys.err = fmt.Errorf("%s of row vapid cannot be opened: %w", sealInstance, err)
			return
		}
		pushKeys.keys, pushKeys.err = webpush.ParseKeys(exported)
	})
	return pushKeys.keys, pushKeys.err
}

// who the push service may write to about this server
func pushSubject() string {
	if instance.operatorEmail != "" {
		return "mailto:" + instance.operatorEmail
	}
	if instance.publicURL != "" {
		return instance.publicURL
	}
	return "mailto:postmaster@localhost"
}

// only where a browser's maker runs a push service: the public internet
var pushClient = (&linkpreview.Fetcher{Timeout: 8 * time.Second}).Client()

type PushKey struct {
	Key string `json:"key"`
}

type PushSubscription struct {
	Endpoint string `json:"endpoint"`
	Keys     struct {
		P256dh string `json:"p256dh"`
		Auth   string `json:"auth"`
	} `json:"keys"`
}

type PushGone struct {
	Endpoint string `json:"endpoint"`
}

//borgo:route GET /api/push/key
func readPushKey(w http.ResponseWriter, r *http.Request) {
	if _, ok := borgo.GetSession[Me](r); !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	keys, err := pushIdentity(r.Context())
	if err != nil {
		log.Printf("push key: %v", err)
		fail(w, http.StatusInternalServerError, "this server cannot reach closed browsers right now")
		return
	}
	borgo.JSON(w, http.StatusOK, PushKey{Key: keys.Public})
}

//borgo:route POST /api/push/subscriptions
func subscribePush(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	if !throttleUser(w, me.UserID, "push", 30, time.Hour, "that is a lot of browsers") {
		return
	}
	in, err := borgo.Bind[PushSubscription](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	sub := webpush.Subscription{Endpoint: in.Endpoint, P256dh: in.Keys.P256dh, Auth: in.Keys.Auth}
	if err := sub.Usable(); err != nil {
		failField(w, http.StatusBadRequest, "endpoint", "that is not a subscription a browser makes")
		return
	}
	// what the browser gave to be written to with is kept sealed, for the
	// address it came with
	key, err := sealed.Seal(sealed.Purpose(sealPushKey, sub.Endpoint), sub.P256dh)
	var secret string
	if err == nil {
		secret, err = sealed.Seal(sealed.Purpose(sealPushAuth, sub.Endpoint), sub.Auth)
	}
	if err != nil {
		log.Printf("push: a subscription of user %d was not sealed, and not kept: %v", me.UserID, err)
		fail(w, http.StatusInternalServerError, "could not keep the subscription")
		return
	}
	// the browser is its person's: one that signs in as somebody else is
	// theirs from then on. Ten for one person, the oldest giving way
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not keep the subscription")
		return
	}
	defer tx.Rollback()
	_, err = tx.ExecContext(r.Context(),
		`insert into push_subscriptions (endpoint, user_id, p256dh, auth) values ($1, $2, $3, $4)
		 on conflict (endpoint) do update set user_id = $2, p256dh = $3, auth = $4`, sub.Endpoint, me.UserID, key, secret)
	if err == nil {
		_, err = tx.ExecContext(r.Context(),
			`delete from push_subscriptions where user_id = $1 and endpoint not in (
			   select endpoint from push_subscriptions where user_id = $1 order by created_at desc limit $2)`, me.UserID, maxSubscriptions)
	}
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, "could not keep the subscription")
		return
	}
	borgo.JSON(w, http.StatusCreated, Done{OK: true})
}

//borgo:route DELETE /api/push/subscriptions
func unsubscribePush(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	in, err := borgo.Bind[PushGone](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if _, err := db.DB.ExecContext(r.Context(), `delete from push_subscriptions where endpoint = $1 and user_id = $2`, in.Endpoint, me.UserID); err != nil {
		fail(w, http.StatusInternalServerError, "could not forget the subscription")
		return
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// what a closed browser is told
type pushNote struct {
	Title string `json:"title"`
	Body  string `json:"body"`
	URL   string `json:"url"`
	Tag   string `json:"tag"`
}

// / pushAbsent tells the closed browsers of whoever a message was for and
// who is not here: the same people a letter would go to, and sooner.
func pushAbsent(ctx context.Context, c Channel, slug string, msg Message, author Me, to []int64) {
	said := excerpt(msg.Body)
	pushNoteTo(ctx, db.DB, c.ID, to, "message:"+itoa(msg.ID), func(code string) pushNote {
		title, body := messageNote(code, author.DisplayName, c.Name, c.Kind == "dm", said)
		return pushNote{Title: title, Body: body, URL: "/w/" + slug + "/c/" + itoa(c.ID) + "#m-" + itoa(msg.ID), Tag: "piazza-" + itoa(c.ID)}
	}, 12*time.Hour)
	wakeWork()
}

// pushNoteTo writes a job for each closed browser of these people, to be
// sent a few words about a room (0 for none: a reminder is about no room),
// written by words in each one's language.
// event names what it is about, so that the same event is one push to a
// browser however often it is written. The push service keeps a note for
// a browser that is off for as long as life says: half a day for a
// message, a minute for a call that is ringing now; and a note not sent by
// then is not sent at all. Written in a transaction, the caller wakes the
// queue after the commit.
func pushNoteTo(ctx context.Context, ex interface {
	jobs.Execer
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}, channelID int64, to []int64, event string, words func(code string) pushNote, life time.Duration) {
	if len(to) == 0 {
		return
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 20*time.Second)
	defer cancel()
	// a room told never to ring does not ring a pocket either
	rows, err := ex.QueryContext(ctx,
		`select s.endpoint, `+tongueOf("u")+`
		   from push_subscriptions s
		   join users u on u.id = s.user_id and u.suspended_at is null
		   left join channel_members cm on cm.user_id = s.user_id and cm.channel_id = $2
		  where s.user_id = any($1) and coalesce(cm.notify, 'all') <> 'nothing'`, to, channelID)
	if err != nil {
		log.Printf("push: %v", err)
		return
	}
	type browser struct{ endpoint, code string }
	var browsers []browser
	for rows.Next() {
		var b browser
		if rows.Scan(&b.endpoint, &b.code) == nil {
			browsers = append(browsers, b)
		}
	}
	rows.Close()
	until := time.Now().Add(life)
	notes := map[string]pushNote{}
	for _, b := range browsers {
		endpoint := b.endpoint
		if _, ok := notes[b.code]; !ok {
			notes[b.code] = words(b.code)
		}
		// the browser is named by a hash of its address, which is itself a
		// thing to keep: the key is shown to an admin
		sum := sha256.Sum256([]byte(endpoint))
		if err := enqueue(ctx, ex, "push", event+":"+hex.EncodeToString(sum[:8]), pushJob{Endpoint: endpoint, Note: notes[b.code], Until: until}); err != nil {
			log.Printf("push: a note about %s was not written: %v", event, err)
		}
	}
}

type pushJob struct {
	Endpoint string    `json:"endpoint"`
	Note     pushNote  `json:"note"`
	Until    time.Time `json:"until"`
}

func runPush(ctx context.Context, j jobs.Job) error {
	var p pushJob
	if err := payloadOf(j, &p); err != nil {
		return err
	}
	// what was worth saying for a minute is not said after it
	life := time.Until(p.Until)
	if life < time.Second {
		return nil
	}
	s := webpush.Subscription{Endpoint: p.Endpoint}
	err := db.DB.QueryRowContext(ctx,
		`select s.p256dh, s.auth from push_subscriptions s join users u on u.id = s.user_id and u.suspended_at is null
		  where s.endpoint = $1`, p.Endpoint).Scan(&s.P256dh, &s.Auth)
	if errors.Is(err, sql.ErrNoRows) {
		// the browser was forgotten, or its person suspended, since
		return nil
	}
	if err != nil {
		return err
	}
	// a subscription that does not open is written to by nobody, and kept:
	// it is the key that is missing, not the browser
	var opened, ok bool
	if s.P256dh, opened = openOr(sealPushKey, s.Endpoint, endpointName(s.Endpoint), s.P256dh); opened {
		s.Auth, ok = openOr(sealPushAuth, s.Endpoint, endpointName(s.Endpoint), s.Auth)
	}
	if !ok {
		return nil
	}
	keys, err := pushIdentity(ctx)
	if err != nil {
		return err
	}
	note, _ := json.Marshal(p.Note)
	err = keys.Send(ctx, pushClient, s, note, pushSubject(), life)
	if errors.Is(err, webpush.ErrGone) {
		// the browser unsubscribed, or was reset: it is nobody's now
		if _, err := db.DB.ExecContext(ctx, `delete from push_subscriptions where endpoint = $1`, s.Endpoint); err != nil {
			return err
		}
		return nil
	}
	// a push service that will never take it, or an address this server
	// does not reach out to
	var status *webpush.StatusError
	if errors.As(err, &status) && status.Lasting() || errors.Is(err, linkpreview.ErrRefused) {
		return jobs.Permanent(err)
	}
	return err
}
