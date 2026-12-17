package api

import (
	"context"
	"net/http"
	"sync"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

// What a notification says. A note to a closed browser is sealed for that
// browser alone, and still ends on a lock screen; a letter crosses a mail
// relay as it is written. So how much either says is a choice, made three
// times: by whoever runs the instance (NOTIFY_DETAIL_MAX), by the owner or
// an admin of a workspace, and by each person for themselves. The most
// private of the three is what is written - nobody can ask for more than
// the other two allow, and anybody can ask for less.
const (
	// who wrote, where, and the first words of it
	detailFull = "full"
	// who wrote and where, and nothing of what was said
	detailSender = "sender"
	// that something waits
	detailHidden = "hidden"
)

var detailRank = map[string]int{detailFull: 0, detailSender: 1, detailHidden: 2}

func isDetail(d string) bool {
	_, ok := detailRank[d]
	return ok
}

// the most private of the choices. One that is not a choice at all - a
// column read wrong, a table from the future - counts as the most private:
// saying too little is the mistake that can be forgiven
func strictest(choices ...string) string {
	out := detailFull
	for _, c := range choices {
		if !isDetail(c) {
			return detailHidden
		}
		if detailRank[c] > detailRank[out] {
			out = c
		}
	}
	return out
}

// what a notification about a workspace may say to each of these people.
// Somebody who could not be asked about is told the least
func detailsFor(ctx context.Context, workspaceID int64, ids []int64) map[int64]string {
	out := map[int64]string{}
	for _, id := range ids {
		out[id] = detailHidden
	}
	if len(ids) == 0 {
		return out
	}
	rows, err := db.DB.QueryContext(ctx,
		`select u.id, u.notify_detail, coalesce((select w.notify_detail from workspaces w where w.id = $2), 'full')
		   from users u where u.id = any($1)`, ids, workspaceID)
	if err != nil {
		borgo.LogContext(ctx).Error("notify detail", "err", err)
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var own, floor string
		if rows.Scan(&id, &own, &floor) == nil {
			out[id] = strictest(own, floor, instance.notifyDetail)
		}
	}
	return out
}

func detailFor(ctx context.Context, workspaceID, userID int64) string {
	return detailsFor(ctx, workspaceID, []int64{userID})[userID]
}

type NotifyDetail struct {
	// full, sender or hidden: what was chosen here
	Detail string `json:"detail"`
	// the most this choice can ask for: what stands above it allows no more
	Most string `json:"most"`
}

//borgo:route PUT /api/profile/notify-detail
func setNotifyDetail(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	if !throttleUser(w, me.UserID, "profile", 60, time.Hour, "that is a lot of changes") {
		return
	}
	in, err := borgo.Bind[NotifyDetail](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if !isDetail(in.Detail) {
		failField(w, http.StatusBadRequest, "detail", "choose what a notification says: everything, who and where, or only that something waits")
		return
	}
	// kept as chosen even where the instance allows less: the choice is the
	// person's, and what is written is the most private of the two
	if _, err := db.DB.ExecContext(r.Context(), `update users set notify_detail = $1 where id = $2`, in.Detail, me.UserID); err != nil {
		fail(w, http.StatusInternalServerError, "could not save that")
		return
	}
	borgo.JSON(w, http.StatusOK, NotifyDetail{Detail: in.Detail, Most: instance.notifyDetail})
}

//borgo:route GET /api/w/{workspace}/notify-detail
func readWorkspaceNotifyDetail(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleAdmin)
	if !ok {
		return
	}
	out := NotifyDetail{Most: instance.notifyDetail}
	if err := db.DB.QueryRowContext(r.Context(), `select notify_detail from workspaces where id = $1`, m.WorkspaceID).Scan(&out.Detail); err != nil {
		fail(w, http.StatusInternalServerError, "could not read that")
		return
	}
	borgo.JSON(w, http.StatusOK, out)
}

//borgo:route PUT /api/w/{workspace}/notify-detail
func setWorkspaceNotifyDetail(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleAdmin)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "workspace-settings", 60, time.Hour, "that is a lot of changes") {
		return
	}
	in, err := borgo.Bind[NotifyDetail](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if !isDetail(in.Detail) {
		failField(w, http.StatusBadRequest, "detail", "choose what a notification says: everything, who and where, or only that something waits")
		return
	}
	if _, err := db.DB.ExecContext(r.Context(), `update workspaces set notify_detail = $1 where id = $2`, in.Detail, m.WorkspaceID); err != nil {
		fail(w, http.StatusInternalServerError, "could not save that")
		return
	}
	what := map[string]string{
		detailFull:   "notifications may say what was written",
		detailSender: "notifications say who wrote and where, not what",
		detailHidden: "notifications say only that something waits",
	}[in.Detail]
	noted(r, m.WorkspaceID, "notifications", what)
	audit(r, Event{Kind: "settings.changed", Workspace: m.WorkspaceID, Target: what})
	borgo.JSON(w, http.StatusOK, NotifyDetail{Detail: in.Detail, Most: instance.notifyDetail})
}

// What waits for a person, across every workspace they are in: what rings
// for them and they have not read - where they were named, and what was
// written to them face to face. It is the number on the app's icon, and
// what a note to a closed browser carries to set it.
type Waiting struct {
	Count int `json:"count"`
	// the newest note this server sent this person's closed browsers, when
	// it is still unread: an iPhone that was tapped on a notification does
	// not always open what it was about (WebKit bug 268797), and the app
	// offers it when it comes to the front. Nothing more than the note said
	Latest *WaitingNote `json:"latest,omitempty"`
}

type WaitingNote struct {
	Title string    `json:"title"`
	URL   string    `json:"url"`
	At    time.Time `json:"at"`
}

type waitingBook struct {
	mu     sync.Mutex
	counts map[int64]countedAt
	notes  map[int64]WaitingNote
}

type countedAt struct {
	n  int
	at time.Time
}

var waitingKept = &waitingBook{counts: map[int64]countedAt{}, notes: map[int64]WaitingNote{}}

// how long a count is good for when it is asked for a note: a message to a
// room of a hundred is a hundred notes, and one count for each of them
const waitingFresh = 3 * time.Second

func (b *waitingBook) bound() {
	if len(b.counts) > 20_000 {
		b.counts = map[int64]countedAt{}
	}
	if len(b.notes) > 20_000 {
		b.notes = map[int64]WaitingNote{}
	}
}

func (b *waitingBook) noted(userID int64, n WaitingNote) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.bound()
	b.notes[userID] = n
	delete(b.counts, userID)
}

func (b *waitingBook) forget(userID int64) {
	b.mu.Lock()
	defer b.mu.Unlock()
	delete(b.notes, userID)
	delete(b.counts, userID)
}

func (b *waitingBook) latest(userID int64) *WaitingNote {
	b.mu.Lock()
	defer b.mu.Unlock()
	n, ok := b.notes[userID]
	if !ok || time.Since(n.At) > 12*time.Hour {
		delete(b.notes, userID)
		return nil
	}
	return &n
}

// waitingCount is the number for the icon. fresh asks the database; without
// it a count made a moment ago is good enough
func waitingCount(ctx context.Context, userID int64, fresh bool) (int, error) {
	if !fresh {
		waitingKept.mu.Lock()
		kept, ok := waitingKept.counts[userID]
		waitingKept.mu.Unlock()
		if ok && time.Since(kept.at) < waitingFresh {
			return kept.n, nil
		}
	}
	rows, err := db.DB.QueryContext(ctx,
		`select mem.workspace_id, mem.role from memberships mem
		   join users u on u.id = mem.user_id and u.suspended_at is null
		  where mem.user_id = $1 and `+presentMem+` order by mem.workspace_id limit 200`, userID)
	if err != nil {
		return 0, err
	}
	var mine []Membership
	for rows.Next() {
		m := Membership{UserID: userID}
		if err := rows.Scan(&m.WorkspaceID, &m.Role); err != nil {
			rows.Close()
			return 0, err
		}
		mine = append(mine, m)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}
	total := 0
	for _, m := range mine {
		rooms, err := channelsFor(ctx, m)
		if err != nil {
			return 0, err
		}
		for _, c := range rooms {
			if c.Archived || c.Notify == "nothing" {
				continue
			}
			// a conversation face to face rings with every line, unless it
			// was muted; a room rings where it names its reader
			if c.Kind == "dm" && !c.Muted {
				total += c.Unread
			} else {
				total += c.Mentions
			}
		}
		threads, err := threadCounts(ctx, m)
		if err != nil {
			return 0, err
		}
		total += threads.Mentions
	}
	waitingKept.mu.Lock()
	waitingKept.bound()
	waitingKept.counts[userID] = countedAt{n: total, at: time.Now()}
	waitingKept.mu.Unlock()
	return total, nil
}

//borgo:route GET /api/waiting
func readWaiting(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	// asked when the app is opened or comes to the front, and after
	// something is read
	if !throttleUser(w, me.UserID, "waiting", 60, time.Minute, "slow down a little") {
		return
	}
	n, err := waitingCount(r.Context(), me.UserID, true)
	if err != nil {
		borgo.Log(r).Error("waiting", "err", err)
		fail(w, http.StatusInternalServerError, "could not count what waits")
		return
	}
	out := Waiting{Count: n}
	// nothing waits: whatever the last note was about has been read
	if n == 0 {
		waitingKept.forget(me.UserID)
	} else {
		out.Latest = waitingKept.latest(me.UserID)
	}
	w.Header().Set("Cache-Control", "no-store")
	borgo.JSON(w, http.StatusOK, out)
}
