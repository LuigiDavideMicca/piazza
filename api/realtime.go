package api

import (
	"context"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/access"
	"piazza/db"
)

// Four kinds of topic, each held by whoever the same question over http
// would answer: a channel by who is in it, a thread by who is in the
// channel it is in, a workspace by its members, and user:<id> by that user
// alone. Decided at the handshake.
func init() {
	borgo.CanSubscribe(func(r *http.Request, topic string) bool {
		me, ok := borgo.GetSession[Me](r)
		if !ok {
			return false
		}
		// a topic the first question did not read the way borgo does - a
		// space, an escape - is asked of by itself
		if held, asked := handshakeAnswers(r, me)[topic]; asked {
			return held
		}
		return mayHold(r.Context(), me, []string{topic})[topic]
	})
	// everything said on a topic is said by Go, after the api checked the
	// role and stored it; a browser writing to the topic would skip both
	borgo.CanPublish(func(r *http.Request, topic string) bool { return false })
}

// borgo asks the check once for each topic of a handshake, each time with
// a request of its own on one context: the answers for every topic the
// socket asks for are read together on the first question, in one
// statement, and the rest are read from what it found. One account opening
// 28 sockets a second with 32 topics each made 900 queries a second, and
// everybody's api waited on them (I7 of the attack round)
type topicAnswers struct {
	once sync.Once
	ok   map[string]bool
}

var handshakes sync.Map // the handshake's context -> *topicAnswers

func handshakeAnswers(r *http.Request, me Me) map[string]bool {
	ctx := r.Context()
	v, loaded := handshakes.LoadOrStore(ctx, &topicAnswers{})
	if !loaded {
		context.AfterFunc(ctx, func() { handshakes.Delete(ctx) })
	}
	a := v.(*topicAnswers)
	a.once.Do(func() {
		a.ok = mayHold(ctx, me, strings.Split(r.URL.Query().Get("topics"), ","))
	})
	return a.ok
}

// mayHold answers for each topic whether the person may hold it: a channel
// by who is in it, a thread by who is in the channel it is in, a workspace
// by its members, and user:<id> by that user alone. What is not one of the
// four is not held
func mayHold(ctx context.Context, me Me, topics []string) map[string]bool {
	ok := make(map[string]bool, len(topics))
	for _, topic := range topics {
		ok[topic] = false
	}
	// a socket is not under /api: an account held until it sets a second
	// step up hears nothing either
	if secondStepPending(ctx, me) {
		return ok
	}
	asked := map[string][]int64{}
	for _, topic := range topics {
		kind, raw, found := strings.Cut(topic, ":")
		id, err := strconv.ParseInt(raw, 10, 64)
		if !found || err != nil || strconv.FormatInt(id, 10) != raw {
			continue
		}
		switch kind {
		case "user":
			ok[topic] = id == me.UserID
		case "workspace", "channel", "thread":
			asked[kind] = append(asked[kind], id)
		}
	}
	if len(asked) == 0 {
		return ok
	}
	// what is said on a room's topic is its noise as it happens - a
	// message, a line that somebody is typing: for the people in it.
	// Whoever left a public room reads it as a page, and asks again. A
	// thread is held by whoever holds the room its message is in, the same
	// question asked of that room
	rows, err := db.DB.QueryContext(ctx,
		`select 'workspace', m.workspace_id, '', '', false, false
		   from memberships m
		  where m.workspace_id = any($1) and m.user_id = $4 and `+present("m")+`
		 union all
		 select 'channel', c.id, c.kind, m.role::text,
		        exists (select 1 from channel_members cm where cm.channel_id = c.id and cm.user_id = $4),
		        exists (select 1 from channel_left gone where gone.channel_id = c.id and gone.user_id = $4)
		   from channels c join memberships m on m.workspace_id = c.workspace_id and m.user_id = $4
		  where c.id = any($2) and `+present("m")+`
		 union all
		 select 'thread', msg.id, c.kind, m.role::text,
		        exists (select 1 from channel_members cm where cm.channel_id = c.id and cm.user_id = $4),
		        exists (select 1 from channel_left gone where gone.channel_id = c.id and gone.user_id = $4)
		   from messages msg join channels c on c.id = msg.channel_id
		   join memberships m on m.workspace_id = c.workspace_id and m.user_id = $4
		  where msg.id = any($3) and `+present("m"),
		nonNil(asked["workspace"]), nonNil(asked["channel"]), nonNil(asked["thread"]), me.UserID)
	if err != nil {
		return ok
	}
	defer rows.Close()
	for rows.Next() {
		var kind, channelKind, role string
		var id int64
		var row, left bool
		if rows.Scan(&kind, &id, &channelKind, &role, &row, &left) != nil {
			return map[string]bool{}
		}
		topic := kind + ":" + strconv.FormatInt(id, 10)
		if kind == "workspace" {
			ok[topic] = true
			continue
		}
		ok[topic] = access.MayRead(channelKind, role, row) && access.In(channelKind, role, row, left)
	}
	if rows.Err() != nil {
		return map[string]bool{}
	}
	return ok
}

func nonNil(ids []int64) []int64 {
	if ids == nil {
		return []int64{}
	}
	return ids
}

// Who may hold a topic is decided at the handshake, and a socket lives long
// after it: somebody removed from a workspace, put out of a private room or
// suspended went on receiving what was said there until their tab closed.
// After a change that takes access away, the sockets of whoever it touched
// are sent back to dial again - the same question is asked, and answered by
// what is true now. One whose access stands is back within a second.
func recheckSockets(users ...int64) {
	if len(users) == 0 {
		return
	}
	touched := make(map[int64]bool, len(users))
	for _, id := range users {
		touched[id] = true
	}
	// a seat in a call is held by the same right as a socket on the room:
	// whoever lost one loses the other, now. First, so that the word of it
	// goes out on a socket that is still there
	recheckVoiceUsers(touched)
	borgo.Disconnect(func(me Me, _ []string) bool { return touched[me.UserID] })
	recheckStreams(users...)
	// and what they kept of a room they lost - its place in their sidebar,
	// what they had half written there - is let go of with it, beside the
	// request rather than in its way: what is read is filtered by access
	// already, and the hourly sweep is there for whatever this misses
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		forgetLost(ctx, users...)
	}()
}

// the same for everybody holding one topic: a workspace that closed
func recheckTopic(topic string) {
	recheckVoiceTopic(topic)
	borgo.Disconnect(func(_ Me, topics []string) bool { return slices.Contains(topics, topic) })
	recheckStreams()
}
