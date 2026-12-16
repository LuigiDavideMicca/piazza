package api

import (
	"context"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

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
		// a socket is not under /api: an account held until it sets a second
		// step up hears nothing either
		if secondStepPending(r.Context(), me) {
			return false
		}
		kind, raw, found := strings.Cut(topic, ":")
		id, err := strconv.ParseInt(raw, 10, 64)
		if !found || err != nil {
			return false
		}
		switch kind {
		case "user":
			return id == me.UserID
		case "workspace":
			var in bool
			err := db.DB.QueryRowContext(r.Context(),
				`select exists (select 1 from memberships m where m.workspace_id = $1 and m.user_id = $2 and `+present("m")+`)`,
				id, me.UserID).Scan(&in)
			return err == nil && in
		case "channel":
			var m Membership
			if err := db.DB.QueryRowContext(r.Context(),
				`select m.workspace_id, m.user_id, m.role
				   from memberships m join channels c on c.workspace_id = m.workspace_id
				  where c.id = $1 and m.user_id = $2 and `+present("m"), id, me.UserID,
			).Scan(&m.WorkspaceID, &m.UserID, &m.Role); err != nil {
				return false
			}
			// what is said on a room's topic is its noise as it happens - a
			// message, a line that somebody is typing: for the people in it.
			// Whoever left a public room reads it as a page, and asks again
			c, err := readableChannel(r.Context(), id, m)
			return err == nil && !c.Left
		case "thread":
			// a thread is held by whoever holds the room its message is in:
			// the same question, asked of that room. From outside a public
			// room one has left, a thread is read as a page too
			var m Membership
			var channelID int64
			if err := db.DB.QueryRowContext(r.Context(),
				`select m.workspace_id, m.user_id, m.role, c.id
				   from messages msg join channels c on c.id = msg.channel_id
				   join memberships m on m.workspace_id = c.workspace_id
				  where msg.id = $1 and m.user_id = $2 and `+present("m"), id, me.UserID,
			).Scan(&m.WorkspaceID, &m.UserID, &m.Role, &channelID); err != nil {
				return false
			}
			c, err := readableChannel(r.Context(), channelID, m)
			return err == nil && !c.Left
		}
		return false
	})
	// everything said on a topic is said by Go, after the api checked the
	// role and stored it; a browser writing to the topic would skip both
	borgo.CanPublish(func(r *http.Request, topic string) bool { return false })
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
