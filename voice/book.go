package voice

import (
	"errors"
	"sort"
	"sync"
	"time"
)

// A call lives in this process, like presence and the relay it is
// signalled through: who sits in it changes by the second and is nobody's
// to keep. What is worth keeping - that it happened, who started it, how
// long it lasted - is written by whoever holds the Book when a call starts
// and when it ends. A process that restarts holds an empty Book: every call
// that was on is over, and each browser learns so the next time it asks.

var (
	ErrNoCall      = errors.New("there is no call here")
	ErrNotIn       = errors.New("you are not in this call")
	ErrElsewhere   = errors.New("you joined this call from somewhere else")
	ErrFull        = errors.New("this call is full")
	ErrPeerGone    = errors.New("they are not in this call")
	ErrSelf        = errors.New("a signal is for somebody else")
	ErrScreenTaken = errors.New("somebody is already sharing a screen")
)

// Seat is one person in a call, as the others see them
type Seat struct {
	UserID int64 `json:"userId"`
	// which sitting of the call this is: it changes when the same person
	// comes back, from another tab or after leaving, and tells the others
	// that the browser they were connected to is not the one there now
	Sitting int  `json:"sitting"`
	Muted   bool `json:"muted"`
	Camera  bool `json:"camera"`
	Screen  bool `json:"screen"`
}

type seat struct {
	Seat
	// which tab: a second one that joins takes the seat, and the first is
	// told apart by this
	peer   string
	seen   time.Time
	joined int
}

type call struct {
	id          int64
	channelID   int64
	workspaceID int64
	startedBy   int64
	startedAt   time.Time
	peak        int
	joins       int
	seats       map[int64]*seat
}

// Snapshot is a call at one instant, in the order people came in
type Snapshot struct {
	ID          int64
	ChannelID   int64
	WorkspaceID int64
	StartedBy   int64
	StartedAt   time.Time
	Peak        int
	People      []Seat
	// counts every change the book has seen: of two snapshots, the one
	// with the higher Rev is the later, whatever order they arrive in
	Rev int64
}

// Ended is a call that is over
type Ended struct {
	Snapshot
	EndedAt time.Time
}

func (e Ended) Duration() time.Duration { return e.EndedAt.Sub(e.StartedAt) }

// Gone is somebody a sweep or a removal took out of a call, and what the
// call is afterwards
type Gone struct {
	ChannelID int64
	UserID    int64
	Peer      string
	After     Snapshot
	Ended     *Ended
}

type Book struct {
	mu    sync.Mutex
	calls map[int64]*call
	max   int
	life  time.Duration
	now   func() time.Time
	rev   int64
}

// NewBook holds calls of up to max people, and lets go of anybody not
// heard from for life
func NewBook(max int, life time.Duration) *Book {
	return &Book{calls: map[int64]*call{}, max: max, life: life, now: time.Now}
}

// Clock replaces the book's clock, for tests
func (b *Book) Clock(now func() time.Time) { b.now = now }

func (b *Book) snapshot(c *call) Snapshot {
	seats := make([]*seat, 0, len(c.seats))
	for _, s := range c.seats {
		seats = append(seats, s)
	}
	sort.Slice(seats, func(i, j int) bool { return seats[i].joined < seats[j].joined })
	people := make([]Seat, len(seats))
	for i, s := range seats {
		people[i] = s.Seat
	}
	return Snapshot{ID: c.id, ChannelID: c.channelID, WorkspaceID: c.workspaceID, StartedBy: c.startedBy, StartedAt: c.startedAt, Peak: c.peak, People: people, Rev: b.rev}
}

// On is the call in a room right now, if there is one
func (b *Book) On(channelID int64) (Snapshot, bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	c := b.calls[channelID]
	if c == nil {
		return Snapshot{}, false
	}
	return b.snapshot(c), true
}

// Join seats somebody in the call of a room, starting it if there is none:
// open is then called once to give the new call its id, and a call that
// could not be given one does not start. Somebody already seated keeps the
// seat under the new peer, and replaced is the one they had.
func (b *Book) Join(channelID, workspaceID, userID int64, peer string, open func() (int64, error)) (snap Snapshot, started bool, replaced string, err error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	now := b.now()
	c := b.calls[channelID]
	if c == nil {
		id, err := open()
		if err != nil {
			return Snapshot{}, false, "", err
		}
		c = &call{id: id, channelID: channelID, workspaceID: workspaceID, startedBy: userID, startedAt: now, seats: map[int64]*seat{}}
		b.calls[channelID] = c
		started = true
	}
	if s := c.seats[userID]; s != nil {
		replaced = s.peer
		c.joins++
		b.rev++
		s.peer, s.seen, s.Sitting = peer, now, c.joins
		// a new tab starts as a new tab does: nothing on yet
		s.Muted, s.Camera, s.Screen = false, false, false
		return b.snapshot(c), false, replaced, nil
	}
	if len(c.seats) >= b.max {
		return Snapshot{}, false, "", ErrFull
	}
	c.joins++
	b.rev++
	c.seats[userID] = &seat{Seat: Seat{UserID: userID, Sitting: c.joins}, peer: peer, seen: now, joined: c.joins}
	if len(c.seats) > c.peak {
		c.peak = len(c.seats)
	}
	return b.snapshot(c), started, "", nil
}

func (b *Book) seated(channelID, userID int64, peer string) (*call, *seat, error) {
	c := b.calls[channelID]
	if c == nil {
		return nil, nil, ErrNoCall
	}
	s := c.seats[userID]
	if s == nil {
		return nil, nil, ErrNotIn
	}
	if s.peer != peer {
		return nil, nil, ErrElsewhere
	}
	return c, s, nil
}

// Beat is a seat saying it is still held
func (b *Book) Beat(channelID, userID int64, peer string) (Snapshot, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	c, s, err := b.seated(channelID, userID, peer)
	if err != nil {
		return Snapshot{}, err
	}
	s.seen = b.now()
	return b.snapshot(c), nil
}

// Relay decides whether a signal may go from one person to another: both
// are seated in the same call, now. It is asked for every signal, so
// somebody who left a moment ago receives nothing more.
//
// It answers with the sender's sitting, which goes with the signal: the
// one who receives it knows which browser of theirs it came from.
func (b *Book) Relay(channelID, from int64, peer string, to int64) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	c, s, err := b.seated(channelID, from, peer)
	if err != nil {
		return 0, err
	}
	if to == from {
		return 0, ErrSelf
	}
	if c.seats[to] == nil {
		return 0, ErrPeerGone
	}
	s.seen = b.now()
	return s.Sitting, nil
}

// Show sets what a seat says of itself. One screen is shared at a time.
func (b *Book) Show(channelID, userID int64, peer string, muted, camera, screen bool) (Snapshot, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	c, s, err := b.seated(channelID, userID, peer)
	if err != nil {
		return Snapshot{}, err
	}
	if screen && !s.Screen {
		for _, other := range c.seats {
			if other.Screen {
				return Snapshot{}, ErrScreenTaken
			}
		}
	}
	b.rev++
	s.Muted, s.Camera, s.Screen, s.seen = muted, camera, screen, b.now()
	return b.snapshot(c), nil
}

func (b *Book) remove(c *call, userID int64) Gone {
	g := Gone{ChannelID: c.channelID, UserID: userID, Peer: c.seats[userID].peer}
	delete(c.seats, userID)
	b.rev++
	g.After = b.snapshot(c)
	if len(c.seats) == 0 {
		delete(b.calls, c.channelID)
		g.Ended = &Ended{Snapshot: g.After, EndedAt: b.now()}
	}
	return g
}

// Leave gives a seat back. The call ends when the last one is given back.
func (b *Book) Leave(channelID, userID int64, peer string) (Gone, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	c, _, err := b.seated(channelID, userID, peer)
	if err != nil {
		return Gone{}, err
	}
	return b.remove(c, userID), nil
}

// Remove takes somebody out whichever tab they are on: they lost the room
func (b *Book) Remove(channelID, userID int64) (Gone, bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	c := b.calls[channelID]
	if c == nil || c.seats[userID] == nil {
		return Gone{}, false
	}
	return b.remove(c, userID), true
}

// Place is one seat, by where and whose
type Place struct{ ChannelID, WorkspaceID, UserID int64 }

// Seats is every seat held right now
func (b *Book) Seats() []Place {
	b.mu.Lock()
	defer b.mu.Unlock()
	out := []Place{}
	for _, c := range b.calls {
		for id := range c.seats {
			out = append(out, Place{ChannelID: c.channelID, WorkspaceID: c.workspaceID, UserID: id})
		}
	}
	return out
}

// Live is the id of every call that is on
func (b *Book) Live() []int64 {
	b.mu.Lock()
	defer b.mu.Unlock()
	out := make([]int64, 0, len(b.calls))
	for _, c := range b.calls {
		out = append(out, c.id)
	}
	return out
}

// Sweep lets go of every seat not heard from for the book's life: a tab
// that closed without a word, a phone that lost its network
func (b *Book) Sweep() []Gone {
	b.mu.Lock()
	defer b.mu.Unlock()
	now := b.now()
	var out []Gone
	for _, c := range b.calls {
		for id, s := range c.seats {
			if now.Sub(s.seen) > b.life {
				out = append(out, b.remove(c, id))
			}
		}
	}
	return out
}
