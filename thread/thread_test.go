package thread

import (
	"reflect"
	"testing"
)

func TestRoots(t *testing.T) {
	said := []Said{
		{ID: 1, Room: 1},                            // a message nobody answered
		{ID: 2, Room: 1},                            // the start of a chain
		{ID: 3, Room: 1, ReplyTo: 2},                // an answer
		{ID: 4, Room: 1, ReplyTo: 3},                // an answer to the answer
		{ID: 5, Room: 1, ReplyTo: 4},                // and one more level
		{ID: 6, Room: 1, ReplyTo: 2},                // a second branch
		{ID: 7, Room: 1},                            // another start
		{ID: 8, Room: 1, ReplyTo: 7, Deleted: true}, // a deleted answer
		{ID: 9, Room: 1, ReplyTo: 8},                // what answered it stands alone
		{ID: 10, Room: 1, ReplyTo: 9},               // and starts a thread of its own
		{ID: 11, Room: 1, Deleted: true},            // a deleted start
		{ID: 12, Room: 1, ReplyTo: 11},              // its answer is no answer now
		{ID: 13, Room: 1, ReplyTo: 99},              // answers something that is gone
		{ID: 14, Room: 2, ReplyTo: 2},               // another room's message is not followed up
		{ID: 15, Room: 1, ReplyTo: 7},               // a live answer beside the deleted one
	}
	want := map[int64]int64{3: 2, 4: 2, 5: 2, 6: 2, 10: 9, 15: 7}
	if got := Roots(said); !reflect.DeepEqual(got, want) {
		t.Fatalf("roots = %v, want %v", got, want)
	}
}

func TestRootsOfALoopEnd(t *testing.T) {
	// no api call can write this; a hand in the table could
	said := []Said{{ID: 1, Room: 1, ReplyTo: 2}, {ID: 2, Room: 1, ReplyTo: 1}}
	Roots(said)
}

func TestReadFrom(t *testing.T) {
	for _, c := range []struct {
		why  Cause
		want int64
	}{{Wrote, 40}, {Chose, 40}, {Named, 39}, {Started, 39}} {
		if got := ReadFrom(c.why, 40); got != c.want {
			t.Errorf("ReadFrom(%v, 40) = %d, want %d", c.why, got, c.want)
		}
	}
}

func TestUnread(t *testing.T) {
	answers := []Answer{{ID: 10, By: 2}, {ID: 11, By: 1}, {ID: 12, By: 3}, {ID: 13, By: 2, Deleted: true}, {ID: 14, By: 2}}
	for _, c := range []struct {
		what      string
		following bool
		readUpto  int64
		me        int64
		want      int
	}{
		{"a follower who read nothing: everything but their own and what was deleted", true, 0, 1, 3},
		{"what was read no longer waits", true, 12, 1, 1},
		{"read to the end", true, 14, 1, 0},
		{"whoever does not follow has nothing unread", false, 0, 1, 0},
		{"somebody's own answers never wait for them", true, 0, 2, 2},
	} {
		if got := Unread(c.following, c.readUpto, c.me, answers); got != c.want {
			t.Errorf("%s: %d, want %d", c.what, got, c.want)
		}
	}
}

func TestTell(t *testing.T) {
	for _, c := range []struct {
		what string
		r    Reader
		want Told
	}{
		{"a reader of the room who does not follow hears nothing", Reader{Level: "all"}, Told{}},
		{"a reader who is here and does not follow hears nothing either", Reader{Level: "all", Here: true}, Told{}},
		{"a follower who is here is rung, and not written to", Reader{Follows: true, Level: "all", Here: true}, Told{Waits: true, Rings: true}},
		{"a follower who is away is reached", Reader{Follows: true, Level: "all"}, Told{Waits: true, Rings: true, Reaches: true}},
		{"whoever is named is told as a mention, following or not", Reader{Named: true, Level: "all"}, Told{Waits: true, Mention: true, Rings: true, Reaches: true}},
		{"a room that rings for names stays silent for a follower", Reader{Follows: true, Level: "mentions"}, Told{Waits: true}},
		{"and rings for a name", Reader{Follows: true, Named: true, Level: "mentions"}, Told{Waits: true, Mention: true, Rings: true, Reaches: true}},
		{"a room that never rings does not ring for a name in a thread", Reader{Follows: true, Named: true, Level: "nothing"}, Told{Waits: true, Mention: true}},
		{"quiet hours: counted, not rung", Reader{Follows: true, Named: true, Level: "all", Quiet: true}, Told{Waits: true, Mention: true}},
	} {
		if got := Tell(c.r); got != c.want {
			t.Errorf("%s: %+v, want %+v", c.what, got, c.want)
		}
	}
}
