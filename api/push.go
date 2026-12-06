package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"sync"
	"time"

	"github.com/LuigiDavideMicca/borgo"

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

var pushSlots = make(chan struct{}, 8)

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

// pushAbsent tells the closed browsers of whoever a message was for and
// who is not here: the same people a letter would go to, and sooner. It
// returns at once.
func pushAbsent(c Channel, slug string, msg Message, author Me, to []int64) {
	title := author.DisplayName + " in #" + c.Name
	if c.Kind == "dm" {
		title = author.DisplayName + " wrote to you"
	}
	said := excerpt(msg.Body)
	if said == "" {
		said = "(a file)"
	}
	pushNoteTo(c, to, pushNote{Title: title, Body: said, URL: "/w/" + slug + "/c/" + itoa(c.ID) + "#m-" + itoa(msg.ID), Tag: "piazza-" + itoa(c.ID)}, 12*time.Hour)
}

// pushNoteTo sends a few words about a room to the closed browsers of
// these people, and returns at once. The push service keeps them for a
// browser that is off for as long as life says: half a day for a message,
// a minute for a call that is ringing now.
func pushNoteTo(c Channel, to []int64, words pushNote, life time.Duration) {
	if len(to) == 0 {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		// a room told never to ring does not ring a pocket either
		rows, err := db.DB.QueryContext(ctx,
			`select s.endpoint, s.p256dh, s.auth
			   from push_subscriptions s
			   join users u on u.id = s.user_id and u.suspended_at is null
			   left join channel_members cm on cm.user_id = s.user_id and cm.channel_id = $2
			  where s.user_id = any($1) and coalesce(cm.notify, 'all') <> 'nothing'`, to, c.ID)
		if err != nil {
			log.Printf("push: %v", err)
			return
		}
		var subs []webpush.Subscription
		for rows.Next() {
			var s webpush.Subscription
			if rows.Scan(&s.Endpoint, &s.P256dh, &s.Auth) != nil {
				continue
			}
			// a subscription that does not open is written to by nobody,
			// and kept: it is the key that is missing, not the browser
			var opened, ok bool
			if s.P256dh, opened = openOr(sealPushKey, s.Endpoint, endpointName(s.Endpoint), s.P256dh); opened {
				s.Auth, ok = openOr(sealPushAuth, s.Endpoint, endpointName(s.Endpoint), s.Auth)
			}
			if ok {
				subs = append(subs, s)
			}
		}
		rows.Close()
		if len(subs) == 0 {
			return
		}
		keys, err := pushIdentity(ctx)
		if err != nil {
			log.Printf("push: %v", err)
			return
		}
		note, _ := json.Marshal(words)
		for _, sub := range subs {
			select {
			case pushSlots <- struct{}{}:
			case <-ctx.Done():
				return
			}
			err := keys.Send(ctx, pushClient, sub, note, pushSubject(), life)
			<-pushSlots
			if errors.Is(err, webpush.ErrGone) {
				// the browser unsubscribed, or was reset: it is nobody's now
				db.DB.ExecContext(ctx, `delete from push_subscriptions where endpoint = $1`, sub.Endpoint)
			} else if err != nil {
				log.Printf("push: %v", err)
			}
		}
	}()
}
