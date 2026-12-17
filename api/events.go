package api

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

// A bot's ears. A page hears a room on its socket; a script holding a token
// opens GET /api/w/{workspace}/events and hears, as server-sent events, what
// happens in the rooms its account may read: what a page would be told,
// nothing more. docs/integrations.md has the shapes.
//
// It is not the socket, on purpose. /ws asks for an Origin a script does
// not send, reads a cookie and not a token, and decides once, at the
// handshake, what a socket may hear. A token is a key that can be withdrawn
// at any moment, and the rooms of its person change under it, so here every
// event is asked again, as it is about to be written, whether this token
// opens it now: the token's row by its fingerprint (withdrawn, cut again,
// run out, its person suspended, gone from the workspace or made a guest:
// it opens nothing), then the same question CanSubscribe asks of a socket,
// of the room the event belongs to. An event the answer is no to is not
// written, and a token that opens nothing ends its stream. The price is two
// reads of the database for each event and each stream - the token, then
// the room - counted by TestTokenStreamCost; a workspace holds few streams,
// and the rule lives in one place.
//
// What is said reaches the streams where it reaches the sockets: arrive is
// the one door an event comes into this process by, and it copies the event
// to the streams that could want it before giving it to borgo's sockets.
// With one process, every Push goes straight to it through borgo.FanOut.
// With several on a shared bus (useBus), a Push is handed to the bus and
// nothing is delivered where it was said: the bus brings it back to every
// process, the sender among them, and each lets it in by arrive. The copy to
// the streams is made there and only there - made on the way out, a bot whose
// stream is held by another process would hear nothing of what this one
// said, and one held here would hear it twice once the bus brought it back.

const (
	// the streams one token may hold at once: a script and its restart
	streamsPerToken = 2
	// and one account across its tokens: each stream costs the database a
	// few reads for every event of the workspace, and a member with ten
	// tokens of their own is not to make a busy room cost thirty times more
	streamsPerAccount = 4
	// what waits to be written to one stream; past it the stream is told it
	// missed something, and asks the api for what is current
	streamQueue = 256
	// how often a quiet stream asks whether its token still opens anything,
	// and says something to whatever sits between it and its script
	streamRecheck = 25 * time.Second
)

// the events a stream may carry, by the kind of topic they are said on.
// Calls, drafts and what a browser says to another are not here: a token
// makes no call and keeps no draft open, and what is not listed is never
// written to a stream, whatever is pushed tomorrow
var streamable = map[string]map[string]bool{
	"channel":   {"message": true, "message-edited": true, "message-deleted": true, "message-reactions": true, "thread": true, "typing": true},
	"thread":    {"message": true, "message-edited": true, "message-deleted": true, "message-reactions": true},
	"workspace": {"changed": true, "presence": true},
	"user":      {"activity": true, "thread-activity": true, "read": true, "thread-read": true, "read-all": true, "reminder": true, "changed": true},
}

// the noisy ones are sent only to a stream that asks for them by name
var askedOnly = map[string]bool{"typing": true, "presence": true}

// every event name a stream knows, for ?events= and for the reference
func streamEventNames() []string {
	seen := map[string]bool{}
	for _, events := range streamable {
		for e := range events {
			seen[e] = true
		}
	}
	out := make([]string, 0, len(seen))
	for e := range seen {
		out = append(out, e)
	}
	sort.Strings(out)
	return out
}

// StreamEvent is what each event of a stream carries: the topic it was said
// on (channel:<id>, thread:<id of the first message>, workspace:<id>, or
// user:<the token's own account>) and what a page would have been given
type StreamEvent struct {
	Topic string          `json:"topic"`
	Data  json.RawMessage `json:"data"`
}

// StreamOpen is the stream's first event
type StreamOpen struct {
	Workspace string   `json:"workspace"`
	UserID    int64    `json:"userId"`
	Events    []string `json:"events"`
}

// StreamClosed is its last, when the token stopped opening anything
type StreamClosed struct {
	Reason string `json:"reason"`
}

type said struct {
	topic, event string
	data         json.RawMessage
}

// the token a request came with, put beside its session by withToken: the
// session says who; this says with which key, so that a stream can ask
// after it
type heldToken struct {
	id, workspaceID int64
	hash            string
}

type heldTokenKey struct{}

func tokenOf(r *http.Request) (heldToken, bool) {
	t, ok := r.Context().Value(heldTokenKey{}).(heldToken)
	return t, ok
}

type tokenStream struct {
	token  heldToken
	userID int64
	slug   string
	wants  map[string]bool
	queue  chan said
	missed atomic.Bool
	// asked to look at its token now, not at the next tick
	wake chan struct{}
}

var streams = struct {
	sync.Mutex
	all     map[*tokenStream]struct{}
	byToken map[int64]int
	byUser  map[int64]int
	n       atomic.Int64
}{all: map[*tokenStream]struct{}{}, byToken: map[int64]int{}, byUser: map[int64]int{}}

func init() { useBus(nil) }

// arrive lets an event into this process: to the streams that could want
// it, then to the sockets. It is what a bus's listening end calls with every
// event it brings, this process's own among them, and what Push reaches
// directly where there is no bus
func arrive(topic, event string, data json.RawMessage) error {
	tapStreams(topic, event, data)
	// a room's messages go to its sockets a few at a time when it is busy
	// (fanout.go); the streams above had each as it came
	if isRoomTopic(topic) {
		return toRoom(topic, event, data)
	}
	return borgo.Deliver(topic, event, data)
}

// eventBus is what carries events between the processes of one piazza:
// Publish sends one to every process, this one included, and Listen is
// given the function each of them calls with what arrives. borgo chooses no
// bus, and neither does piazza yet: one process is what it runs as. This is
// the shape a bus takes when it comes - Postgres LISTEN/NOTIFY is borgo's
// recipe in docs/more-than-one-instance.md - so that the door it calls is
// already the right one
type eventBus interface {
	Publish(topic, event string, data json.RawMessage) error
	Listen(arrived func(topic, event string, data json.RawMessage))
}

// useBus sets the bus every Push goes through, or with nil takes it away and
// lets each Push straight in by arrive. What a bus brings back is let in by
// arrive too: a stream hears an event said by any process, once
func useBus(bus eventBus) {
	if bus == nil {
		borgo.FanOut(arrive)
		return
	}
	bus.Listen(func(topic, event string, data json.RawMessage) {
		if err := arrive(topic, event, data); err != nil {
			log.Printf("events: %s/%s from the bus was not delivered: %v", topic, event, err)
		}
	})
	borgo.FanOut(bus.Publish)
}

// tapStreams copies an event to every stream that could want it. It runs
// inside every Push, so it decides nothing that needs the database and
// never waits: a stream whose queue is full misses the event and is told so
func tapStreams(topic, event string, data json.RawMessage) {
	if streams.n.Load() == 0 {
		return
	}
	kind, _, _ := strings.Cut(topic, ":")
	if !streamable[kind][event] {
		return
	}
	streams.Lock()
	defer streams.Unlock()
	for s := range streams.all {
		if !s.wants[event] {
			continue
		}
		select {
		case s.queue <- said{topic, event, data}:
		default:
			s.missed.Store(true)
		}
	}
}

// recheckStreams asks the streams of these people to look at their tokens
// now; with none named, every stream. Called where recheckSockets is, and
// where a token is withdrawn or cut again: what each stream writes is asked
// event by event anyway, and this is so that a token that opens nothing
// ends its stream at once rather than at the next tick
func recheckStreams(users ...int64) {
	if streams.n.Load() == 0 {
		return
	}
	streams.Lock()
	defer streams.Unlock()
	for s := range streams.all {
		if len(users) == 0 || slices.Contains(users, s.userID) {
			select {
			case s.wake <- struct{}{}:
			default:
			}
		}
	}
}

// what ?events= asks for; the default is every event but the noisy ones
func wantedEvents(raw string) (map[string]bool, bool) {
	out := map[string]bool{}
	if strings.TrimSpace(raw) == "" {
		for _, e := range streamEventNames() {
			if !askedOnly[e] {
				out[e] = true
			}
		}
		return out, true
	}
	known := streamEventNames()
	for _, e := range strings.Split(raw, ",") {
		e = strings.TrimSpace(e)
		if !slices.Contains(known, e) {
			return nil, false
		}
		out[e] = true
	}
	return out, len(out) > 0
}

// The stream of a token's workspace. Only a token opens it: a page has its
// socket.
//
//borgo:route GET /api/w/{workspace}/events
func tokenEvents(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	held, isToken := tokenOf(r)
	if !me.Script || !isToken || held.workspaceID != m.WorkspaceID {
		fail(w, http.StatusForbidden, "the stream of events is for a token: a page hears its rooms on its own socket")
		return
	}
	wants, ok := wantedEvents(r.URL.Query().Get("events"))
	if !ok {
		failField(w, http.StatusBadRequest, "events", "ask for events the stream sends, by name, separated by commas")
		return
	}
	s := &tokenStream{token: held, userID: me.UserID, slug: r.PathValue("workspace"), wants: wants,
		queue: make(chan said, streamQueue), wake: make(chan struct{}, 1)}
	streams.Lock()
	if streams.byToken[held.id] >= streamsPerToken || streams.byUser[me.UserID] >= streamsPerAccount {
		streams.Unlock()
		w.Header().Set("Retry-After", "30")
		fail(w, http.StatusTooManyRequests, "that is as many streams as a token, or an account, holds at once: close one first")
		return
	}
	streams.byToken[held.id]++
	streams.byUser[me.UserID]++
	streams.all[s] = struct{}{}
	streams.n.Add(1)
	streams.Unlock()
	defer func() {
		streams.Lock()
		delete(streams.all, s)
		if streams.byToken[held.id]--; streams.byToken[held.id] <= 0 {
			delete(streams.byToken, held.id)
		}
		if streams.byUser[me.UserID]--; streams.byUser[me.UserID] <= 0 {
			delete(streams.byUser, me.UserID)
		}
		streams.n.Add(-1)
		streams.Unlock()
	}()

	stream, err := borgo.SSE(w, r)
	if err != nil {
		// borgo has answered: 503 and Retry-After when the server holds as
		// many streams as it may
		return
	}
	names := make([]string, 0, len(wants))
	for e := range wants {
		names = append(names, e)
	}
	sort.Strings(names)
	if stream.Send("ready", StreamOpen{Workspace: s.slug, UserID: s.userID, Events: names}) != nil {
		return
	}
	tick := time.NewTicker(streamRecheck)
	defer tick.Stop()
	ctx := r.Context()
	end := func() {
		stream.Send("closed", StreamClosed{Reason: "the token opens nothing here any more: withdrawn, cut again, run out, or its account is no longer in the workspace"})
	}
	for {
		select {
		case <-stream.Done():
			return
		case <-s.wake:
			if _, alive := streamMember(ctx, s); !alive {
				end()
				return
			}
		case <-tick.C:
			if _, alive := streamMember(ctx, s); !alive {
				end()
				return
			}
			if stream.Ping() != nil {
				return
			}
		case ev := <-s.queue:
			if s.missed.Swap(false) {
				// what was dropped is not known any more: the script asks the
				// api for what is current, as a page does when its socket
				// comes back
				if stream.Send("missed", struct{}{}) != nil {
					return
				}
			}
			m, alive := streamMember(ctx, s)
			if !alive {
				end()
				return
			}
			if !streamMay(ctx, s, m, ev) {
				continue
			}
			if stream.Send(ev.event, StreamEvent{Topic: ev.topic, Data: ev.data}) != nil {
				return
			}
		}
	}
}

// streamMember reads the stream's token again, by its fingerprint, with what
// withToken asks of it, and the membership it opens. False when it opens
// nothing now
func streamMember(ctx context.Context, s *tokenStream) (Membership, bool) {
	var m Membership
	var personal bool
	err := db.DB.QueryRowContext(ctx,
		`select m.workspace_id, m.user_id, m.role, t.personal
		   from api_tokens t join users u on u.id = t.user_id
		   join memberships m on m.workspace_id = t.workspace_id and m.user_id = t.user_id and `+present("m")+`
		  where t.id = $1 and t.token_hash = $2 and t.workspace_id = $3 and u.suspended_at is null
		    and (t.expires_at is null or t.expires_at > now())
		    and (not t.personal or m.role <> 'guest')`,
		s.token.id, s.token.hash, s.token.workspaceID).Scan(&m.WorkspaceID, &m.UserID, &m.Role, &personal)
	if err != nil {
		return Membership{}, false
	}
	if personal && !live().personalTokens {
		return Membership{}, false
	}
	if secondStepPending(ctx, Me{UserID: m.UserID, Script: true}) {
		return Membership{}, false
	}
	return m, true
}

// streamMay is CanSubscribe's question, asked of one event as it is about
// to be written, for the account m is: may it hold the topic the event was
// said on. A room's events go to whoever is in the room and reads it; a
// workspace's to its own members; a person's own topic to that person, and
// only what it says of this workspace, since a person's token opens no other
func streamMay(ctx context.Context, s *tokenStream, m Membership, ev said) bool {
	kind, raw, _ := strings.Cut(ev.topic, ":")
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil {
		return false
	}
	inRoom := func(channelID int64) bool {
		c, err := readableChannel(ctx, channelID, m)
		return err == nil && !c.Left
	}
	switch kind {
	case "channel":
		return inRoom(id)
	case "thread":
		// an edit, a reaction or the deletion of a message the room shows is
		// said on its room and again on its own thread, for whoever has the
		// thread open: a stream hears it once, on the room
		var about struct {
			ID int64 `json:"id"`
		}
		if json.Unmarshal(ev.data, &about) == nil && about.ID == id {
			return false
		}
		c, err := readableChannelOfMessage(ctx, id, m)
		return err == nil && !c.Left
	case "workspace":
		return id == m.WorkspaceID
	case "user":
		if id != m.UserID {
			return false
		}
		// what a person is told names the workspace it is of, or the room
		var about struct {
			Workspace *string `json:"workspace"`
			ChannelID *int64  `json:"channelId"`
		}
		if json.Unmarshal(ev.data, &about) != nil {
			return false
		}
		named := false
		if about.Workspace != nil {
			if *about.Workspace != s.slug {
				return false
			}
			named = true
		}
		if about.ChannelID != nil {
			if !inRoom(*about.ChannelID) {
				return false
			}
			named = true
		}
		// one that names neither is of no workspace in particular: not for a
		// key to one
		return named
	}
	return false
}
