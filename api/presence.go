package api

import (
	"log"
	"net/http"
	"sort"
	"sync"
	"time"

	"github.com/LuigiDavideMicca/borgo"
)

// Who is in the square right now. The relay counts the sockets on a topic
// and says nothing about whose they are, so presence is a heartbeat the page
// sends while it is open, held in this process: one instance, like the relay.
type Presence struct {
	Online []int64 `json:"online"`
}

const (
	presenceBeat = 20 * time.Second
	presenceLife = 50 * time.Second
)

type presenceBook struct {
	mu   sync.Mutex
	seen map[int64]map[int64]time.Time
}

var presence = &presenceBook{seen: map[int64]map[int64]time.Time{}}

// true when this beat is the one that brought them in
func (p *presenceBook) beat(workspaceID, userID int64) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	room := p.seen[workspaceID]
	if room == nil {
		room = map[int64]time.Time{}
		p.seen[workspaceID] = room
	}
	last, was := room[userID]
	room[userID] = time.Now()
	return !was || time.Since(last) > presenceLife
}

func (p *presenceBook) leave(workspaceID, userID int64) {
	p.mu.Lock()
	defer p.mu.Unlock()
	delete(p.seen[workspaceID], userID)
}

func (p *presenceBook) online(workspaceID int64) []int64 {
	p.mu.Lock()
	defer p.mu.Unlock()
	out := []int64{}
	for id, last := range p.seen[workspaceID] {
		if time.Since(last) <= presenceLife {
			out = append(out, id)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i] < out[j] })
	return out
}

// the workspaces somebody went quiet in since the last sweep
func (p *presenceBook) sweep() []int64 {
	p.mu.Lock()
	defer p.mu.Unlock()
	var changed []int64
	for workspaceID, room := range p.seen {
		for id, last := range room {
			if time.Since(last) > presenceLife {
				delete(room, id)
				changed = append(changed, workspaceID)
			}
		}
		if len(room) == 0 {
			delete(p.seen, workspaceID)
		}
	}
	return changed
}

func pushPresence(workspaceID int64) {
	//borgo:topic workspace:{id}
	if err := borgo.Push(topicOf("workspace:", workspaceID), "presence", Presence{Online: presence.online(workspaceID)}); err != nil {
		log.Printf("push presence: %v", err)
	}
}

//borgo:route POST /api/w/{workspace}/presence
func heartbeat(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	// the page beats every twenty seconds, and once more when it is looked at
	if !throttleUser(w, me.UserID, "beat", 30, time.Minute, "slow down a little") {
		return
	}
	if presence.beat(m.WorkspaceID, me.UserID) {
		pushPresence(m.WorkspaceID)
	}
	borgo.JSON(w, http.StatusOK, Presence{Online: presence.online(m.WorkspaceID)})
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
