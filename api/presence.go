package api

import (
	"encoding/json"
	"io"
	"log"
	"net/http"
	"sort"
	"sync"
	"time"

	"github.com/LuigiDavideMicca/borgo"
)

// Who is in the square right now. The relay counts the sockets on a topic
// and says nothing about whose they are, so presence is a heartbeat the page
// sends while it is open and looked at, held in this process: one instance,
// like the relay.
//
// A person is here through each page they look at: a tab on a desk, the app
// on a phone. Each beats under a name of its own making, says whether
// anybody has touched it lately, and says so when it is put away - so that
// a phone slipped into a pocket is away at once and not fifty seconds
// later, while the tab left open on the desk still counts for what it is.
// Somebody is away when every page of theirs has gone untouched for a
// while: still in the square, and not looking. What must reach them then
// goes to their closed browsers as if they had left (attentive).
type Presence struct {
	Online []int64 `json:"online"`
	// who of those has not touched piazza for a while: a lamp turned down
	Away []int64 `json:"away"`
}

// what a page says with its beat. All of it may be missing: a beat with
// nothing in it is somebody here and looking, as every beat was before 0.8
type Beat struct {
	// the page's own name, random, made when it loaded
	Tab string `json:"tab"`
	// nobody has touched this page for a while
	Idle bool `json:"idle"`
	// the page is being put away: closed, or no longer looked at
	Gone bool `json:"gone"`
}

const (
	presenceBeat = 20 * time.Second
	presenceLife = 50 * time.Second
	// the pages of one person in one workspace that are remembered: more
	// than anybody looks at, and a bound on what a script can make this hold
	presenceTabs = 8
)

type seat struct {
	last time.Time
	idle bool
}

type presenceBook struct {
	mu   sync.Mutex
	seen map[int64]map[int64]map[string]seat
	now  func() time.Time
}

var presence = &presenceBook{seen: map[int64]map[int64]map[string]seat{}, now: time.Now}

// here, away: whether any page of theirs is alive, and whether none of the
// living ones has been touched lately. Called with the lock held
func (p *presenceBook) standing(seats map[string]seat) (here, away bool) {
	away = true
	for _, s := range seats {
		if p.now().Sub(s.last) > presenceLife {
			continue
		}
		here = true
		if !s.idle {
			away = false
		}
	}
	return here, here && away
}

// true when this beat changed how the person stands: it brought them in,
// or woke them, or was the last page to go quiet
func (p *presenceBook) beat(workspaceID, userID int64, b Beat) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	room := p.seen[workspaceID]
	if room == nil {
		room = map[int64]map[string]seat{}
		p.seen[workspaceID] = room
	}
	seats := room[userID]
	wasHere, wasAway := p.standing(seats)
	if b.Gone {
		delete(seats, b.Tab)
		if len(seats) == 0 {
			delete(room, userID)
		}
	} else {
		if seats == nil {
			seats = map[string]seat{}
			room[userID] = seats
		}
		if _, known := seats[b.Tab]; !known && len(seats) >= presenceTabs {
			// the page heard from longest ago gives way
			oldest, at := "", p.now()
			for name, s := range seats {
				if !s.last.After(at) {
					oldest, at = name, s.last
				}
			}
			delete(seats, oldest)
		}
		seats[b.Tab] = seat{last: p.now(), idle: b.Idle}
	}
	here, away := p.standing(room[userID])
	return here != wasHere || away != wasAway
}

func (p *presenceBook) leave(workspaceID, userID int64) {
	p.mu.Lock()
	defer p.mu.Unlock()
	delete(p.seen[workspaceID], userID)
}

func (p *presenceBook) list(workspaceID int64, want func(here, away bool) bool) []int64 {
	p.mu.Lock()
	defer p.mu.Unlock()
	out := []int64{}
	for id, seats := range p.seen[workspaceID] {
		if want(p.standing(seats)) {
			out = append(out, id)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i] < out[j] })
	return out
}

// everybody with a page of this workspace open and looked at, away or not:
// who the square shows, and who @here calls
func (p *presenceBook) online(workspaceID int64) []int64 {
	return p.list(workspaceID, func(here, _ bool) bool { return here })
}

// who of them has gone quiet
func (p *presenceBook) away(workspaceID int64) []int64 {
	return p.list(workspaceID, func(_, away bool) bool { return away })
}

// who is here to see what is said as it is said: looking at a page of this
// workspace, and touching it. Nobody else: somebody reading another
// workspace sees nothing of this one, and is told by a note or a letter
func (p *presenceBook) attentive(workspaceID int64) map[int64]bool {
	out := map[int64]bool{}
	for _, id := range p.list(workspaceID, func(here, away bool) bool { return here && !away }) {
		out[id] = true
	}
	return out
}

// the workspaces where somebody left, or went from here to away, since the
// last sweep
func (p *presenceBook) sweep() []int64 {
	p.mu.Lock()
	defer p.mu.Unlock()
	var changed []int64
	for workspaceID, room := range p.seen {
		moved := false
		for id, seats := range room {
			// how they stood with the pages that just ran out still counted
			// as they last spoke, and how they stand without them
			wasAway := true
			for _, s := range seats {
				wasAway = wasAway && s.idle
			}
			for name, s := range seats {
				if p.now().Sub(s.last) > presenceLife {
					delete(seats, name)
				}
			}
			here, away := p.standing(seats)
			if !here || away != wasAway {
				moved = true
			}
			if len(seats) == 0 {
				delete(room, id)
			}
		}
		if moved {
			changed = append(changed, workspaceID)
		}
		if len(room) == 0 {
			delete(p.seen, workspaceID)
		}
	}
	return changed
}

func presenceOf(workspaceID int64) Presence {
	return Presence{Online: presence.online(workspaceID), Away: presence.away(workspaceID)}
}

func pushPresence(workspaceID int64) {
	//borgo:topic workspace:{id}
	if err := borgo.Push(topicOf("workspace:", workspaceID), "presence", presenceOf(workspaceID)); err != nil {
		log.Printf("push presence: %v", err)
	}
}

// what a page said with its beat: a few bytes, or nothing
func readBeat(r *http.Request) Beat {
	var b Beat
	raw, err := io.ReadAll(io.LimitReader(r.Body, 512))
	if err != nil || len(raw) == 0 || json.Unmarshal(raw, &b) != nil {
		return Beat{}
	}
	if len(b.Tab) > 40 {
		b.Tab = b.Tab[:40]
	}
	return b
}

//borgo:route POST /api/w/{workspace}/presence
func heartbeat(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	// the page beats every twenty seconds, once more when it is looked at
	// or put away, and when its person comes back to it
	if !throttleUser(w, me.UserID, "beat", 40, time.Minute, "slow down a little") {
		return
	}
	if presence.beat(m.WorkspaceID, me.UserID, readBeat(r)) {
		pushPresence(m.WorkspaceID)
	}
	borgo.JSON(w, http.StatusOK, presenceOf(m.WorkspaceID))
}

func init() {
	go func() {
		for range time.Tick(presenceBeat / 2) {
			for _, workspaceID := range presence.sweep() {
				pushPresence(workspaceID)
			}
		}
	}()
}
