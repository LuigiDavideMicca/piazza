package api

import (
	"context"
	"net/http"
	"time"
	"unicode/utf8"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/access"
	"piazza/db"
	"piazza/thread"
)

// What people do with a message besides reading it: keep it for later, put
// it back among the unread, carry it to another room, look at what it said
// before it was edited, and hear of the answers under it.

// savedAmong is which of these messages the reader kept. A failure is an
// empty answer: a mark that does not show is not worth a page that does not
func savedAmong(ctx context.Context, userID int64, messages []Message) []int64 {
	out := []int64{}
	if len(messages) == 0 {
		return out
	}
	ids := make([]int64, len(messages))
	for i, m := range messages {
		ids[i] = m.ID
	}
	rows, err := db.DB.QueryContext(ctx, `select message_id from saved where user_id = $1 and message_id = any($2)`, userID, ids)
	if err != nil {
		borgo.LogContext(ctx).Error("saved among", "err", err)
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			out = append(out, id)
		}
	}
	return out
}

type SaveToggle struct {
	Saved bool `json:"saved"`
}

//borgo:route POST /api/w/{workspace}/channels/{channel}/messages/{message}/save
func saveMessage(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "save", 120, time.Minute, "slow down a little") {
		return
	}
	msg, ok := messageParam(w, r, c)
	if !ok {
		return
	}
	in, err := borgo.Bind[SaveToggle](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	query := `delete from saved where user_id = $1 and message_id = $2`
	if in.Saved {
		query = `insert into saved (user_id, message_id) values ($1, $2) on conflict do nothing`
	}
	if _, err := db.DB.ExecContext(r.Context(), query, me.UserID, msg.ID); err != nil {
		fail(w, http.StatusInternalServerError, "could not keep the message")
		return
	}
	borgo.JSON(w, http.StatusOK, SaveToggle{Saved: in.Saved})
}

// a message with the room it is in: what a list across rooms shows
type Found struct {
	Message     Message `json:"message"`
	ChannelName string  `json:"channelName"`
	ChannelKind string  `json:"channelKind"`
}

type FoundList struct {
	Items []Found `json:"items"`
}

// across rooms means across the rooms this person can read today: the same
// rule as readableChannel, as a join. A public room they left is among
// them - what was kept, a file, a word searched for, a reminder are found
// wherever they may still be read
const readableJoin = `
  join channels c on c.id = m.channel_id and c.workspace_id = $1
  join memberships mem on mem.workspace_id = c.workspace_id and mem.user_id = $2 and ` + presentMem + `
  left join channel_members cm on cm.channel_id = c.id and cm.user_id = $2`

const readableWhere = ` m.deleted_at is null and ` + access.ReadableSQL

func foundList(ctx context.Context, query string, args ...any) ([]Found, error) {
	rows, err := db.DB.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Found{}
	for rows.Next() {
		var f Found
		if err := scanMessage(rows, &f.Message, &f.ChannelName, &f.ChannelKind); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	messages := make([]Message, len(out))
	for i := range out {
		messages[i] = out[i].Message
	}
	if err := decorate(ctx, messages); err != nil {
		return nil, err
	}
	for i := range out {
		out[i].Message = messages[i]
	}
	return out, nil
}

//borgo:route GET /api/w/{workspace}/saved
func listSaved(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	items, err := foundList(r.Context(),
		`select `+messageColumns+`, c.name, c.kind`+messageJoins+readableJoin+`
		   join saved s on s.message_id = m.id and s.user_id = $2
		  where`+readableWhere+` order by s.created_at desc limit 200`, m.WorkspaceID, me.UserID)
	if err != nil {
		borgo.Log(r).Error("list saved", "err", err)
		fail(w, http.StatusInternalServerError, "could not read what you kept")
		return
	}
	borgo.JSON(w, http.StatusOK, FoundList{Items: items})
}

// Everything that names one person in a workspace, in one place: where
// they were named, or called with a room or by one of their words, and have
// not read yet. What was said in a room waits until they read the room;
// what was said in a thread, until they open the thread. An answer that
// does not name them, in a thread they follow, waits among their threads
// and not here.
//
//borgo:route GET /api/w/{workspace}/inbox
func inbox(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	items, err := foundList(r.Context(),
		`select `+messageColumns+`, c.name, c.kind`+messageJoins+readableJoin+`
		   join mentions mt on mt.message_id = m.id and mt.user_id = $2
		   left join thread_follows tf on tf.root_id = m.thread_root and tf.user_id = $2
		  where`+readableWhere+`
		    and ((m.thread_root is not null and not m.also_in_room) or m.created_at > coalesce(cm.last_read_at, mem.created_at))
		    and (m.thread_root is null or m.also_in_room or m.id > coalesce(tf.read_upto, 0))
		  order by m.id desc limit 200`, m.WorkspaceID, me.UserID)
	if err != nil {
		borgo.Log(r).Error("inbox", "err", err)
		fail(w, http.StatusInternalServerError, "could not read what is waiting")
		return
	}
	borgo.JSON(w, http.StatusOK, FoundList{Items: items})
}

// Back among the unread, from this message on: for what was opened and not
// dealt with.
//
//borgo:route POST /api/w/{workspace}/channels/{channel}/messages/{message}/unread
func markUnread(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "read", 240, time.Minute, "slow down a little") {
		return
	}
	msg, ok := messageParam(w, r, c)
	if !ok {
		return
	}
	// an answer that stays in its thread puts the thread back among the
	// unread, from itself on: the room never counted it
	query, args := `insert into channel_members (channel_id, user_id, last_read_at)
		 select $1, $2, created_at - interval '1 microsecond' from messages where id = $3
		 on conflict (channel_id, user_id) do update set last_read_at = excluded.last_read_at`, []any{c.ID, me.UserID, msg.ID}
	if msg.ThreadRoot != 0 && !msg.AlsoInRoom {
		query, args = `insert into thread_follows (root_id, user_id, read_upto) values ($1, $2, $3)
		 on conflict (root_id, user_id) do update set read_upto = excluded.read_upto`, []any{msg.ThreadRoot, me.UserID, msg.ID - 1}
	}
	if _, err := db.DB.ExecContext(r.Context(), query, args...); err != nil {
		fail(w, http.StatusInternalServerError, "could not mark it unread")
		return
	}
	userChanged(me.UserID, r.PathValue("workspace"))
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

type ForwardTo struct {
	ChannelID int64  `json:"channelId"`
	Body      string `json:"body"`
}

const forwardExcerpt = 2000

// Carried to another room this person can write in, with what it said and
// who said it where. A copy: an edit or a deletion there does not reach it.
//
//borgo:route POST /api/w/{workspace}/channels/{channel}/messages/{message}/forward
func forwardMessage(w http.ResponseWriter, r *http.Request) {
	me, m, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "say", 20, 10*time.Second, "slow down a little") {
		return
	}
	msg, ok := messageParam(w, r, c)
	if !ok {
		return
	}
	in, err := borgo.Bind[ForwardTo](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	to, err := readableChannel(r.Context(), in.ChannelID, m)
	if err != nil {
		failField(w, http.StatusNotFound, "channelId", "no such room")
		return
	}
	if to.Archived {
		failField(w, http.StatusForbidden, "channelId", "that room is archived")
		return
	}
	if why := mayNotWrite(r.Context(), to, m); why != "" {
		failField(w, http.StatusForbidden, "channelId", why)
		return
	}
	carried := Forwarded{Author: msg.DisplayName, Body: msg.Body, Room: "#" + c.Name}
	if c.Kind == "dm" {
		carried.Room = "a direct conversation"
	}
	// carried twice is still its first author's words
	if msg.Forward != nil && msg.Body == "" {
		carried = *msg.Forward
	}
	if carried.Body == "" && len(msg.Attachments) > 0 {
		carried.Body = "(a file: " + msg.Attachments[0].Filename + ")"
	}
	if utf8.RuneCountInString(carried.Body) > forwardExcerpt {
		carried.Body = string([]rune(carried.Body)[:forwardExcerpt]) + "…"
	}
	sent, no := say(r.Context(), to, r.PathValue("workspace"), me, m.Role, saying{Body: in.Body, Forward: &carried})
	if no != nil {
		refuse(w, no.status, ErrorBody{Error: no.message, Field: no.field})
		return
	}
	borgo.JSON(w, http.StatusCreated, sent)
}

type PastBody struct {
	Body       string    `json:"body"`
	ReplacedAt time.Time `json:"replacedAt"`
}

type EditHistory struct {
	// oldest first: what it said, and when that stopped being what it says
	Edits []PastBody `json:"edits"`
}

//borgo:route GET /api/w/{workspace}/channels/{channel}/messages/{message}/edits
func listEdits(w http.ResponseWriter, r *http.Request) {
	_, _, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	msg, ok := messageParam(w, r, c)
	if !ok {
		return
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select body, replaced_at from message_edits where message_id = $1 order by id limit 100`, msg.ID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the edits")
		return
	}
	defer rows.Close()
	out := EditHistory{Edits: []PastBody{}}
	for rows.Next() {
		var p PastBody
		if err := rows.Scan(&p.Body, &p.ReplacedAt); err != nil {
			fail(w, http.StatusInternalServerError, "could not read the edits")
			return
		}
		out.Edits = append(out.Edits, p)
	}
	borgo.JSON(w, http.StatusOK, out)
}

type FollowToggle struct {
	Following bool `json:"following"`
}

// Asked of any message of a conversation; kept on the one that started it.
//
//borgo:route POST /api/w/{workspace}/channels/{channel}/messages/{message}/follow
func followThread(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "save", 120, time.Minute, "slow down a little") {
		return
	}
	msg, ok := messageParam(w, r, c)
	if !ok {
		return
	}
	in, err := borgo.Bind[FollowToggle](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	root := msg.ThreadRoot
	if root == 0 {
		root = msg.ID
	}
	// whoever asks to follow starts from what is said next: what is there
	// already they have before their eyes
	var last int64
	if err := db.DB.QueryRowContext(r.Context(), `select coalesce(max(id), 0) from messages where thread_root = $1`, root).Scan(&last); err != nil {
		fail(w, http.StatusInternalServerError, "could not follow the conversation")
		return
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`insert into thread_follows (root_id, user_id, following, read_upto) values ($1, $2, $3, $4)
		 on conflict (root_id, user_id) do update set following = excluded.following`, root, me.UserID, in.Following, thread.ReadFrom(thread.Chose, last)); err != nil {
		fail(w, http.StatusInternalServerError, "could not follow the conversation")
		return
	}
	borgo.JSON(w, http.StatusOK, FollowToggle{Following: in.Following})
}
