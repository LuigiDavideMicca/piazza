package api

import (
	"context"
	"database/sql"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/access"
	"piazza/db"
	"piazza/linkpreview"
	"piazza/query"
)

type Reaction struct {
	Emoji   string  `json:"emoji"`
	UserIDs []int64 `json:"userIds"`
}

// the message another one answers, as much of it as a quote shows
type Quote struct {
	ID          int64  `json:"id"`
	DisplayName string `json:"displayName"`
	Body        string `json:"body"`
}

type Message struct {
	ID          int64      `json:"id"`
	ChannelID   int64      `json:"channelId"`
	UserID      int64      `json:"userId"`
	Username    string     `json:"username"`
	DisplayName string     `json:"displayName"`
	Avatar      string     `json:"avatar"`
	Body        string     `json:"body"`
	CreatedAt   time.Time  `json:"createdAt"`
	EditedAt    *time.Time `json:"editedAt"`
	Pinned      bool       `json:"pinned"`
	ReplyTo     *Quote     `json:"replyTo"`
	// how many messages answer this one directly: what "3 answers" under it counts
	Answers     int          `json:"answers"`
	Attachments []Attachment `json:"attachments"`
	Reactions   []Reaction   `json:"reactions"`
	// set on a message carried here from another room
	Forward *Forwarded `json:"forward"`
	// set on a message that asks a question with choices
	Poll *Poll `json:"poll"`
	// what the pages it links to say of themselves
	Previews []linkpreview.Preview `json:"previews"`
	// it says @channel or @here, and whoever wrote it may not call the room:
	// it rang nobody, and is shown as the plain words it is
	CallRefused bool `json:"callRefused"`
	// set on the line a call leaves in its room: api/voice.go
	Voice *VoiceNote `json:"voice"`
}

// what a carried message said where it was said, as it was then
type Forwarded struct {
	Author string `json:"author"`
	Body   string `json:"body"`
	Room   string `json:"room"`
}

type MessageList struct {
	Messages []Message `json:"messages"`
	// older messages exist before the first one returned
	HasMore bool `json:"hasMore"`
	// newer ones exist after the last: the page is a window into the room's
	// past, not its end
	HasNewer bool `json:"hasNewer"`
	// which of these the reader has kept for later
	Saved []int64 `json:"saved"`
}

type NewMessage struct {
	Body        string   `json:"body"`
	Attachments []string `json:"attachments"`
	ReplyTo     int64    `json:"replyTo"`
}

type PinToggle struct {
	Pinned bool `json:"pinned"`
}

type MessageEdit struct {
	Body string `json:"body"`
}

type MessageRef struct {
	ID int64 `json:"id"`
}

type ReactionUpdate struct {
	ID        int64      `json:"id"`
	Reactions []Reaction `json:"reactions"`
}

type ReactionToggle struct {
	Emoji string `json:"emoji"`
}

type Typing struct {
	UserID      int64  `json:"userId"`
	DisplayName string `json:"displayName"`
}

// what the frame of another page needs to know: something was said there
type Activity struct {
	Workspace string `json:"workspace"`
	ChannelID int64  `json:"channelId"`
	Mention   bool   `json:"mention"`
	// the person this is told to asked not to be rung now: counted, not rung
	Quiet bool `json:"quiet"`
}

type ReadMark struct {
	ChannelID int64 `json:"channelId"`
}

const (
	maxBody        = 8000
	maxAttachments = 10
)

// a reaction is an emoji: no letters, digits, spaces or markup, and short.
// What it looks like is the font's business; that it is not text is ours
func isEmoji(s string) bool {
	if s == "" || len(s) > 40 || !utf8.ValidString(s) {
		return false
	}
	seen := false
	for _, r := range s {
		switch {
		case r == 0x200d || r == 0xfe0f || (r >= 0x1f3fb && r <= 0x1f3ff) || (r >= 0xe0020 && r <= 0xe007f):
		case r >= 0x1f000 && r <= 0x1faff, r >= 0x2190 && r <= 0x2bff, r >= 0x1f1e6 && r <= 0x1f1ff, r == 0xa9, r == 0xae, r == 0x203c, r == 0x2049, r == 0x2122, r == 0x2139, r >= 0x3030 && r <= 0x303d, r == 0x3297, r == 0x3299:
			seen = true
		default:
			return false
		}
	}
	return seen
}

const messageColumns = `m.id, m.channel_id, coalesce(m.user_id, 0), coalesce(u.username, 'deleted'),
       coalesce(u.display_name, 'deleted user'), coalesce(u.avatar, ''), m.body, m.created_at, m.edited_at,
       m.pinned_at is not null, coalesce(p.id, 0), coalesce(pu.display_name, 'deleted user'), coalesce(left(p.body, 160), ''),
       m.fwd_author, m.fwd_body, m.fwd_room, m.call_refused`

const messageJoins = `
  from messages m
  left join users u on u.id = m.user_id
  left join messages p on p.id = m.reply_to and p.deleted_at is null
  left join users pu on pu.id = p.user_id`

const messageSelect = `select ` + messageColumns + messageJoins

func scanMessage(row interface{ Scan(...any) error }, m *Message, more ...any) error {
	var q Quote
	var f Forwarded
	if err := row.Scan(append([]any{&m.ID, &m.ChannelID, &m.UserID, &m.Username, &m.DisplayName, &m.Avatar, &m.Body,
		&m.CreatedAt, &m.EditedAt, &m.Pinned, &q.ID, &q.DisplayName, &q.Body, &f.Author, &f.Body, &f.Room, &m.CallRefused}, more...)...); err != nil {
		return err
	}
	if f.Author != "" {
		m.Forward = &f
	}
	m.Avatar = avatarURL(m.Avatar)
	if q.ID != 0 {
		m.ReplyTo = &q
	}
	return nil
}

// attachments and reactions for a page of messages, in two queries however
// long the page is
func decorate(ctx context.Context, messages []Message) error {
	if len(messages) == 0 {
		return nil
	}
	at := map[int64]*Message{}
	ids := make([]int64, 0, len(messages))
	for i := range messages {
		messages[i].Attachments, messages[i].Reactions = []Attachment{}, []Reaction{}
		messages[i].Previews = []linkpreview.Preview{}
		at[messages[i].ID] = &messages[i]
		ids = append(ids, messages[i].ID)
	}
	rows, err := db.DB.QueryContext(ctx,
		`select message_id, id, channel_id, filename, mime, bytes from attachments
		  where message_id = any($1) order by created_at, id`, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var mid int64
		var a Attachment
		if err := rows.Scan(&mid, &a.ID, &a.ChannelID, &a.Filename, &a.Mime, &a.Bytes); err != nil {
			return err
		}
		a.URL = attachmentURL(a.ID)
		at[mid].Attachments = append(at[mid].Attachments, a)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	answers, err := db.DB.QueryContext(ctx,
		`select reply_to, count(*) from messages
		  where reply_to = any($1) and deleted_at is null group by reply_to`, ids)
	if err != nil {
		return err
	}
	defer answers.Close()
	for answers.Next() {
		var mid int64
		var n int
		if err := answers.Scan(&mid, &n); err != nil {
			return err
		}
		at[mid].Answers = n
	}
	if err := answers.Err(); err != nil {
		return err
	}
	reacts, err := db.DB.QueryContext(ctx,
		`select message_id, emoji, user_id from reactions
		  where message_id = any($1) order by created_at, user_id`, ids)
	if err != nil {
		return err
	}
	defer reacts.Close()
	for reacts.Next() {
		var mid, uid int64
		var emoji string
		if err := reacts.Scan(&mid, &emoji, &uid); err != nil {
			return err
		}
		m := at[mid]
		found := false
		for i := range m.Reactions {
			if m.Reactions[i].Emoji == emoji {
				m.Reactions[i].UserIDs = append(m.Reactions[i].UserIDs, uid)
				found = true
			}
		}
		if !found {
			m.Reactions = append(m.Reactions, Reaction{Emoji: emoji, UserIDs: []int64{uid}})
		}
	}
	if err := reacts.Err(); err != nil {
		return err
	}
	if err := pollsFor(ctx, at, ids); err != nil {
		return err
	}
	if err := voiceNotes(ctx, at, ids); err != nil {
		return err
	}
	return pagePreviews(ctx, at, ids)
}

func loadMessage(ctx context.Context, channelID, id int64) (Message, error) {
	var m Message
	err := scanMessage(db.DB.QueryRowContext(ctx,
		messageSelect+` where m.id = $1 and m.channel_id = $2 and m.deleted_at is null`, id, channelID), &m)
	if err != nil {
		return Message{}, err
	}
	list := []Message{m}
	if err := decorate(ctx, list); err != nil {
		return Message{}, err
	}
	return list[0], nil
}

func messageParam(w http.ResponseWriter, r *http.Request, c Channel) (Message, bool) {
	id, err := strconv.ParseInt(r.PathValue("message"), 10, 64)
	if err != nil {
		fail(w, http.StatusBadRequest, "message id must be a number")
		return Message{}, false
	}
	m, err := loadMessage(r.Context(), c.ID, id)
	if err != nil {
		fail(w, http.StatusNotFound, "no such message")
		return Message{}, false
	}
	return m, true
}

func idQuery(r *http.Request, name string) (int64, bool, bool) {
	raw := r.URL.Query().Get(name)
	if raw == "" {
		return 0, false, true
	}
	n, err := strconv.ParseInt(raw, 10, 64)
	return n, true, err == nil && n > 0
}

// ?before=<id> pages back through history; ?after=<id> is what a tab that
// slept asks for when it wakes
//
//borgo:route GET /api/w/{workspace}/channels/{channel}/messages
func listMessages(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	before, hasBefore, okBefore := idQuery(r, "before")
	after, hasAfter, okAfter := idQuery(r, "after")
	around, hasAround, okAround := idQuery(r, "around")
	asked := 0
	for _, has := range []bool{hasBefore, hasAfter, hasAround} {
		if has {
			asked++
		}
	}
	if !okBefore || !okAfter || !okAround || asked > 1 {
		fail(w, http.StatusBadRequest, "before, after and around are message ids, and one at a time")
		return
	}
	limit := 50
	if raw := r.URL.Query().Get("limit"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > 200 {
			fail(w, http.StatusBadRequest, "limit must be between 1 and 200")
			return
		}
		limit = n
	}

	// the page a search hit, a pin or a quoted answer lands on: the message
	// with half the page before it and half after, each end saying whether
	// the room goes on past it. A message that was deleted, or is another
	// room's, is not there to land on - but its neighbours still are
	if hasAround {
		out, err := messagesAround(r.Context(), c.ID, around, limit)
		if err != nil {
			log.Printf("messages around: %v", err)
			fail(w, http.StatusInternalServerError, "could not read the messages")
			return
		}
		out.Saved = savedAmong(r.Context(), me.UserID, out.Messages)
		borgo.JSON(w, http.StatusOK, out)
		return
	}

	var rows *sql.Rows
	var err error
	switch {
	case hasAfter:
		rows, err = db.DB.QueryContext(r.Context(),
			messageSelect+` where m.channel_id = $1 and m.deleted_at is null and m.id > $2 order by m.id limit $3`,
			c.ID, after, limit+1)
	case hasBefore:
		rows, err = db.DB.QueryContext(r.Context(),
			messageSelect+` where m.channel_id = $1 and m.deleted_at is null and m.id < $2 order by m.id desc limit $3`,
			c.ID, before, limit+1)
	default:
		rows, err = db.DB.QueryContext(r.Context(),
			messageSelect+` where m.channel_id = $1 and m.deleted_at is null order by m.id desc limit $2`,
			c.ID, limit+1)
	}
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the messages")
		return
	}
	defer rows.Close()
	out := MessageList{Messages: []Message{}}
	for rows.Next() {
		var msg Message
		if err := scanMessage(rows, &msg); err != nil {
			fail(w, http.StatusInternalServerError, "could not read the messages")
			return
		}
		out.Messages = append(out.Messages, msg)
	}
	if hasAfter {
		// one more than asked for was read, to know whether the room goes on
		if len(out.Messages) > limit {
			out.Messages, out.HasNewer = out.Messages[:limit], true
		}
	} else {
		// and here, whether history does
		if len(out.Messages) > limit {
			out.Messages, out.HasMore = out.Messages[:limit], true
		}
		for i, j := 0, len(out.Messages)-1; i < j; i, j = i+1, j-1 {
			out.Messages[i], out.Messages[j] = out.Messages[j], out.Messages[i]
		}
	}
	if err := decorate(r.Context(), out.Messages); err != nil {
		log.Printf("decorate messages: %v", err)
		fail(w, http.StatusInternalServerError, "could not read the messages")
		return
	}
	out.Saved = savedAmong(r.Context(), me.UserID, out.Messages)
	borgo.JSON(w, http.StatusOK, out)
}

var mentionRe = access.MentionRe

// the readers of the channel a body names with @username. Somebody who
// cannot read the channel is not mentioned, however their name is spelled
func messagesAround(ctx context.Context, channelID, around int64, limit int) (MessageList, error) {
	older, newer := limit-limit/2, limit/2
	out := MessageList{Messages: []Message{}}
	read := func(query string, args ...any) ([]Message, error) {
		rows, err := db.DB.QueryContext(ctx, messageSelect+query, args...)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		var page []Message
		for rows.Next() {
			var msg Message
			if err := scanMessage(rows, &msg); err != nil {
				return nil, err
			}
			page = append(page, msg)
		}
		return page, rows.Err()
	}
	// the message itself is the last of the older half
	back, err := read(` where m.channel_id = $1 and m.deleted_at is null and m.id <= $2 order by m.id desc limit $3`, channelID, around, older+1)
	if err != nil {
		return out, err
	}
	if len(back) > older {
		back, out.HasMore = back[:older], true
	}
	for i := len(back) - 1; i >= 0; i-- {
		out.Messages = append(out.Messages, back[i])
	}
	ahead, err := read(` where m.channel_id = $1 and m.deleted_at is null and m.id > $2 order by m.id limit $3`, channelID, around, newer+1)
	if err != nil {
		return out, err
	}
	if len(ahead) > newer {
		ahead, out.HasNewer = ahead[:newer], true
	}
	out.Messages = append(out.Messages, ahead...)
	return out, decorate(ctx, out.Messages)
}

// calling is what a message does to a whole room: who it rings, and
// whether it asked to ring and was not let. @channel is everybody in the
// room, @here whoever of them is around now. Who may call is the
// workspace's to say and the room's to tighten: access.CallRoom, asked of
// may like every other permission. A guest, let into a room for one
// conversation, never may.
//
// From somebody who may not, the message is still said: refusing it would
// lose what they wrote over one word. It rings nobody for the call, it is
// marked, the pages show the word as plain text, and its author is told.
// The people it names one by one are named all the same.
func calling(ctx context.Context, c Channel, author Membership, body string, readers, inside map[int64]string) (who map[int64]bool, refused bool, err error) {
	who = map[int64]bool{}
	taken := map[string]bool{}
	for _, username := range readers {
		taken[username] = true
	}
	everyone, here := access.Calls(body, taken)
	if !everyone && !here {
		return who, false, nil
	}
	ok, err := may(ctx, author, access.CallRoom, &c)
	if err != nil {
		return nil, false, err
	}
	if !ok {
		return who, true, nil
	}
	if everyone {
		for id := range inside {
			who[id] = true
		}
		return who, false, nil
	}
	for _, id := range presence.online(c.WorkspaceID) {
		if _, in := inside[id]; in {
			who[id] = true
		}
	}
	return who, false, nil
}

// heard is who a message is for, and what it is to each of them. named are
// the people a letter may go to; who is everybody it counts as a mention
// for; hear is everybody told that something was said.
type heard struct {
	named, who  map[int64]bool
	hear        map[int64]string
	callRefused bool
}

// hearers decides all of it in one place, for a new message and for an
// edited one.
//
// A room's noise is for the people in it: the count of what is unread, the
// call to the whole room, a group's name, a word somebody asked to be
// called by, an answer in a conversation they follow. Somebody who left a
// public room gets none of those from it. One thing still reaches them: a
// message that names them, @username, written by somebody who wanted
// them. They may read the room, so it is not a way in; and a person asked
// for by name is not noise.
func hearers(ctx context.Context, c Channel, author Membership, body string) (heard, error) {
	var h heard
	reads, err := readers(ctx, c)
	if err != nil {
		return h, err
	}
	in, err := inside(ctx, c)
	if err != nil {
		return h, err
	}
	// by name: these are the people a letter may go to. A call to the whole
	// room rings in the room and writes to nobody
	h.named = mentioned(body, reads)
	// a group's name names each of its people who is in the room
	for id := range groupMentioned(ctx, c.WorkspaceID, body, in) {
		h.named[id] = true
	}
	// and so does a word somebody asked to be called by
	for id := range keywordCalled(ctx, c.WorkspaceID, body, in) {
		h.named[id] = true
	}
	delete(h.named, author.UserID)
	if h.who, h.callRefused, err = calling(ctx, c, author, body, reads, in); err != nil {
		return h, err
	}
	h.hear = map[int64]string{}
	for id, username := range in {
		h.hear[id] = username
	}
	for id := range h.named {
		h.who[id] = true
		h.hear[id] = reads[id]
	}
	return h, nil
}

func mentioned(body string, readers map[int64]string) map[int64]bool {
	byName := map[string]int64{}
	for id, username := range readers {
		byName[username] = id
	}
	out := map[int64]bool{}
	for _, match := range mentionRe.FindAllStringSubmatch(strings.ToLower(body), -1) {
		name := match[1]
		// "@ada." ends a sentence: the dot is punctuation unless a name has it
		for name != "" {
			if id, ok := byName[name]; ok {
				out[id] = true
				break
			}
			trimmed := strings.TrimRight(name, "._-")
			if trimmed == name {
				break
			}
			name = trimmed
		}
	}
	return out
}

func saveMentions(ctx context.Context, tx *sql.Tx, messageID int64, who map[int64]bool) error {
	if _, err := tx.ExecContext(ctx, `delete from mentions where message_id = $1`, messageID); err != nil {
		return err
	}
	for id := range who {
		if _, err := tx.ExecContext(ctx,
			`insert into mentions (message_id, user_id) values ($1, $2) on conflict do nothing`, messageID, id); err != nil {
			return err
		}
	}
	return nil
}

func touchRead(ctx context.Context, channelID, userID int64) error {
	_, err := db.DB.ExecContext(ctx,
		`insert into channel_members (channel_id, user_id, last_read_at) values ($1, $2, now())
		 on conflict (channel_id, user_id) do update set last_read_at = now()`, channelID, userID)
	return err
}

//borgo:route POST /api/w/{workspace}/channels/{channel}/messages
func postMessage(w http.ResponseWriter, r *http.Request) {
	me, m, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if c.Archived {
		fail(w, http.StatusForbidden, "this channel is archived")
		return
	}
	// a person types a line every few seconds; twenty in ten is a script
	if !throttleUser(w, me.UserID, "say", 20, 10*time.Second, "slow down a little") ||
		!throttleUser(w, me.UserID, "say-hour", 1500, time.Hour, "that is a lot for one hour") {
		return
	}
	if why := mayNotWrite(r.Context(), c, m); why != "" {
		fail(w, http.StatusForbidden, why)
		return
	}
	in, err := borgo.Bind[NewMessage](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	msg, no := say(r.Context(), c, r.PathValue("workspace"), me, m.Role, saying{Body: in.Body, Attachments: in.Attachments, ReplyTo: in.ReplyTo,
		// what a script says wakes no hook, or two of them answer each other for ever
		FromBot: me.Script})
	if no != nil {
		refuse(w, no.status, ErrorBody{Error: no.message, Field: no.field})
		return
	}
	borgo.JSON(w, http.StatusCreated, msg)
}

// what is said, by whichever road it came: typed, carried from another
// room, sent at a time set earlier, or written by a webhook
type saying struct {
	Body        string
	Attachments []string
	ReplyTo     int64
	Forward     *Forwarded
	Poll        *pollDraft
	// said by an integration: it wakes no outgoing webhook
	FromBot bool
	// the pages it links to are not fetched for a preview
	NoPreview bool
}

type sayRefusal struct {
	status  int
	field   string
	message string
}

// say writes a message into a room in somebody's name and tells everyone
// who should hear of it. The caller has already decided that this person
// may write here; say decides only what a message may be.
func say(ctx context.Context, c Channel, slug string, me Me, role Role, in saying) (Message, *sayRefusal) {
	const broke = "could not post the message"
	no := func(status int, field, message string) (Message, *sayRefusal) {
		return Message{}, &sayRefusal{status: status, field: field, message: message}
	}
	body := strings.TrimSpace(in.Body)
	if utf8.RuneCountInString(body) > maxBody || (body == "" && len(in.Attachments) == 0 && in.Forward == nil) {
		return no(http.StatusBadRequest, "body", "a message is 1 to 8000 characters, or at least a file")
	}
	if len(in.Attachments) > maxAttachments {
		return no(http.StatusBadRequest, "attachments", "up to 10 files on a message")
	}
	to, err := hearers(ctx, c, Membership{WorkspaceID: c.WorkspaceID, UserID: me.UserID, Role: role}, body)
	if err != nil {
		return no(http.StatusInternalServerError, "", broke)
	}
	named, who, hear := to.named, to.who, to.hear

	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		return no(http.StatusInternalServerError, "", broke)
	}
	defer tx.Rollback()
	var replyTo *int64
	if in.ReplyTo != 0 {
		// an answer is to something said in this room
		if _, err := loadMessage(ctx, c.ID, in.ReplyTo); err != nil {
			return no(http.StatusBadRequest, "replyTo", "the message answered is not in this room")
		}
		replyTo = &in.ReplyTo
		// whoever follows what is being answered hears of it as if named
		followers, err := threadFollowers(ctx, tx, c.ID, in.ReplyTo, me.UserID)
		if err != nil {
			return no(http.StatusInternalServerError, "", broke)
		}
		// among the people in the room: hear holds them, and whoever was
		// named from outside it, who is named already
		for id := range followers {
			if _, in := hear[id]; in {
				who[id], named[id] = true, true
			}
		}
	}
	delete(who, me.UserID)
	delete(named, me.UserID)
	fwd := Forwarded{}
	if in.Forward != nil {
		fwd = *in.Forward
	}
	var id int64
	if err := tx.QueryRowContext(ctx,
		`insert into messages (channel_id, user_id, body, reply_to, fwd_author, fwd_body, fwd_room, call_refused)
		 values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
		c.ID, me.UserID, body, replyTo, fwd.Author, fwd.Body, fwd.Room, to.callRefused).Scan(&id); err != nil {
		return no(http.StatusInternalServerError, "", broke)
	}
	if len(in.Attachments) > 0 {
		// only files this person uploaded to this channel and has not sent
		// yet: an id is not a claim on somebody else's upload
		res, err := tx.ExecContext(ctx,
			`update attachments set message_id = $1
			  where id = any($2) and channel_id = $3 and user_id = $4 and message_id is null`,
			id, in.Attachments, c.ID, me.UserID)
		if err != nil {
			return no(http.StatusInternalServerError, "", broke)
		}
		if n, _ := res.RowsAffected(); int(n) != len(in.Attachments) {
			return no(http.StatusBadRequest, "attachments", "one of those files is not yours to attach")
		}
	}
	if in.Poll != nil {
		if _, err := tx.ExecContext(ctx, `insert into polls (message_id, multiple) values ($1, $2)`, id, in.Poll.multiple); err != nil {
			return no(http.StatusInternalServerError, "", broke)
		}
		for i, label := range in.Poll.options {
			if _, err := tx.ExecContext(ctx,
				`insert into poll_options (message_id, position, label) values ($1, $2, $3)`, id, i, label); err != nil {
				return no(http.StatusInternalServerError, "", broke)
			}
		}
	}
	if err := saveMentions(ctx, tx, id, who); err != nil || tx.Commit() != nil {
		return no(http.StatusInternalServerError, "", broke)
	}
	if err := touchRead(ctx, c.ID, me.UserID); err != nil {
		log.Printf("touch read: %v", err)
	}
	msg, err := loadMessage(ctx, c.ID, id)
	if err != nil {
		return no(http.StatusInternalServerError, "", "posted, but could not be read back")
	}
	revalidateStats()

	// every open tab on this channel learns about it; who may hold the topic
	// is api/realtime.go's answer
	//borgo:topic channel:{id}
	if err := borgo.Push(topicOf("channel:", c.ID), "message", msg); err != nil {
		log.Printf("push message: %v", err)
	}
	// whoever is in the room, and whoever it names: nobody else is told
	ids := make([]int64, 0, len(hear))
	for reader := range hear {
		ids = append(ids, reader)
	}
	quiet := quietAmong(ctx, ids)
	for reader := range hear {
		if reader == me.UserID {
			continue
		}
		//borgo:topic user:{id}
		if err := borgo.Push(topicOf("user:", reader), "activity", Activity{Workspace: slug, ChannelID: c.ID, Mention: who[reader], Quiet: quiet[reader]}); err != nil {
			log.Printf("push activity: %v", err)
		}
	}
	// no letter to whoever asked for quiet: it would ring a phone at night
	for id := range quiet {
		delete(named, id)
	}
	notifyAbsent(c, c.WorkspaceID, slug, msg, me, hear, named, quiet)
	// and the closed browsers of the same people: named, or written to, not
	// here, and not asking for quiet
	here := map[int64]bool{}
	for _, id := range presence.online(c.WorkspaceID) {
		here[id] = true
	}
	var away []int64
	for reader := range hear {
		if reader != me.UserID && !here[reader] && !quiet[reader] && (named[reader] || c.Kind == "dm") {
			away = append(away, reader)
		}
	}
	pushAbsent(c, slug, msg, me, away)
	if !in.NoPreview {
		previewLinks(c, msg)
	}
	if !in.FromBot {
		tellHooks(c, slug, msg)
	}
	return msg, nil
}

//borgo:route PATCH /api/w/{workspace}/channels/{channel}/messages/{message}
func editMessage(w http.ResponseWriter, r *http.Request) {
	me, m, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "edit", 30, time.Minute, "slow down a little") {
		return
	}
	msg, ok := messageParam(w, r, c)
	if !ok {
		return
	}
	// nobody edits another person's words, whatever their role
	if msg.UserID != me.UserID {
		fail(w, http.StatusForbidden, "only its author can edit a message")
		return
	}
	if c.Archived {
		fail(w, http.StatusForbidden, "this channel is archived")
		return
	}
	in, err := borgo.Bind[MessageEdit](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	body := strings.TrimSpace(in.Body)
	if utf8.RuneCountInString(body) > maxBody || (body == "" && len(msg.Attachments) == 0) {
		failField(w, http.StatusBadRequest, "body", "a message is 1 to 8000 characters, or at least a file")
		return
	}
	// an edit is read by the same rules as what it replaces: a call written
	// in afterwards by somebody who may not call is as plain as one written
	// at first
	to, err := hearers(r.Context(), c, m, body)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not edit the message")
		return
	}
	who := to.who
	delete(who, me.UserID)
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not edit the message")
		return
	}
	defer tx.Rollback()
	// what it said until now is kept: an edit changes a message, not the record
	if _, err := tx.ExecContext(r.Context(),
		`insert into message_edits (message_id, body) values ($1, $2)`, msg.ID, msg.Body); err != nil {
		fail(w, http.StatusInternalServerError, "could not edit the message")
		return
	}
	if _, err := tx.ExecContext(r.Context(),
		`update messages set body = $1, edited_at = now(), call_refused = $3 where id = $2`, body, msg.ID, to.callRefused); err == nil {
		err = saveMentions(r.Context(), tx, msg.ID, who)
	}
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, "could not edit the message")
		return
	}
	edited, err := loadMessage(r.Context(), c.ID, msg.ID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "edited, but could not be read back")
		return
	}
	//borgo:topic channel:{id}
	if err := borgo.Push(topicOf("channel:", c.ID), "message-edited", edited); err != nil {
		log.Printf("push edit: %v", err)
	}
	previewLinks(c, edited)
	borgo.JSON(w, http.StatusOK, edited)
}

//borgo:route DELETE /api/w/{workspace}/channels/{channel}/messages/{message}
func deleteMessage(w http.ResponseWriter, r *http.Request) {
	me, m, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "unsay", 30, time.Minute, "slow down a little") {
		return
	}
	msg, ok := messageParam(w, r, c)
	if !ok {
		return
	}
	// its author, or an admin keeping the room in order - never in a dm,
	// where there is no room to keep
	if msg.UserID != me.UserID && !canManage(m, c) {
		fail(w, http.StatusForbidden, "only its author or an admin can delete a message")
		return
	}
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not delete the message")
		return
	}
	defer tx.Rollback()
	// somebody else's words go only by a role that still stands: read again
	// where a demotion on its way cannot slip in between
	if msg.UserID != me.UserID {
		role, err := Role(""), lockRoles(r.Context(), tx, m.WorkspaceID)
		if err == nil {
			role, err = roleUnderLock(r.Context(), tx, m.WorkspaceID, me.UserID)
		}
		if err != nil || !role.atLeast(RoleAdmin) {
			fail(w, http.StatusForbidden, "only its author or an admin can delete a message")
			return
		}
	}
	_, err = tx.ExecContext(r.Context(), `update messages set deleted_at = now(), body = '' where id = $1`, msg.ID)
	// a call's line takes with it what was kept of the call
	for _, table := range []string{"attachments", "reactions", "mentions", "voice_sessions"} {
		if err == nil {
			_, err = tx.ExecContext(r.Context(), `delete from `+table+` where message_id = $1`, msg.ID)
		}
	}
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, "could not delete the message")
		return
	}
	// the bytes go after the rows: a file with no row is litter, a row with
	// no file is a broken message
	for _, a := range msg.Attachments {
		if err := uploads.Remove(a.ID); err != nil {
			log.Printf("remove attachment %s: %v", a.ID, err)
		}
	}
	revalidateStats()
	//borgo:topic channel:{id}
	if err := borgo.Push(topicOf("channel:", c.ID), "message-deleted", MessageRef{ID: msg.ID}); err != nil {
		log.Printf("push delete: %v", err)
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// one click puts a reaction on, the same click takes it off
//
//borgo:route POST /api/w/{workspace}/channels/{channel}/messages/{message}/reactions
func toggleReaction(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	// an archived room is as it was left: nothing is added to it, a reaction
	// included. Taking a message back stays possible: it adds nothing
	if c.Archived {
		fail(w, http.StatusForbidden, "this channel is archived")
		return
	}
	if !takesPart(w, c) {
		return
	}
	msg, ok := messageParam(w, r, c)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "react", 60, time.Minute, "slow down a little") {
		return
	}
	in, err := borgo.Bind[ReactionToggle](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if !isEmoji(in.Emoji) {
		failField(w, http.StatusBadRequest, "emoji", "a reaction is an emoji")
		return
	}
	res, err := db.DB.ExecContext(r.Context(),
		`delete from reactions where message_id = $1 and user_id = $2 and emoji = $3`, msg.ID, me.UserID, in.Emoji)
	if err == nil {
		if n, _ := res.RowsAffected(); n == 0 {
			_, err = db.DB.ExecContext(r.Context(),
				`insert into reactions (message_id, user_id, emoji) values ($1, $2, $3) on conflict do nothing`,
				msg.ID, me.UserID, in.Emoji)
		}
	}
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not react")
		return
	}
	fresh, err := loadMessage(r.Context(), c.ID, msg.ID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not react")
		return
	}
	update := ReactionUpdate{ID: fresh.ID, Reactions: fresh.Reactions}
	//borgo:topic channel:{id}
	if err := borgo.Push(topicOf("channel:", c.ID), "message-reactions", update); err != nil {
		log.Printf("push reactions: %v", err)
	}
	borgo.JSON(w, http.StatusOK, update)
}

// pinning is for whoever takes part in the room as a member, or for its
// admins, as the workspace says: never a guest's
//
//borgo:route POST /api/w/{workspace}/channels/{channel}/messages/{message}/pin
func pinMessage(w http.ResponseWriter, r *http.Request) {
	me, m, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "pin", 30, time.Minute, "slow down a little") {
		return
	}
	msg, ok := messageParam(w, r, c)
	if !ok {
		return
	}
	if !permit(w, r, m, access.Pin, &c) {
		return
	}
	if c.Archived {
		fail(w, http.StatusForbidden, "this channel is archived")
		return
	}
	if !takesPart(w, c) {
		return
	}
	in, err := borgo.Bind[PinToggle](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`update messages set pinned_at = case when $1 then coalesce(pinned_at, now()) end,
		        pinned_by = case when $1 then $2::bigint end where id = $3`,
		in.Pinned, me.UserID, msg.ID); err != nil {
		fail(w, http.StatusInternalServerError, "could not pin the message")
		return
	}
	msg.Pinned = in.Pinned
	//borgo:topic channel:{id}
	if err := borgo.Push(topicOf("channel:", c.ID), "message-edited", msg); err != nil {
		log.Printf("push pin: %v", err)
	}
	borgo.JSON(w, http.StatusOK, msg)
}

//borgo:route GET /api/w/{workspace}/channels/{channel}/pins
func listPins(w http.ResponseWriter, r *http.Request) {
	_, _, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	rows, err := db.DB.QueryContext(r.Context(),
		messageSelect+` where m.channel_id = $1 and m.deleted_at is null and m.pinned_at is not null
		  order by m.pinned_at desc limit 50`, c.ID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the pins")
		return
	}
	defer rows.Close()
	out := MessageList{Messages: []Message{}}
	for rows.Next() {
		var msg Message
		if err := scanMessage(rows, &msg); err != nil {
			fail(w, http.StatusInternalServerError, "could not read the pins")
			return
		}
		out.Messages = append(out.Messages, msg)
	}
	if err := decorate(r.Context(), out.Messages); err != nil {
		fail(w, http.StatusInternalServerError, "could not read the pins")
		return
	}
	borgo.JSON(w, http.StatusOK, out)
}

// A thread is a message, what it answers, and everything that answers it:
// the conversation an answer belongs to, read in one place. The answers stay
// in the room where they were said; this is the same messages, gathered.
type Thread struct {
	// the message the conversation started from
	Root    Message   `json:"root"`
	Answers []Message `json:"answers"`
	// the thread is longer than what is returned
	HasMore bool `json:"hasMore"`
	// whether the reader hears of new answers here
	Following bool    `json:"following"`
	Saved     []int64 `json:"saved"`
}

const threadPage = 200

// Asked of any message in it: the thread is found by walking up to what
// started it and down from there. A deleted message ends the walk - what
// answered it starts a thread of its own.
//
//borgo:route GET /api/w/{workspace}/channels/{channel}/messages/{message}/thread
func viewThread(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	asked, ok := messageParam(w, r, c)
	if !ok {
		return
	}
	var rootID int64
	if err := db.DB.QueryRowContext(r.Context(),
		`with recursive up as (
		     select id, reply_to, 0 as depth from messages where id = $1 and channel_id = $2
		   union all
		     select p.id, p.reply_to, up.depth + 1 from messages p join up on p.id = up.reply_to
		      where p.channel_id = $2 and p.deleted_at is null and up.depth < 64)
		 select id from up order by depth desc limit 1`, asked.ID, c.ID).Scan(&rootID); err != nil {
		fail(w, http.StatusInternalServerError, "could not read the thread")
		return
	}
	out := Thread{Root: asked, Answers: []Message{}}
	if rootID != asked.ID {
		root, err := loadMessage(r.Context(), c.ID, rootID)
		if err != nil {
			fail(w, http.StatusInternalServerError, "could not read the thread")
			return
		}
		out.Root = root
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`with recursive down as (
		     select id, 1 as depth from messages where reply_to = $1 and channel_id = $2 and deleted_at is null
		   union all
		     select a.id, down.depth + 1 from messages a join down on a.reply_to = down.id
		      where a.channel_id = $2 and a.deleted_at is null and down.depth < 64)
		 `+messageSelect+` where m.id in (select id from down) order by m.id limit $3`,
		rootID, c.ID, threadPage+1)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the thread")
		return
	}
	defer rows.Close()
	for rows.Next() {
		var msg Message
		if err := scanMessage(rows, &msg); err != nil {
			fail(w, http.StatusInternalServerError, "could not read the thread")
			return
		}
		out.Answers = append(out.Answers, msg)
	}
	if len(out.Answers) > threadPage {
		out.Answers, out.HasMore = out.Answers[:threadPage], true
	}
	if err := decorate(r.Context(), out.Answers); err != nil {
		fail(w, http.StatusInternalServerError, "could not read the thread")
		return
	}
	out.Following = follows(r.Context(), rootID, out.Root.UserID, me.UserID)
	out.Saved = savedAmong(r.Context(), me.UserID, append([]Message{out.Root}, out.Answers...))
	borgo.JSON(w, http.StatusOK, out)
}

// who is typing is said by Go, with the name from the session: a browser
// publishing it itself could sign any name it liked
//
//borgo:route POST /api/w/{workspace}/channels/{channel}/typing
func typing(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if c.Archived {
		fail(w, http.StatusForbidden, "this channel is archived")
		return
	}
	if !takesPart(w, c) {
		return
	}
	// the page says it once every three seconds while somebody writes
	if !throttleUser(w, me.UserID, "typing", 40, time.Minute, "slow down a little") {
		return
	}
	//borgo:topic channel:{id}
	if err := borgo.Push(topicOf("channel:", c.ID), "typing", Typing{UserID: me.UserID, DisplayName: me.DisplayName}); err != nil {
		log.Printf("push typing: %v", err)
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

//borgo:route POST /api/w/{workspace}/channels/{channel}/read
func markRead(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "read", 240, time.Minute, "slow down a little") {
		return
	}
	if err := touchRead(r.Context(), c.ID, me.UserID); err != nil {
		fail(w, http.StatusInternalServerError, "could not mark the channel read")
		return
	}
	// the same person's other tabs drop the badge too
	//borgo:topic user:{id}
	if err := borgo.Push(topicOf("user:", me.UserID), "read", ReadMark{ChannelID: c.ID}); err != nil {
		log.Printf("push read: %v", err)
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

type SearchHit struct {
	Message     Message `json:"message"`
	ChannelName string  `json:"channelName"`
	ChannelKind string  `json:"channelKind"`
}

type SearchResults struct {
	Hits []SearchHit `json:"hits"`
	// there are older matches than these: ask again with before=<the last id>
	HasMore bool `json:"hasMore"`
	// on the first page, with words: the people and the files they name
	People []Person    `json:"people"`
	Files  []FileEntry `json:"files"`
}

const searchPage = 40

var likeEscaper = strings.NewReplacer("!", "!!", "%", "!%", "_", "!_")

// the words somebody may find are the words they may read: the same rule as
// readableChannel, applied to every channel of the workspace at once - a
// public room one has left included, since leaving it is not losing it.
// Among the words, a few say where to look - from:ada in:general has:file
// has:link before:2026-03-01 after:2026-01-01 - and are read by query.Parse.
//
//borgo:route GET /api/w/{workspace}/search
func search(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "search", 40, time.Minute, "that is a lot of searching") {
		return
	}
	raw := strings.TrimSpace(r.URL.Query().Get("q"))
	out := SearchResults{Hits: []SearchHit{}, People: []Person{}, Files: []FileEntry{}}
	if len(raw) > 200 {
		borgo.JSON(w, http.StatusOK, out)
		return
	}
	q := query.Parse(raw)
	// two letters at least, or a filter that narrows the room by itself
	if utf8.RuneCountInString(q.Words) < 2 && !(q.Filtered() && q.Words == "") {
		borgo.JSON(w, http.StatusOK, out)
		return
	}
	// newest first, a page at a time: before= is the last id of the page above
	before, _, valid := idQuery(r, "before")
	if !valid {
		fail(w, http.StatusBadRequest, "before must be a message id")
		return
	}
	like := "%" + likeEscaper.Replace(q.Words) + "%"
	// a day that was not asked for is one no message is outside of
	early, late := time.Unix(0, 0), time.Now().Add(24*time.Hour)
	if !q.After.IsZero() {
		early = q.After
	}
	if !q.Before.IsZero() {
		late = q.Before
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select `+messageColumns+`, c.name, c.kind`+messageJoins+readableJoin+`
		  where`+readableWhere+` and m.body ilike $3 escape '!'
		    and ($4 = 0 or m.id < $4)
		    and ($6 = '' or u.username = $6)
		    and ($7 = '' or c.slug = $7 or lower(c.name) = $7)
		    and (not $8 or exists (select 1 from attachments a where a.message_id = m.id))
		    and (not $9 or m.body ~* 'https?://')
		    and m.created_at >= $10 and m.created_at < $11
		  order by m.id desc limit $5`,
		m.WorkspaceID, m.UserID, like, before, searchPage+1,
		q.From, q.In, q.HasFile, q.HasLink, early, late)
	if err != nil {
		log.Printf("search: %v", err)
		fail(w, http.StatusInternalServerError, "could not search")
		return
	}
	defer rows.Close()
	var found []Message
	for rows.Next() {
		var hit SearchHit
		if err := scanMessage(rows, &hit.Message, &hit.ChannelName, &hit.ChannelKind); err != nil {
			fail(w, http.StatusInternalServerError, "could not search")
			return
		}
		out.Hits = append(out.Hits, hit)
		found = append(found, hit.Message)
	}
	// one more than a page was asked for, to know whether there is another
	if len(out.Hits) > searchPage {
		out.Hits, out.HasMore, found = out.Hits[:searchPage], true, found[:searchPage]
	}
	// what a hit carries is shown with it: a file asked for by has:file above all
	if err := decorate(r.Context(), found); err != nil {
		fail(w, http.StatusInternalServerError, "could not search")
		return
	}
	for i := range out.Hits {
		out.Hits[i].Message = found[i]
	}
	if before == 0 && !q.Filtered() {
		needle := strings.ToLower(q.Words)
		if people, err := peopleFor(r.Context(), m); err == nil {
			for _, p := range people {
				if strings.Contains(strings.ToLower(p.DisplayName), needle) || strings.Contains(p.Username, strings.TrimPrefix(needle, "@")) {
					if out.People = append(out.People, p); len(out.People) == 8 {
						break
					}
				}
			}
		}
		files, err := db.DB.QueryContext(r.Context(),
			fileSelect+` where`+readableWhere+` and a.filename ilike $3 escape '!'
			  order by m.created_at desc, a.id limit 8`, m.WorkspaceID, me.UserID, like)
		if err == nil {
			defer files.Close()
			out.Files, _, _ = scanFiles(files, 8)
		}
	}
	borgo.JSON(w, http.StatusOK, out)
}
