package api

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/LuigiDavideMicca/borgo"
	"github.com/LuigiDavideMicca/borgo/jobs"

	"piazza/db"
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
		borgo.Log(r).Error("push key", "err", err)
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
	// a browser says where it can be reached when its switch is turned on,
	// and again each time it is opened: an iPhone drops a subscription
	// without a word to anybody, and only asking finds out
	if !throttleUser(w, me.UserID, "push", 120, time.Hour, "that is a lot of browsers") {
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
		borgo.Log(r).Error(fmt.Sprintf("push: a subscription of user %d was not sealed, and not kept", me.UserID), "err", err)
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
		`insert into push_subscriptions (endpoint, user_id, p256dh, auth, origin, session_id) values ($1, $2, $3, $4, $5, $6)
		 on conflict (endpoint) do update set user_id = $2, p256dh = $3, auth = $4, origin = $5, session_id = $6`,
		sub.Endpoint, me.UserID, key, secret, originOf(r), me.SID)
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

// where the browser that is asking reached this server: what it sent as
// its origin, when that is an address a notification can open
func originOf(r *http.Request) string {
	origin := strings.TrimRight(r.Header.Get("Origin"), "/")
	if len(origin) > 300 || !(strings.HasPrefix(origin, "https://") || strings.HasPrefix(origin, "http://")) || strings.ContainsAny(origin[8:], "/?#@ ") {
		return ""
	}
	return origin
}

// forgetPushOf takes back what a browser that is signing out agreed to: it
// is nobody's from now, and nothing about anybody is sent to it
func forgetPushOf(ctx context.Context, me Me) {
	if me.SID == "" {
		return
	}
	if _, err := db.DB.ExecContext(context.WithoutCancel(ctx), `delete from push_subscriptions where user_id = $1 and session_id = $2`, me.UserID, me.SID); err != nil {
		borgo.LogContext(ctx).Error("push: the subscription of a browser signing out was not forgotten", "err", err)
	}
}

// what a closed browser is told
type pushNote struct {
	Title string `json:"title"`
	Body  string `json:"body"`
	URL   string `json:"url"`
	Tag   string `json:"tag"`
	// the language it is written in
	Lang string `json:"lang,omitempty"`
}

// What goes to the push service, sealed: a declarative web push message
// (https://www.w3.org/TR/push-api/#declarative-push-message, and
// https://webkit.org/blog/16535/meet-declarative-web-push/). A browser
// that knows the form - Safari and every browser on an iPhone since iOS
// 18.4 - shows the notification itself and opens `navigate` when it is
// tapped, without waking the service worker: nothing of ours can then fail
// to show it, which on an iPhone costs the subscription the third time
// (docs/phone.md). Every other browser hands the same bytes to
// public/sw.js, which reads them and shows the same thing.
//
// app_badge stands beside notification and not inside it: that is where
// WebKit reads it (NotificationJSONParser.cpp), whatever its own example shows.
type wirePush struct {
	WebPush      int      `json:"web_push"`
	Notification wireNote `json:"notification"`
	AppBadge     *int     `json:"app_badge,omitempty"`
}

type wireNote struct {
	Title    string `json:"title"`
	Body     string `json:"body"`
	Navigate string `json:"navigate"`
	Tag      string `json:"tag,omitempty"`
	Lang     string `json:"lang,omitempty"`
	Silent   bool   `json:"silent"`
}

// a push message is 4 KB at most at every push service, sealed; what is
// said is cut well inside it
const pushBodyMost = 1200

// wireOf is the message for one browser: the note, the whole address it
// opens, and the number for the icon. base is where this server is
// reached; without one the address stays a path, which a service worker
// can open and a declarative reader refuses - it then falls to the worker
func wireOf(n pushNote, base string, badge int) []byte {
	if n.Title == "" {
		n.Title = "piazza"
	}
	if !strings.HasPrefix(n.URL, "/") || strings.HasPrefix(n.URL, "//") {
		n.URL = "/app"
	}
	for len(n.Body) > pushBodyMost {
		cut := []rune(n.Body)
		n.Body = string(cut[:len(cut)*3/4]) + "…"
	}
	out := wirePush{WebPush: 8030, Notification: wireNote{Title: n.Title, Body: n.Body, Navigate: base + n.URL, Tag: n.Tag, Lang: n.Lang}}
	if badge > 0 {
		out.AppBadge = &badge
	}
	raw, _ := json.Marshal(out)
	return raw
}

// / pushAbsent tells the closed browsers of whoever a message was for and
// who is not here: the same people a letter would go to, and sooner.
func pushAbsent(ctx context.Context, c Channel, slug string, msg Message, author Me, to []int64) {
	said := excerpt(msg.Body)
	pushNoteTo(ctx, db.DB, c.WorkspaceID, c.ID, to, "message:"+itoa(msg.ID), func(code, detail string) pushNote {
		title, body := messageNote(code, detail, author.DisplayName, c.Name, c.Kind == "dm", said)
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
	jobs.Executor
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}, workspaceID, channelID int64, to []int64, event string, words func(code, detail string) pushNote, life time.Duration) {
	if len(to) == 0 {
		return
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 20*time.Second)
	defer cancel()
	// a room told never to ring does not ring a pocket either
	// nor does a browser that was signed out since it agreed; and what the
	// note says is the least of what its reader, the workspace and the
	// instance let a notification say
	rows, err := ex.QueryContext(ctx,
		`select s.endpoint, `+tongueOf("u")+`, u.notify_detail,
		        coalesce((select w.notify_detail from workspaces w where w.id = $3), 'full')
		   from push_subscriptions s
		   join users u on u.id = s.user_id and u.suspended_at is null
		   left join channel_members cm on cm.user_id = s.user_id and cm.channel_id = $2
		  where s.user_id = any($1) and coalesce(cm.notify, 'all') <> 'nothing'
		    and `+pushSessionOpen, to, channelID, workspaceID)
	if err != nil {
		borgo.LogContext(ctx).Error("push", "err", err)
		return
	}
	type browser struct{ endpoint, code, detail string }
	var browsers []browser
	for rows.Next() {
		var b browser
		var own, floor string
		if rows.Scan(&b.endpoint, &b.code, &own, &floor) == nil {
			b.detail = strictest(own, floor, instance.notifyDetail)
			browsers = append(browsers, b)
		}
	}
	rows.Close()
	until := time.Now().Add(life)
	notes := map[string]pushNote{}
	for _, b := range browsers {
		endpoint := b.endpoint
		said := b.code + "|" + b.detail
		if _, ok := notes[said]; !ok {
			note := words(b.code, b.detail)
			note.Lang = b.code
			notes[said] = note
		}
		// the browser is named by a hash of its address, which is itself a
		// thing to keep: the key is shown to an admin
		sum := sha256.Sum256([]byte(endpoint))
		if err := enqueue(ctx, ex, "push", event+":"+hex.EncodeToString(sum[:8]), pushJob{Endpoint: endpoint, Note: notes[said], Until: until}); err != nil {
			borgo.LogContext(ctx).Error(fmt.Sprintf("push: a note about %s was not written", event), "err", err)
		}
	}
}

// a subscription whose browser is still signed in: one made before 0.8
// names no session and is written to as it was, until its browser is next
// opened; any other is good while its session is not ended
const pushSessionOpen = `(s.session_id = '' or not exists (
	select 1 from sessions ss where ss.id = s.session_id and ss.revoked_at is not null))`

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
	var userID int64
	var origin string
	var open bool
	err := db.DB.QueryRowContext(ctx,
		`select s.p256dh, s.auth, s.user_id, s.origin, `+pushSessionOpen+`
		   from push_subscriptions s join users u on u.id = s.user_id and u.suspended_at is null
		  where s.endpoint = $1`, p.Endpoint).Scan(&s.P256dh, &s.Auth, &userID, &origin, &open)
	if errors.Is(err, sql.ErrNoRows) {
		// the browser was forgotten, or its person suspended, since
		return nil
	}
	if err != nil {
		return err
	}
	if !open {
		// signed out since the note was written: it is told nothing, and
		// is nobody's browser from now
		_, err := db.DB.ExecContext(ctx, `delete from push_subscriptions where endpoint = $1`, p.Endpoint)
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
	base := instance.publicURL
	if base == "" {
		base = origin
	}
	// the number for the app's icon: what rings for this person and is not
	// read. A count that cannot be made leaves the icon as it is
	badge, err := waitingCount(ctx, userID, false)
	if err != nil {
		borgo.LogContext(ctx).Error(fmt.Sprintf("push: what waits for user %d was not counted", userID), "err", err)
		badge = 0
	}
	err = keys.Send(ctx, pushClient, s, wireOf(p.Note, base, badge), pushSubject(), life)
	if err == nil {
		waitingKept.noted(userID, WaitingNote{Title: p.Note.Title, URL: p.Note.URL, At: time.Now()})
	}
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
