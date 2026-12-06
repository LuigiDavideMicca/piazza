// Package thread holds the rules of a thread that need no database to be
// stated: which message a chain of answers hangs under, where a new
// follower starts reading, and who is told of an answer and how loudly.
// The api applies them; the migration that turned chains of answers into
// threads is checked against Roots.
package thread

// RoomShows is what the flow of a room shows, as a condition on a row of
// messages called m: the messages said in the room, the answers also said
// in it, and of a deleted message only one that answers still hang under.
// An answer that stays in its thread is not among them.
const RoomShows = ` (m.thread_root is null or m.also_in_room)
    and (m.deleted_at is null or exists (select 1 from messages a where a.thread_root = m.id and a.deleted_at is null))`

// Said is what Roots needs to know of a message: what it answers (0 when
// nothing), the room it is in, and whether it was deleted.
type Said struct {
	ID      int64
	ReplyTo int64
	Room    int64
	Deleted bool
}

// Roots says, for every message that answers another, the message its
// thread hangs under: the top of the chain of answers it belongs to. The
// walk goes up from an answer to what it answers for as long as that is
// still there and in the same room; a deleted message ends it, and what
// answered a deleted message starts a conversation of its own. A message
// that answers nothing, or only something that is gone, is not in the
// result: it is in no thread but, maybe, its own. Deleted messages are left
// as they are.
func Roots(all []Said) map[int64]int64 {
	by := make(map[int64]Said, len(all))
	for _, m := range all {
		by[m.ID] = m
	}
	out := map[int64]int64{}
	for _, m := range all {
		if m.ReplyTo == 0 || m.Deleted {
			continue
		}
		top := m
		// a chain cannot loop - an answer is to something said before it -
		// but a table somebody edited by hand could: the walk is bounded
		for range len(all) {
			parent, ok := by[top.ReplyTo]
			if top.ReplyTo == 0 || !ok || parent.Deleted || parent.Room != m.Room {
				break
			}
			top = parent
		}
		if top.ID != m.ID {
			out[m.ID] = top.ID
		}
	}
	return out
}

// Why somebody comes to follow a thread.
type Cause int

const (
	// they wrote the answer
	Wrote Cause = iota
	// the answer names them
	Named
	// they said the message the thread hangs under, and this is its first answer
	Started
	// they asked to
	Chose
)

// ReadFrom is the answer a new follower has read up to, given the answer
// that made them one (or, for whoever asked to follow, the last one there
// is). Whoever wrote it has read it. Whoever it names, or whose message it
// answers, has not: it is the first thing that waits for them, and nothing
// said in the thread before they followed it does.
func ReadFrom(why Cause, answer int64) int64 {
	switch why {
	case Named, Started:
		return answer - 1
	}
	return answer
}

// Unread is how many answers wait for a follower: those after the last one
// they read, not their own. For whoever does not follow there is no unread,
// whatever is said.
func Unread(following bool, readUpto int64, me int64, answers []Answer) int {
	if !following {
		return 0
	}
	n := 0
	for _, a := range answers {
		if a.ID > readUpto && a.By != me && !a.Deleted {
			n++
		}
	}
	return n
}

// Answer is what Unread needs to know of one.
type Answer struct {
	ID      int64
	By      int64
	Deleted bool
}

// Reader is one person who may read the room an answer was written in.
type Reader struct {
	// follows the thread, the answer just written included in what made them
	Follows bool
	// the answer names them
	Named bool
	// how the room rings for them: "all", "mentions" or "nothing"
	Level string
	// asked not to be rung now
	Quiet bool
	// has the app open
	Here bool
}

// Told is what an answer that stays in its thread does for one reader.
type Told struct {
	// it waits for them, among their threads or where they are named
	Waits bool
	// counted as a mention: it waits where they are named, not among the threads
	Mention bool
	// it may ring where the app is open
	Rings bool
	// it goes to their closed browsers, and to their letterbox
	Reaches bool
}

// Tell decides what an answer in a thread does for one reader of the room.
// It waits for whoever follows the thread and whoever it names, and for
// nobody else: the room is not told. It rings as the room is set to ring
// for that person - never in a room told to stay silent, only for a name in
// one told to ring for names - and not at all during their quiet hours.
func Tell(r Reader) Told {
	if !r.Follows && !r.Named {
		return Told{}
	}
	out := Told{Waits: true, Mention: r.Named}
	switch r.Level {
	case "nothing":
	case "mentions":
		out.Rings = r.Named
	default:
		out.Rings = true
	}
	if r.Quiet {
		out.Rings = false
	}
	out.Reaches = out.Rings && !r.Here
	return out
}
