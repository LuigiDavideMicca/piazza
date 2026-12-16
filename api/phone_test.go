package api

import (
	"context"
	"testing"
	"time"

	"piazza/db"
)

// Against a database, as the sections' tests are:
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run 'MessageKey|NotifyDetail|Waiting|PushSession' -v

func TestMessageKeyIsOneMessage(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()
	ada, bea := w.user("Ada", false), w.user("Bea", false)
	ws := w.id(`insert into workspaces (slug, name) values ($1, 'Keys') returning id`, "keys-"+randomHex(4))
	w.wss = append(w.wss, ws)
	w.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'member')`, ws, ada, bea)
	room := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'general', 'general', 'public') returning id`, ws)
	other := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'news', 'news', 'public') returning id`, ws)
	key := "k_" + randomHex(12)

	take := func(user, channel int64) (int, int64) {
		t.Helper()
		state, said, err := takeMessageKey(ctx, user, channel, key)
		if err != nil {
			t.Fatal(err)
		}
		return state, said
	}
	if state, _ := take(ada, room); state != keyMine {
		t.Fatalf("a new key is its sender's: %d", state)
	}
	// the same key again while the first is being said: not said twice
	if state, _ := take(ada, room); state != keyOnItsWay {
		t.Errorf("a key being used was taken again: %d", state)
	}
	msg := w.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'once') returning id`, room, ada)
	keepMessageKey(ctx, ada, key, msg)
	if state, said := take(ada, room); state != keySaid || said != msg {
		t.Errorf("a key that was said answers with its message: %d %d", state, said)
	}
	// the key says nothing about another room, and is nobody else's
	if state, _ := take(ada, other); state != keyElsewhere {
		t.Errorf("a key of one room was good in another: %d", state)
	}
	if state, _ := take(bea, room); state != keyMine {
		t.Errorf("somebody else's key of the same letters is their own: %d", state)
	}
	// nothing was said after all: the key is given back, and good again
	dropMessageKey(ctx, bea, key)
	if state, _ := take(bea, room); state != keyMine {
		t.Errorf("a key given back was not free: %d", state)
	}
	// a key left empty by a server that stopped is anybody's after a minute
	w.exec(`update message_keys set created_at = now() - interval '2 minutes' where user_id = $1 and key = $2`, bea, key)
	if state, _ := take(bea, room); state != keyMine {
		t.Errorf("a key left empty for two minutes was still held: %d", state)
	}
	// a month on, it is forgotten; a deleted message takes its key with it
	w.exec(`update message_keys set created_at = now() - interval '31 days' where user_id = $1 and key = $2`, bea, key)
	sweepMessageKeys(ctx)
	var n int
	if err := db.DB.QueryRow(`select count(*) from message_keys where key = $1`, key).Scan(&n); err != nil || n != 1 {
		t.Errorf("after the sweep %d keys are left, want ada's: %v", n, err)
	}
	w.exec(`delete from messages where id = $1`, msg)
	if err := db.DB.QueryRow(`select count(*) from message_keys where key = $1`, key).Scan(&n); err != nil || n != 0 {
		t.Errorf("a deleted message left its key: %d %v", n, err)
	}
}

func TestNotifyDetailIsTheLeastOfThree(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()
	ada, bea := w.user("Ada", false), w.user("Bea", false)
	ws := w.id(`insert into workspaces (slug, name) values ($1, 'Detail') returning id`, "detail-"+randomHex(4))
	w.wss = append(w.wss, ws)
	was := instance.notifyDetail
	defer func() { instance.notifyDetail = was }()

	instance.notifyDetail = detailFull
	w.exec(`update users set notify_detail = 'sender' where id = $1`, bea)
	got := detailsFor(ctx, ws, []int64{ada, bea})
	if got[ada] != detailFull || got[bea] != detailSender {
		t.Errorf("each their own: %v", got)
	}
	// the workspace allows less: nobody is told more
	w.exec(`update workspaces set notify_detail = 'hidden' where id = $1`, ws)
	if got := detailsFor(ctx, ws, []int64{ada, bea}); got[ada] != detailHidden || got[bea] != detailHidden {
		t.Errorf("under a workspace that hides: %v", got)
	}
	// the instance allows less than the workspace asks
	w.exec(`update workspaces set notify_detail = 'full' where id = $1`, ws)
	instance.notifyDetail = detailSender
	if got := detailsFor(ctx, ws, []int64{ada, bea}); got[ada] != detailSender || got[bea] != detailSender {
		t.Errorf("under an instance that says who and where: %v", got)
	}
	// somebody who is not there is told the least
	if got := detailFor(ctx, ws, -1); got != detailHidden {
		t.Errorf("nobody: %q", got)
	}
	// the database refuses a word that is not one of the three
	if _, err := db.DB.Exec(`update users set notify_detail = 'loud' where id = $1`, ada); err == nil {
		t.Error("a detail that is not one was kept")
	}
}

func TestWaitingCountsWhatRings(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()
	ada, bea := w.user("Ada", false), w.user("Bea", false)
	ws := w.id(`insert into workspaces (slug, name) values ($1, 'Waiting') returning id`, "wait-"+randomHex(4))
	w.wss = append(w.wss, ws)
	w.exec(`insert into memberships (workspace_id, user_id, role, created_at) values ($1, $2, 'owner', now() - interval '1 hour'), ($1, $3, 'member', now() - interval '1 hour')`, ws, ada, bea)
	room := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'general', 'general', 'public') returning id`, ws)
	dm := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, $2, '', 'dm') returning id`, ws, "dm-"+randomHex(4))
	w.exec(`insert into channel_members (channel_id, user_id) values ($1, $2), ($1, $3)`, dm, ada, bea)

	count := func() int {
		t.Helper()
		n, err := waitingCount(ctx, ada, true)
		if err != nil {
			t.Fatal(err)
		}
		return n
	}
	if n := count(); n != 0 {
		t.Fatalf("nothing was said, and %d wait", n)
	}
	// a line in a room rings nobody; one that names her does; so does one face to face
	w.exec(`insert into messages (channel_id, user_id, body) values ($1, $2, 'morning')`, room, bea)
	if n := count(); n != 0 {
		t.Errorf("a line in a room counted: %d", n)
	}
	named := w.id(`insert into messages (channel_id, user_id, body) values ($1, $2, '@ada look') returning id`, room, bea)
	w.exec(`insert into mentions (message_id, user_id) values ($1, $2)`, named, ada)
	w.exec(`insert into messages (channel_id, user_id, body) values ($1, $2, 'hi'), ($1, $2, 'there')`, dm, bea)
	if n := count(); n != 3 {
		t.Errorf("a mention and two lines face to face: %d", n)
	}
	// a count made a moment ago is good for a note, and a note written resets it
	w.exec(`insert into messages (channel_id, user_id, body) values ($1, $2, 'again')`, dm, bea)
	if n, _ := waitingCount(ctx, ada, false); n != 3 {
		t.Errorf("the count of a moment ago: %d", n)
	}
	waitingKept.noted(ada, WaitingNote{Title: "Bea wrote to you", URL: "/w/x/c/1", At: time.Now()})
	if n, _ := waitingCount(ctx, ada, false); n != 4 {
		t.Errorf("after a note the count is made again: %d", n)
	}
	if got := waitingKept.latest(ada); got == nil || got.URL != "/w/x/c/1" {
		t.Errorf("the latest note: %v", got)
	}
	if got := waitingKept.latest(bea); got != nil {
		t.Errorf("somebody else's latest note: %v", got)
	}
	// read: nothing waits. Her own lines never did
	w.exec(`update channel_members set last_read_at = now() + interval '1 second' where channel_id = $1 and user_id = $2`, dm, ada)
	w.exec(`insert into channel_members (channel_id, user_id, last_read_at) values ($1, $2, now() + interval '1 second')`, room, ada)
	if n := count(); n != 0 {
		t.Errorf("everything read, and %d wait", n)
	}
	waitingKept.forget(ada)
}

// A browser that was signed out is written to no more.
func TestPushSessionEndsWithItsBrowser(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()
	ada := w.user("Ada", false)
	sid, old := "sid-"+randomHex(8), "https://push.example/"+randomHex(8)
	w.exec(`insert into sessions (id, user_id) values ($1, $2)`, sid, ada)
	w.exec(`insert into push_subscriptions (endpoint, user_id, p256dh, auth, session_id) values ($1, $2, 'k', 'a', $3), ($4, $2, 'k', 'a', '')`, old+"/new", ada, sid, old+"/before08")
	open := func() int {
		t.Helper()
		var n int
		if err := db.DB.QueryRowContext(ctx, `select count(*) from push_subscriptions s where s.user_id = $1 and `+pushSessionOpen, ada).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	if n := open(); n != 2 {
		t.Fatalf("a signed-in browser and one from before sessions were named: %d", n)
	}
	w.exec(`update sessions set revoked_at = now() where id = $1`, sid)
	if n := open(); n != 1 {
		t.Errorf("a browser signed out from elsewhere is still written to: %d", n)
	}
	// signing out in the browser itself forgets its subscription, and only its own
	w.exec(`update sessions set revoked_at = null where id = $1`, sid)
	forgetPushOf(ctx, Me{UserID: ada, SID: sid})
	var left string
	if err := db.DB.QueryRowContext(ctx, `select endpoint from push_subscriptions where user_id = $1`, ada).Scan(&left); err != nil || left != old+"/before08" {
		t.Errorf("after signing out: %q %v", left, err)
	}
}
