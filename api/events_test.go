package api

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/LuigiDavideMicca/borgo"
)

// Against a database, as the sections' tests are:
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run TokenStream -v

func raw(v any) json.RawMessage {
	b, _ := json.Marshal(v)
	return b
}

// what is copied to a stream, before any database is asked: only what is
// listed, only what the stream wants, and never a wait
func TestTokenStreamTapCopiesOnlyWhatIsListed(t *testing.T) {
	wants, ok := wantedEvents("")
	if !ok || wants["typing"] || wants["presence"] || !wants["message"] || !wants["activity"] || !wants["read-all"] {
		t.Fatalf("the default is every event but the noisy ones: %v", wants)
	}
	if _, ok := wantedEvents("message,voice-signal"); ok {
		t.Fatal("an event the stream never sends is refused, not ignored")
	}
	if _, ok := wantedEvents(" , "); ok {
		t.Fatal("asking for nothing is refused")
	}
	typing, _ := wantedEvents("typing,message")
	quiet := &tokenStream{wants: wants, queue: make(chan said, 2), wake: make(chan struct{}, 1)}
	noisy := &tokenStream{wants: typing, queue: make(chan said, 8), wake: make(chan struct{}, 1)}
	streams.Lock()
	streams.all[quiet], streams.all[noisy] = struct{}{}, struct{}{}
	streams.n.Add(2)
	streams.Unlock()
	defer func() {
		streams.Lock()
		delete(streams.all, quiet)
		delete(streams.all, noisy)
		streams.n.Add(-2)
		streams.Unlock()
	}()

	for _, ev := range []said{
		{"user:1", "voice-signal", raw(map[string]any{"channelId": 1})},
		{"user:1", "voice-ring", raw(map[string]any{"channelId": 1})},
		{"user:1", "draft", raw(map[string]any{"workspace": "w"})},
		{"channel:1", "voice", raw(map[string]any{})},
		{"workspace:1", "presence", raw(map[string]any{})},
		{"elsewhere:1", "message", raw(map[string]any{})},
		{"channel:1", "typing", raw(map[string]any{})},
		{"channel:1", "message", raw(map[string]any{"id": 1})},
		{"channel:1", "message", raw(map[string]any{"id": 2})},
		{"channel:1", "message", raw(map[string]any{"id": 3})},
	} {
		tapStreams(ev.topic, ev.event, ev.data)
	}
	var got []string
	for len(noisy.queue) > 0 {
		ev := <-noisy.queue
		got = append(got, ev.topic+"/"+ev.event)
	}
	if strings.Join(got, " ") != "channel:1/typing channel:1/message channel:1/message channel:1/message" {
		t.Errorf("the stream that asked for typing got %v", got)
	}
	if len(quiet.queue) != 2 || !quiet.missed.Load() {
		t.Errorf("a full stream keeps what it holds and is marked as having missed the rest: %d held, missed %v", len(quiet.queue), quiet.missed.Load())
	}
	if noisy.missed.Load() {
		t.Error("a stream with room missed nothing")
	}
}

// a bus as a test holds one: what is published waits until the test lets it
// come back, and what another process said can be brought in by hand
type heldBus struct {
	published []said
	arrived   func(topic, event string, data json.RawMessage)
}

func (b *heldBus) Publish(topic, event string, data json.RawMessage) error {
	b.published = append(b.published, said{topic, event, data})
	return nil
}

func (b *heldBus) Listen(arrived func(topic, event string, data json.RawMessage)) {
	b.arrived = arrived
}

// With several processes on a bus, a stream hears what is said where the
// bus brings it back - what this process said, once, and what another said,
// which never passed through this process's Push at all.
func TestTokenStreamHearsWhatTheBusBrings(t *testing.T) {
	borgo.Realtime() // the relay Push and Deliver need, as Serve mounts it
	wants, _ := wantedEvents("message")
	s := &tokenStream{wants: wants, queue: make(chan said, 8), wake: make(chan struct{}, 1)}
	streams.Lock()
	streams.all[s] = struct{}{}
	streams.n.Add(1)
	streams.Unlock()
	bus := &heldBus{}
	useBus(bus)
	defer func() {
		useBus(nil)
		streams.Lock()
		delete(streams.all, s)
		streams.n.Add(-1)
		streams.Unlock()
	}()

	if err := borgo.Push("channel:1", "message", map[string]any{"id": 1, "body": "said here"}); err != nil {
		t.Fatal(err)
	}
	if len(bus.published) != 1 {
		t.Fatalf("a Push goes to the bus: %d published", len(bus.published))
	}
	if len(s.queue) != 0 {
		t.Fatal("what is said here is not heard on its way out: the bus brings it back, and it would be heard twice")
	}
	// the bus brings it back, and an event another process said
	for _, ev := range bus.published {
		bus.arrived(ev.topic, ev.event, ev.data)
	}
	bus.arrived("channel:1", "message", raw(map[string]any{"id": 2, "body": "said elsewhere"}))
	var got []string
	for len(s.queue) > 0 {
		ev := <-s.queue
		got = append(got, string(ev.data))
	}
	if len(got) != 2 || !strings.Contains(got[0], "said here") || !strings.Contains(got[1], "said elsewhere") {
		t.Errorf("the stream hears each event once, as the bus brings it: %v", got)
	}

	// and with the bus taken away, a Push is let straight in again
	useBus(nil)
	if err := borgo.Push("channel:1", "message", map[string]any{"id": 3}); err != nil {
		t.Fatal(err)
	}
	if len(s.queue) != 1 || len(bus.published) != 1 {
		t.Errorf("without a bus a Push reaches the stream directly: %d queued, %d on the old bus", len(s.queue), len(bus.published))
	}
}

type streamWorld struct {
	*world
	ws, bot, olga, marco int64
	slug                 string
	general, board, left int64
}

func newStreamWorld(t *testing.T) *streamWorld {
	openForLog(t)
	ctx := context.Background()
	w := &streamWorld{world: &world{t: t, ctx: ctx}}
	w.slug = "stream-" + randomHex(4)
	w.olga, w.marco = w.user("Olga", false), w.user("Marco", false)
	w.ws = w.id(`insert into workspaces (slug, name) values ($1, 'Streams') returning id`, w.slug)
	w.wss = append(w.wss, w.ws)
	w.bot = w.id(`insert into users (email, username, display_name, hash, bot_of) values ($1, $1, 'Deploys', '!', $2) returning id`, "deploys-bot-"+randomHex(3), w.ws)
	w.users = append(w.users, w.bot)
	w.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'member'), ($1, $4, 'member')`, w.ws, w.olga, w.marco, w.bot)
	w.general = w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'general', 'general', 'public') returning id`, w.ws)
	w.left = w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'random', 'random', 'public') returning id`, w.ws)
	w.board = w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'board', 'board', 'private') returning id`, w.ws)
	w.exec(`insert into channel_members (channel_id, user_id) values ($1, $2)`, w.board, w.olga)
	return w
}

// a token's row as withToken would find it; the hash is of a secret nobody holds
func (w *streamWorld) token(user int64, personal bool, scopes string) heldToken {
	hash := tokenHash(newToken())
	var id int64
	if personal {
		id = w.id(`insert into api_tokens (user_id, workspace_id, token_hash, created_by, personal, name, scopes, expires_at)
		           values ($1, $2, $3, $1, true, 'mine', string_to_array($4, ','), now() + interval '30 days') returning id`, user, w.ws, hash, scopes)
	} else {
		id = w.id(`insert into api_tokens (user_id, workspace_id, token_hash, created_by) values ($1, $2, $3, $4) returning id`, user, w.ws, hash, w.olga)
	}
	return heldToken{id: id, workspaceID: w.ws, hash: hash}
}

func (w *streamWorld) message(channel, user int64, body string) int64 {
	return w.id(`insert into messages (channel_id, user_id, body) values ($1, $2, $3) returning id`, channel, user, body)
}

// Every event is asked, as it is about to be written, whether the token's
// account may hold the topic it was said on now: the rooms it is in, the
// threads under them, its workspace, its own topic about this workspace.
func TestTokenStreamSaysOnlyWhatItsAccountReads(t *testing.T) {
	w := newStreamWorld(t)
	defer w.cleanup()
	ctx := w.ctx
	s := &tokenStream{token: w.token(w.bot, false, ""), userID: w.bot, slug: w.slug}
	m, alive := streamMember(ctx, s)
	if !alive || m.UserID != w.bot || m.Role != RoleMember {
		t.Fatalf("a bot's token opens its membership: %+v %v", m, alive)
	}
	w.exec(`insert into channel_left (channel_id, user_id) values ($1, $2)`, w.left, w.bot)
	root := w.message(w.board, w.olga, "the numbers")
	open := w.message(w.general, w.olga, "hello")
	other := w.id(`insert into workspaces (slug, name) values ($1, 'Other') returning id`, "other-"+randomHex(4))
	w.wss = append(w.wss, other)
	elsewhere := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'general', 'general', 'public') returning id`, other)

	for _, c := range []struct {
		why   string
		ev    said
		heard bool
	}{
		{"a public room it is in", said{topicOf("channel:", w.general), "message", raw(map[string]any{"id": open})}, true},
		{"a private room it was not let into", said{topicOf("channel:", w.board), "message", raw(map[string]any{"id": root})}, false},
		{"a public room it left", said{topicOf("channel:", w.left), "message", raw(map[string]any{"id": 1})}, false},
		{"a room of another workspace", said{topicOf("channel:", elsewhere), "message", raw(map[string]any{"id": 1})}, false},
		{"a thread under a private room", said{topicOf("thread:", root), "message", raw(map[string]any{"id": root + 1000})}, false},
		{"a thread under a room it is in", said{topicOf("thread:", open), "message", raw(map[string]any{"id": open + 1000})}, true},
		{"the room's own message again, on its thread", said{topicOf("thread:", open), "message-edited", raw(map[string]any{"id": open})}, false},
		{"its workspace", said{topicOf("workspace:", w.ws), "changed", raw(Changed{Workspace: w.slug})}, true},
		{"another workspace", said{topicOf("workspace:", other), "changed", raw(Changed{Workspace: "x"})}, false},
		{"somebody else's own topic", said{topicOf("user:", w.marco), "activity", raw(Activity{Workspace: w.slug, ChannelID: w.general})}, false},
		{"its own, of a room it is in", said{topicOf("user:", w.bot), "activity", raw(Activity{Workspace: w.slug, ChannelID: w.general})}, true},
		{"its own, of a private room it is not in", said{topicOf("user:", w.bot), "activity", raw(Activity{Workspace: w.slug, ChannelID: w.board})}, false},
		{"its own, of another workspace", said{topicOf("user:", w.bot), "thread-read", raw(ThreadRead{Workspace: "other"})}, false},
		{"its own, naming no workspace and no room", said{topicOf("user:", w.bot), "reminder", raw(map[string]any{"note": "x"})}, false},
		{"its own, a room read", said{topicOf("user:", w.bot), "read", raw(ReadMark{ChannelID: w.general})}, true},
		{"its own, a room of no number", said{topicOf("user:", w.bot), "read", raw(ReadMark{})}, false},
		{"its own, every room of this workspace read", said{topicOf("user:", w.bot), "read-all", raw(ReadAll{Workspace: w.slug})}, true},
		{"its own, every room of another workspace read", said{topicOf("user:", w.bot), "read-all", raw(ReadAll{Workspace: "other"})}, false},
		{"a topic of no number", said{"channel:x", "message", raw(map[string]any{})}, false},
	} {
		if got := streamMay(ctx, s, m, c.ev); got != c.heard {
			t.Errorf("%s: heard %v, want %v", c.why, got, c.heard)
		}
	}

	// let in, it hears the private room; put out again, it does not
	w.exec(`insert into channel_members (channel_id, user_id) values ($1, $2)`, w.board, w.bot)
	ev := said{topicOf("channel:", w.board), "message", raw(map[string]any{"id": root})}
	if !streamMay(ctx, s, m, ev) || !streamMay(ctx, s, m, said{topicOf("thread:", root), "message", raw(map[string]any{"id": root + 1})}) {
		t.Error("let into the private room, it hears it and its threads")
	}
	w.exec(`delete from channel_members where channel_id = $1 and user_id = $2`, w.board, w.bot)
	if streamMay(ctx, s, m, ev) {
		t.Error("put out of the private room, it hears nothing more of it")
	}
}

// A token that opens nothing now ends its stream: withdrawn, cut again, run
// out, its account suspended, out of the workspace, or - a person's - made a
// guest.
func TestTokenStreamEndsWithItsToken(t *testing.T) {
	w := newStreamWorld(t)
	defer w.cleanup()
	ctx := w.ctx
	alive := func(s *tokenStream) bool {
		_, ok := streamMember(ctx, s)
		return ok
	}
	for _, c := range []struct {
		why      string
		personal bool
		do       func(held heldToken)
	}{
		{"cut again", false, func(h heldToken) {
			w.exec(`update api_tokens set token_hash = $1 where id = $2`, tokenHash(newToken()), h.id)
		}},
		{"withdrawn", true, func(h heldToken) { w.exec(`delete from api_tokens where id = $1`, h.id) }},
		{"run out", true, func(h heldToken) {
			w.exec(`update api_tokens set expires_at = now() - interval '1 second' where id = $1`, h.id)
		}},
		{"its person made a guest", true, func(heldToken) {
			w.exec(`update memberships set role = 'guest' where workspace_id = $1 and user_id = $2`, w.ws, w.marco)
		}},
		{"its person suspended", true, func(heldToken) { w.exec(`update users set suspended_at = now() where id = $1`, w.marco) }},
		{"its person out of the workspace", true, func(heldToken) {
			w.exec(`delete from memberships where workspace_id = $1 and user_id = $2`, w.ws, w.marco)
		}},
		{"its person's membership ran out", true, func(heldToken) {
			w.exec(`update memberships set until = now() - interval '1 second' where workspace_id = $1 and user_id = $2`, w.ws, w.marco)
		}},
	} {
		// each case starts from a member in good standing
		w.exec(`update users set suspended_at = null where id = $1`, w.marco)
		w.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')
		        on conflict (workspace_id, user_id) do update set role = 'member', until = null`, w.ws, w.marco)
		user := w.bot
		if c.personal {
			user = w.marco
		}
		s := &tokenStream{token: w.token(user, c.personal, "read"), userID: user, slug: w.slug}
		if !alive(s) {
			t.Fatalf("%s: the token opened nothing before", c.why)
		}
		c.do(s.token)
		if alive(s) {
			t.Errorf("%s: the token still opens its stream", c.why)
		}
	}
	// and a token of another workspace is not this one's
	s := &tokenStream{token: w.token(w.bot, false, ""), userID: w.bot, slug: w.slug}
	s.token.workspaceID = w.ws + 1_000_000
	if alive(s) {
		t.Error("a stream holds its token's own workspace, no other")
	}
}

// The stream itself, as a script reads it: what it is told first, what it
// hears of a room, nothing of a room it was put out of while listening, and
// its end when its token is withdrawn.
func TestTokenStreamAsAScriptHearsIt(t *testing.T) {
	w := newStreamWorld(t)
	defer w.cleanup()
	held := w.token(w.marco, true, "read")
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/w/{workspace}/events", func(rw http.ResponseWriter, r *http.Request) {
		r = borgo.WithSession(r, Me{UserID: w.marco, Username: "marco", Script: true, Personal: true})
		if r.Header.Get("X-No-Token") == "" {
			r = r.WithContext(context.WithValue(r.Context(), heldTokenKey{}, held))
		}
		tokenEvents(rw, r)
	})
	server := httptest.NewServer(mux)
	defer server.Close()
	w.exec(`insert into channel_members (channel_id, user_id) values ($1, $2)`, w.board, w.marco)

	open := func(query string, header ...string) *http.Response {
		req, _ := http.NewRequest("GET", server.URL+"/api/w/"+w.slug+"/events"+query, nil)
		for i := 0; i+1 < len(header); i += 2 {
			req.Header.Set(header[i], header[i+1])
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		return res
	}
	if res := open("", "X-No-Token", "1"); res.StatusCode != http.StatusForbidden {
		t.Errorf("a session that is not a token opens no stream: %d", res.StatusCode)
	}
	if res := open("?events=voice-signal"); res.StatusCode != http.StatusBadRequest {
		t.Errorf("an event the stream never sends is refused: %d", res.StatusCode)
	}

	res := open("")
	if res.StatusCode != 200 || !strings.HasPrefix(res.Header.Get("Content-Type"), "text/event-stream") {
		t.Fatalf("the stream opens: %d %s", res.StatusCode, res.Header.Get("Content-Type"))
	}
	defer res.Body.Close()
	frames := make(chan [2]string, 32)
	go func() {
		defer close(frames)
		sc := bufio.NewScanner(res.Body)
		var event string
		for sc.Scan() {
			line := sc.Text()
			if e, ok := strings.CutPrefix(line, "event: "); ok {
				event = e
			} else if d, ok := strings.CutPrefix(line, "data: "); ok {
				frames <- [2]string{event, d}
			}
		}
	}()
	next := func() [2]string {
		t.Helper()
		select {
		case f, ok := <-frames:
			if !ok {
				t.Fatal("the stream ended")
			}
			return f
		case <-time.After(10 * time.Second):
			t.Fatal("nothing came")
		}
		return [2]string{}
	}
	if f := next(); f[0] != "ready" || !strings.Contains(f[1], `"workspace":"`+w.slug+`"`) {
		t.Fatalf("first it says what it is: %v", f)
	}
	// a third stream for the same token is one too many
	second := open("")
	if third := open(""); third.StatusCode != http.StatusTooManyRequests {
		t.Errorf("a token holds two streams: the third answered %d", third.StatusCode)
	}
	second.Body.Close()

	board, general := topicOf("channel:", w.board), topicOf("channel:", w.general)
	tapStreams(board, "message", raw(map[string]any{"id": 1, "body": "the numbers"}))
	if f := next(); f[0] != "message" || !strings.Contains(f[1], `"topic":"`+board+`"`) || !strings.Contains(f[1], "the numbers") {
		t.Fatalf("it hears a private room its person is in: %v", f)
	}
	// put out of the room while listening: what is said there next is not heard,
	// what is said where it still is, is
	w.exec(`delete from channel_members where channel_id = $1 and user_id = $2`, w.board, w.marco)
	tapStreams(board, "message", raw(map[string]any{"id": 2, "body": "the secret numbers"}))
	tapStreams(general, "message", raw(map[string]any{"id": 3, "body": "lunch"}))
	if f := next(); f[0] != "message" || !strings.Contains(f[1], "lunch") {
		t.Fatalf("after the private room, the next it hears is the public one: %v", f)
	}
	// withdrawn: the next event is not written, and the stream says why it ends
	w.exec(`delete from api_tokens where id = $1`, held.id)
	tapStreams(general, "message", raw(map[string]any{"id": 4, "body": "after"}))
	if f := next(); f[0] != "closed" {
		t.Fatalf("a withdrawn token's stream ends: %v", f)
	}
	for f := range frames {
		t.Errorf("after its end the stream said %v", f)
	}
}

// and a withdrawal that nothing is said after reaches a quiet stream at once:
// recheckStreams is what the routes that withdraw a token call
func TestTokenStreamHearsItsWithdrawalAtOnce(t *testing.T) {
	w := newStreamWorld(t)
	defer w.cleanup()
	held := w.token(w.bot, false, "")
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/w/{workspace}/events", func(rw http.ResponseWriter, r *http.Request) {
		r = borgo.WithSession(r, Me{UserID: w.bot, Username: "deploys", Script: true})
		tokenEvents(rw, r.WithContext(context.WithValue(r.Context(), heldTokenKey{}, held)))
	})
	server := httptest.NewServer(mux)
	defer server.Close()
	res, err := http.Get(server.URL + "/api/w/" + w.slug + "/events")
	if err != nil || res.StatusCode != 200 {
		t.Fatalf("the stream opens: %v", err)
	}
	defer res.Body.Close()
	done := make(chan string, 1)
	go func() {
		sc := bufio.NewScanner(res.Body)
		var last string
		for sc.Scan() {
			if e, ok := strings.CutPrefix(sc.Text(), "event: "); ok {
				last = e
			}
		}
		done <- last
	}()
	time.Sleep(200 * time.Millisecond)
	w.exec(`update api_tokens set token_hash = $1 where id = $2`, tokenHash(newToken()), held.id)
	recheckStreams(w.bot)
	select {
	case last := <-done:
		if last != "closed" {
			t.Errorf("the stream ended on %q, not on closed", last)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("a token cut again left its stream open: the tick is " + strconv.Itoa(int(streamRecheck/time.Second)) + "s away, and this is not it")
	}
}

// two streams for one token, four for one account across its tokens
func TestTokenStreamsAreCountedByTokenAndByAccount(t *testing.T) {
	w := newStreamWorld(t)
	defer w.cleanup()
	held := map[string]heldToken{}
	for _, name := range []string{"a", "b", "c"} {
		held[name] = w.token(w.marco, true, "read")
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/w/{workspace}/events", func(rw http.ResponseWriter, r *http.Request) {
		r = borgo.WithSession(r, Me{UserID: w.marco, Username: "marco", Script: true, Personal: true})
		tokenEvents(rw, r.WithContext(context.WithValue(r.Context(), heldTokenKey{}, held[r.URL.Query().Get("t")])))
	})
	server := httptest.NewServer(mux)
	defer server.Close()
	var bodies []io.Closer
	// closed before the server is, which waits for every stream to end
	defer func() {
		for _, b := range bodies {
			b.Close()
		}
	}()
	open := func(name string) int {
		res, err := http.Get(server.URL + "/api/w/" + w.slug + "/events?t=" + name)
		if err != nil {
			t.Fatal(err)
		}
		bodies = append(bodies, res.Body)
		return res.StatusCode
	}
	for i, c := range []struct {
		token string
		want  int
	}{{"a", 200}, {"a", 200}, {"a", 429}, {"b", 200}, {"b", 200}, {"c", 429}} {
		if got := open(c.token); got != c.want {
			t.Errorf("stream %d, of token %s: %d, want %d", i+1, c.token, got, c.want)
		}
	}
}
