package voice

import (
	"errors"
	"strings"
	"testing"
	"time"
)

func TestCredentialKnownAnswer(t *testing.T) {
	// the same bytes through openssl:
	//   printf '%s' "1700000000:42" | openssl dgst -sha1 -hmac "north-gate-shared-secret" -binary | base64
	name, pass := Credential("north-gate-shared-secret", 42, time.Unix(1700000000, 0))
	if name != "1700000000:42" {
		t.Fatalf("username: got %q", name)
	}
	if pass != "OqlPpzUi5cuWDGAyZF5+u0a3rZM=" {
		t.Fatalf("credential: got %q", pass)
	}
	if _, other := Credential("another-secret-entirely", 42, time.Unix(1700000000, 0)); other == pass {
		t.Fatal("the credential does not depend on the secret")
	}
	if _, other := Credential("north-gate-shared-secret", 43, time.Unix(1700000000, 0)); other == pass {
		t.Fatal("two people were handed the same credential")
	}
}

func TestICEServers(t *testing.T) {
	now := time.Unix(1700000000, 0)
	none, err := Parse(Settings{Voice: "on", Max: 6})
	if err != nil {
		t.Fatal(err)
	}
	if got := none.ICEServers(7, now); len(got) != 0 {
		t.Fatalf("with nothing configured a browser is sent to nobody, got %v", got)
	}
	if none.Relay() {
		t.Fatal("no relay was named")
	}
	both, err := Parse(Settings{Voice: "on", Max: 6, StunURLs: "stun:stun.example.org:3478", TurnURLs: "turn:turn.example.org:3478, turns:turn.example.org:5349?transport=tcp", TurnSecret: "0123456789abcdef0123"})
	if err != nil {
		t.Fatal(err)
	}
	got := both.ICEServers(7, now)
	if len(got) != 2 || got[0].Username != "" || got[0].Credential != "" || got[0].URLs[0] != "stun:stun.example.org:3478" {
		t.Fatalf("stun first, and without a credential: %v", got)
	}
	wantName := "1700021600:7" // six hours on
	if got[1].Username != wantName || len(got[1].URLs) != 2 {
		t.Fatalf("turn: got %+v, want username %s", got[1], wantName)
	}
	if _, pass := Credential("0123456789abcdef0123", 7, now.Add(CredentialLife)); pass != got[1].Credential {
		t.Fatal("the credential handed out is not the one the relay will compute")
	}
	if strings.Contains(got[1].Username+got[1].Credential, "0123456789abcdef0123") {
		t.Fatal("the secret itself reached the browser")
	}
}

func TestParseRefuses(t *testing.T) {
	ok := Settings{Voice: "on", Max: 6}
	cases := []struct {
		name string
		edit func(*Settings)
		want string
	}{
		{"a typo in the switch", func(s *Settings) { s.Voice = "yes" }, "VOICE:"},
		{"one person", func(s *Settings) { s.Max = 1 }, "VOICE_MAX"},
		{"more than a mesh carries", func(s *Settings) { s.Max = HardMax + 1 }, "VOICE_MAX"},
		{"a web address for stun", func(s *Settings) { s.StunURLs = "https://stun.example.org" }, "VOICE_STUN_URLS"},
		{"a stun address for turn", func(s *Settings) { s.TurnURLs = "stun:turn.example.org"; s.TurnSecret = "0123456789abcdef" }, "VOICE_TURN_URLS"},
		{"a relay and no secret", func(s *Settings) { s.TurnURLs = "turn:turn.example.org:3478" }, "VOICE_TURN_SECRET"},
		{"a secret and no relay", func(s *Settings) { s.TurnSecret = "0123456789abcdef" }, "VOICE_TURN_URLS"},
		{"a short secret", func(s *Settings) { s.TurnURLs = "turn:turn.example.org"; s.TurnSecret = "short" }, "VOICE_TURN_SECRET"},
		{"a credential written into the address", func(s *Settings) { s.TurnURLs = "turn:user:pass@turn.example.org"; s.TurnSecret = "0123456789abcdef" }, "VOICE_TURN_URLS"},
	}
	for _, c := range cases {
		s := ok
		c.edit(&s)
		_, err := Parse(s)
		if err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: got %v, want an error naming %s", c.name, err, c.want)
		}
	}
	off, err := Parse(Settings{Voice: " OFF ", Max: 6})
	if err != nil || off.On {
		t.Fatalf("off: %v %v", off, err)
	}
	for _, u := range []string{"stun:10.0.0.1", "stun:[2001:db8::1]:3478", "stuns:stun.example.org:5349"} {
		if _, err := Parse(Settings{Voice: "on", Max: 2, StunURLs: u}); err != nil {
			t.Errorf("%s: %v", u, err)
		}
	}
}

func TestAdmit(t *testing.T) {
	cases := []struct {
		name string
		door Door
		in   bool
	}{
		{"a member in a public room", Door{Kind: "public", Role: "member"}, true},
		{"an admin in a public room", Door{Kind: "public", Role: "admin"}, true},
		{"an owner in a public room", Door{Kind: "public", Role: "owner"}, true},
		{"a guest in a public room they were not let into", Door{Kind: "public", Role: "guest"}, false},
		{"a guest in a public room they were let into", Door{Kind: "public", Role: "guest", Inside: true}, true},
		{"a member outside a private room", Door{Kind: "private", Role: "member"}, false},
		{"an owner outside a private room", Door{Kind: "private", Role: "owner"}, false},
		{"a member inside a private room", Door{Kind: "private", Role: "member", Inside: true}, true},
		{"a guest inside a private room", Door{Kind: "private", Role: "guest", Inside: true}, true},
		{"one of the two in a conversation", Door{Kind: "dm", Role: "member", Inside: true}, true},
		{"an admin outside somebody's conversation", Door{Kind: "dm", Role: "admin"}, false},
		{"a member who left a public room", Door{Kind: "public", Role: "member", Left: true}, false},
		{"an owner who left a public room, having read it since", Door{Kind: "public", Role: "owner", Inside: true, Left: true}, false},
		{"a member who left a public room and came back", Door{Kind: "public", Role: "member", Inside: true}, true},
		{"an archived room", Door{Kind: "public", Role: "member", Archived: true}, false},
		{"a token", Door{Kind: "public", Role: "member", Script: true}, false},
		{"nobody in this workspace", Door{Kind: "public", Role: ""}, false},
		{"a kind of room that does not exist", Door{Kind: "hall", Role: "owner", Inside: true}, false},
	}
	for _, c := range cases {
		if why := Admit(c.door); (why == "") != c.in {
			t.Errorf("%s: admitted=%v, said %q", c.name, why == "", why)
		}
	}
}

func TestSignalValidation(t *testing.T) {
	sdp := "v=0\r\no=- 46117317 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n"
	zero, far := 0, 65
	cases := []struct {
		name string
		s    Signal
		want error
	}{
		{"an offer", Signal{Kind: "offer", SDP: sdp, Main: "a1b2-c3", Screen: ""}, nil},
		{"an answer", Signal{Kind: "answer", SDP: sdp}, nil},
		{"a candidate", Signal{Kind: "candidate", Candidate: &Candidate{Candidate: "candidate:1 1 udp 2122260223 192.0.2.1 54321 typ host", SDPMid: "0", SDPMLineIndex: &zero}}, nil},
		{"the end of candidates", Signal{Kind: "candidate", Candidate: &Candidate{}}, nil},
		{"no kind", Signal{SDP: sdp}, ErrKind},
		{"a kind nobody speaks", Signal{Kind: "bye"}, ErrKind},
		{"an offer with nothing in it", Signal{Kind: "offer"}, ErrSDP},
		{"an offer that is a web page", Signal{Kind: "offer", SDP: "<html>v=0</html>"}, ErrSDP},
		{"an offer that is only a first line", Signal{Kind: "offer", SDP: "v=0"}, ErrSDP},
		{"an offer with a nul in it", Signal{Kind: "offer", SDP: sdp + "a=x:\x00\r\n"}, ErrSDP},
		{"an offer the size of a file", Signal{Kind: "offer", SDP: sdp + strings.Repeat("a=x\r\n", MaxSDP/5)}, ErrTooLarge},
		{"an offer carrying a candidate too", Signal{Kind: "offer", SDP: sdp, Candidate: &Candidate{}}, ErrSDP},
		{"a stream id that is markup", Signal{Kind: "offer", SDP: sdp, Main: "<script>"}, ErrSDP},
		{"a candidate with no candidate", Signal{Kind: "candidate"}, ErrCandidate},
		{"a candidate that is something else", Signal{Kind: "candidate", Candidate: &Candidate{Candidate: "javascript:alert(1)"}}, ErrCandidate},
		{"a candidate on two lines", Signal{Kind: "candidate", Candidate: &Candidate{Candidate: "candidate:1 1 udp 1 192.0.2.1 9 typ host\r\na=evil"}}, ErrCandidate},
		{"a candidate carrying a description", Signal{Kind: "candidate", SDP: sdp, Candidate: &Candidate{}}, ErrCandidate},
		{"a very long candidate", Signal{Kind: "candidate", Candidate: &Candidate{Candidate: "candidate:" + strings.Repeat("9", MaxCandidate)}}, ErrTooLarge},
		{"a line index out of any description", Signal{Kind: "candidate", Candidate: &Candidate{Candidate: "candidate:1 1 udp 1 192.0.2.1 9 typ host", SDPMLineIndex: &far}}, ErrCandidate},
	}
	for _, c := range cases {
		if got := c.s.Validate(); !errors.Is(got, c.want) {
			t.Errorf("%s: got %v, want %v", c.name, got, c.want)
		}
	}
	good := Signal{Kind: "answer", SDP: sdp}
	if err := ValidateBatch(nil); !errors.Is(err, ErrBatch) {
		t.Errorf("an empty batch: %v", err)
	}
	if err := ValidateBatch(make([]Signal, MaxBatch+1)); !errors.Is(err, ErrBatch) {
		t.Errorf("a batch too long: %v", err)
	}
	if err := ValidateBatch([]Signal{good, {Kind: "bye"}}); !errors.Is(err, ErrKind) {
		t.Errorf("one bad signal refuses the batch: %v", err)
	}
	if err := ValidateBatch([]Signal{good, good}); err != nil {
		t.Errorf("a sound batch: %v", err)
	}
}

// a book with a clock the test moves, and ids counted from 1
func testBook(max int) (*Book, *time.Time, func() (int64, error), *int64) {
	now := time.Unix(1700000000, 0)
	b := NewBook(max, 30*time.Second)
	b.Clock(func() time.Time { return now })
	var ids int64
	return b, &now, func() (int64, error) { ids++; return ids, nil }, &ids
}

func TestCallStartJoinLeave(t *testing.T) {
	b, now, open, ids := testBook(6)
	const room, ws = 10, 1
	if _, on := b.On(room); on {
		t.Fatal("a call before anybody started one")
	}
	snap, started, _, err := b.Join(room, ws, 1, "a", open)
	if err != nil || !started || snap.ID != 1 || snap.StartedBy != 1 || len(snap.People) != 1 {
		t.Fatalf("start: %+v started=%v err=%v", snap, started, err)
	}
	*now = now.Add(time.Minute)
	snap, started, _, err = b.Join(room, ws, 2, "b", open)
	if err != nil || started || snap.ID != 1 || len(snap.People) != 2 || snap.People[0].UserID != 1 || snap.People[1].UserID != 2 {
		t.Fatalf("join: %+v started=%v err=%v", snap, started, err)
	}
	if *ids != 1 {
		t.Fatalf("one call per room: %d were opened", *ids)
	}
	first, _ := b.On(room)
	if first.Rev <= 0 {
		t.Fatalf("a snapshot says how late it is: %d", first.Rev)
	}
	// another room has a call of its own
	other, started, _, _ := b.Join(11, ws, 3, "c", open)
	if !started || other.ID != 2 {
		t.Fatalf("a second room: %+v", other)
	}

	// what a seat says of itself, and one screen at a time
	if _, err := b.Show(room, 1, "a", true, true, true); err != nil {
		t.Fatal(err)
	}
	if _, err := b.Show(room, 2, "b", false, false, true); !errors.Is(err, ErrScreenTaken) {
		t.Fatalf("a second screen: %v", err)
	}
	snap, _ = b.On(room)
	if snap.Rev <= first.Rev {
		t.Fatalf("a later snapshot has a higher rev: %d then %d", first.Rev, snap.Rev)
	}
	if !snap.People[0].Muted || !snap.People[0].Camera || !snap.People[0].Screen || snap.People[1].Screen {
		t.Fatalf("flags: %+v", snap.People)
	}
	if _, err := b.Show(room, 1, "a", true, true, false); err != nil {
		t.Fatal(err)
	}
	if _, err := b.Show(room, 2, "b", false, false, true); err != nil {
		t.Fatalf("the screen was given back: %v", err)
	}

	// signals: only between two who are seated in the same call
	if sitting, err := b.Relay(room, 1, "a", 2); err != nil || sitting != 1 {
		t.Fatalf("relay: sitting %d, %v", sitting, err)
	}
	for _, c := range []struct {
		name          string
		channel, from int64
		peer          string
		to            int64
		want          error
	}{
		{name: "to somebody in another call", channel: room, from: 1, peer: "a", to: 3, want: ErrPeerGone},
		{name: "to somebody in no call", channel: room, from: 1, peer: "a", to: 99, want: ErrPeerGone},
		{name: "from somebody not in it", channel: room, from: 3, peer: "c", to: 1, want: ErrNotIn},
		{name: "from a tab that does not hold the seat", channel: room, from: 1, peer: "x", to: 2, want: ErrElsewhere},
		{name: "to oneself", channel: room, from: 1, peer: "a", to: 1, want: ErrSelf},
		{name: "where there is no call", channel: 12, from: 1, peer: "a", to: 2, want: ErrNoCall},
	} {
		if _, err := b.Relay(c.channel, c.from, c.peer, c.to); !errors.Is(err, c.want) {
			t.Errorf("relay %s: got %v, want %v", c.name, err, c.want)
		}
	}

	*now = now.Add(4 * time.Minute)
	g, err := b.Leave(room, 1, "a")
	if err != nil || g.Ended != nil || len(g.After.People) != 1 {
		t.Fatalf("leave: %+v %v", g, err)
	}
	// who left receives nothing more, at once
	if _, err := b.Relay(room, 2, "b", 1); !errors.Is(err, ErrPeerGone) {
		t.Fatalf("a signal to somebody who left: %v", err)
	}
	if _, err := b.Beat(room, 1, "a"); !errors.Is(err, ErrNotIn) {
		t.Fatalf("a beat from somebody who left: %v", err)
	}
	if _, err := b.Leave(room, 2, "stale"); !errors.Is(err, ErrElsewhere) {
		t.Fatalf("a stale tab leaving for the one that holds the seat: %v", err)
	}
	g, err = b.Leave(room, 2, "b")
	if err != nil || g.Ended == nil {
		t.Fatalf("the last one leaves: %+v %v", g, err)
	}
	if g.Ended.Duration() != 5*time.Minute || g.Ended.Peak != 2 || g.Ended.ID != 1 {
		t.Fatalf("what is kept of it: lasted %v, peak %d, id %d", g.Ended.Duration(), g.Ended.Peak, g.Ended.ID)
	}
	if _, on := b.On(room); on {
		t.Fatal("the call outlived its last person")
	}
	// and the room can have another
	snap, started, _, _ = b.Join(room, ws, 2, "b2", open)
	if !started || snap.ID != 3 || snap.Peak != 1 {
		t.Fatalf("a new call in the same room: %+v", snap)
	}
}

func TestCallCap(t *testing.T) {
	b, _, open, _ := testBook(3)
	for id := int64(1); id <= 3; id++ {
		if _, _, _, err := b.Join(5, 1, id, "p", open); err != nil {
			t.Fatalf("person %d: %v", id, err)
		}
	}
	if _, _, _, err := b.Join(5, 1, 4, "p", open); !errors.Is(err, ErrFull) {
		t.Fatalf("a fourth in a call of three: %v", err)
	}
	// somebody already in it comes back from another tab: no new seat
	snap, started, replaced, err := b.Join(5, 1, 2, "second-tab", open)
	if err != nil || started || replaced != "p" || len(snap.People) != 3 {
		t.Fatalf("the same person again: %+v replaced=%q err=%v", snap, replaced, err)
	}
	// they keep their place in the order, under a new sitting: the others
	// can tell it is another browser
	if snap.People[1].UserID != 2 || snap.People[1].Sitting != 4 || snap.People[0].Sitting != 1 {
		t.Fatalf("sittings: %+v", snap.People)
	}
	if _, err := b.Beat(5, 2, "p"); !errors.Is(err, ErrElsewhere) {
		t.Fatalf("the first tab after the second took the seat: %v", err)
	}
	if _, err := b.Leave(5, 1, "p"); err != nil {
		t.Fatal(err)
	}
	if snap, _, _, err := b.Join(5, 1, 4, "p", open); err != nil || snap.Peak != 3 {
		t.Fatalf("a seat came free: %+v %v", snap, err)
	}
}

func TestCallThatCannotBeRecordedDoesNotStart(t *testing.T) {
	b, _, _, _ := testBook(6)
	broke := errors.New("the database is away")
	if _, _, _, err := b.Join(5, 1, 1, "p", func() (int64, error) { return 0, broke }); !errors.Is(err, broke) {
		t.Fatalf("got %v", err)
	}
	if _, on := b.On(5); on {
		t.Fatal("a call nobody recorded is on")
	}
}

func TestSweepAndRemove(t *testing.T) {
	b, now, open, _ := testBook(6)
	b.Join(5, 1, 1, "a", open)
	b.Join(5, 1, 2, "b", open)
	b.Join(6, 1, 3, "c", open)
	*now = now.Add(20 * time.Second)
	b.Beat(5, 1, "a")
	if gone := b.Sweep(); len(gone) != 0 {
		t.Fatalf("swept too soon: %+v", gone)
	}
	*now = now.Add(15 * time.Second)
	// 2 and 3 have not been heard from for 35 seconds, 1 for 15
	gone := b.Sweep()
	if len(gone) != 2 {
		t.Fatalf("swept %d, want the two who vanished: %+v", len(gone), gone)
	}
	for _, g := range gone {
		switch g.UserID {
		case 2:
			if g.Ended != nil || len(g.After.People) != 1 || g.Peer != "b" {
				t.Errorf("one of two vanished: %+v", g)
			}
		case 3:
			if g.Ended == nil || g.Ended.Duration() != 35*time.Second {
				t.Errorf("the only one vanished, and the call with them: %+v", g)
			}
		default:
			t.Errorf("swept somebody who was beating: %d", g.UserID)
		}
	}
	if seats := b.Seats(); len(seats) != 1 || seats[0] != (Place{ChannelID: 5, WorkspaceID: 1, UserID: 1}) {
		t.Fatalf("who is left: %+v", seats)
	}
	// removed from the room: out whichever tab they are on, and the call
	// ends with its last person
	if _, ok := b.Remove(5, 2); ok {
		t.Fatal("removed somebody who was not there")
	}
	g, ok := b.Remove(5, 1)
	if !ok || g.Ended == nil || g.Peer != "a" {
		t.Fatalf("remove: %+v %v", g, ok)
	}
	if len(b.Live()) != 0 {
		t.Fatalf("calls still on: %v", b.Live())
	}
}

// what a server that restarted knows: nothing. Every seat it is asked
// about answers "there is no call here", which is how a browser learns
func TestRestart(t *testing.T) {
	before, _, open, _ := testBook(6)
	before.Join(5, 1, 1, "a", open)
	before.Join(5, 1, 2, "b", open)

	after, _, open, _ := testBook(6)
	if _, err := after.Beat(5, 1, "a"); !errors.Is(err, ErrNoCall) {
		t.Fatalf("a beat after the restart: %v", err)
	}
	if _, err := after.Relay(5, 1, "a", 2); !errors.Is(err, ErrNoCall) {
		t.Fatalf("a signal after the restart: %v", err)
	}
	if _, err := after.Leave(5, 1, "a"); !errors.Is(err, ErrNoCall) {
		t.Fatalf("leaving after the restart: %v", err)
	}
	if len(after.Live()) != 0 || len(after.Seats()) != 0 {
		t.Fatal("the new process holds seats")
	}
	snap, started, _, err := after.Join(5, 1, 1, "a2", open)
	if err != nil || !started || len(snap.People) != 1 {
		t.Fatalf("the room starts another: %+v %v", snap, err)
	}
}
