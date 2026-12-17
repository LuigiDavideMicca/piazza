package api

import (
	"context"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

// A mention or a direct message reaches whoever is in the room at once, and
// whoever has a tab open as a notification. Whoever has closed the tab
// learned of it the next time they came back, which for a chat a small team
// checks twice a day is hours. When this server sends mail, they get a
// letter: once, with what was said and where to answer it.
//
// It is sent to an address its owner confirmed, to somebody who is not here
// now, about a room they did not mute, and not again for the same room
// before a while has passed - a conversation is one letter, not one for each
// line of it.

type NotificationChoice struct {
	Email bool `json:"email"`
}

//borgo:route PUT /api/profile/notifications
func setNotifications(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	if !throttleUser(w, me.UserID, "profile", 60, time.Hour, "that is a lot of changes") {
		return
	}
	in, err := borgo.Bind[NotificationChoice](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if _, err := db.DB.ExecContext(r.Context(), `update users set notify_email = $1 where id = $2`, in.Email, me.UserID); err != nil {
		fail(w, http.StatusInternalServerError, "could not save that")
		return
	}
	borgo.JSON(w, http.StatusOK, in)
}

func itoa(n int64) string { return strconv.FormatInt(n, 10) }

// how long after a letter about a room before another one about it
const letterEvery = 15 * time.Minute

type letterBook struct {
	mu   sync.Mutex
	sent map[[2]int64]time.Time
}

var letters = &letterBook{sent: map[[2]int64]time.Time{}}

// due reports whether a letter to this person about this room may go now,
// and marks it sent if so.
func (b *letterBook) due(userID, channelID int64, now time.Time) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	key := [2]int64{userID, channelID}
	if last, ok := b.sent[key]; ok && now.Sub(last) < letterEvery {
		return false
	}
	// memory is bounded before the interval is exact
	if len(b.sent) > 20_000 {
		for k, at := range b.sent {
			if now.Sub(at) >= letterEvery {
				delete(b.sent, k)
			}
		}
		if len(b.sent) > 20_000 {
			b.sent = map[[2]int64]time.Time{}
		}
	}
	b.sent[key] = now
	return true
}

// excerpt is the start of what was said, on one line a mail client will not
// reflow into something else
func excerpt(body string) string {
	body = strings.Join(strings.Fields(body), " ")
	if utf8.RuneCountInString(body) <= 400 {
		return body
	}
	return string([]rune(body)[:400]) + "…"
}

// / notifyAbsent writes to whoever a message was for and who is not here to
// see it: the people it mentions, and in a direct conversation the other
// side. The letters are jobs, written before it returns: they are sent
// after the request, and a relay that is down, or a restart, delays them
// and loses none.
func notifyAbsent(ctx context.Context, c Channel, workspaceID int64, slug string, msg Message, author Me, readers map[int64]string, mentions map[int64]bool, quiet map[int64]bool) {
	if !mailEnabled() {
		return
	}
	// here to see it: looking at a page of this workspace, and touching it
	here := presence.attentive(workspaceID)
	var absent []int64
	for reader := range readers {
		if reader == author.UserID || here[reader] || quiet[reader] {
			continue
		}
		if mentions[reader] || c.Kind == "dm" {
			absent = append(absent, reader)
		}
	}
	if len(absent) == 0 {
		return
	}
	// the request may be gone by now: what it said is still to be told
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 20*time.Second)
	defer cancel()
	var workspace string
	if err := db.DB.QueryRowContext(ctx, `select name from workspaces where id = $1`, workspaceID).Scan(&workspace); err != nil {
		return
	}
	rows, err := db.DB.QueryContext(ctx,
		`select u.id, u.email, coalesce(cm.muted, false), coalesce(cm.notify, 'all'), `+tongueOf("u")+`, u.notify_detail,
		        coalesce((select w.notify_detail from workspaces w where w.id = $3), 'full')
		   from users u left join channel_members cm on cm.user_id = u.id and cm.channel_id = $2
		  where u.id = any($1) and u.notify_email and u.email_verified_at is not null and u.suspended_at is null`,
		absent, c.ID, workspaceID)
	if err != nil {
		borgo.LogContext(ctx).Error("notify", "err", err)
		return
	}
	type reader struct {
		id                  int64
		email, code, detail string
	}
	var to []reader
	now := time.Now()
	for rows.Next() {
		var r reader
		var muted bool
		var level, own, floor string
		if err := rows.Scan(&r.id, &r.email, &muted, &level, &r.code, &own, &floor); err != nil {
			break
		}
		// a letter crosses a mail relay as it is written: it says the least
		// of what its reader, the workspace and the instance allow
		r.detail = strictest(own, floor, instance.notifyDetail)
		// a room told to ring for nothing writes no letters either
		if level == "nothing" {
			continue
		}
		// a muted room rings for nothing but a mention, here as in the tab
		if muted && !mentions[r.id] {
			continue
		}
		if !letters.due(r.id, c.ID, now) {
			continue
		}
		to = append(to, r)
	}
	rows.Close()
	said := excerpt(msg.Body)
	url := link("/w/" + slug + "/c/" + itoa(c.ID) + "#m-" + itoa(msg.ID))
	for _, r := range to {
		l := mentionLetter(r.code, r.detail, author.DisplayName, c.Name, c.Kind == "dm", workspace, said, url)
		err := sendMail(ctx, db.DB, "mention:"+itoa(msg.ID)+":"+itoa(r.id), r.email, l.Subject, l.Body)
		if err != nil {
			borgo.LogContext(ctx).Error(fmt.Sprintf("notify: the letter about message %d to user %d was not written", msg.ID, r.id), "err", err)
		}
	}
}
