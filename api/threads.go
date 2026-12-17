package api

import (
	"context"
	"database/sql"
	"log"
	"net/http"
	"slices"
	"strconv"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/access"
	"piazza/db"
	"piazza/thread"
)

// A thread is a message and the answers written under it. An answer is
// stored with the message its thread hangs under (thread_root) and is read
// in the thread, not in the room's flow - unless its author also said it in
// the room (also_in_room), where it then shows with what it answers. A
// thread is one level deep: an answer to an answer is one more answer under
// the same message.
//
// An answer is a message of its room: whoever may read the room may read
// it, and nobody else. Every route here opens with the room's own check, or
// joins the same rule, and what is pushed about an answer goes to people
// who passed it.
//
// Who hears of an answer is the thread's business, not the room's. A person
// follows a thread when they wrote in it, were named in it, started it and
// it was answered, or asked to; what they chose - to follow, or to stop -
// is kept. For a follower, the answers after the last one they read are
// unread until they open the thread. The room is not made unread by an
// answer that stays in its thread. In a direct conversation everybody in it
// follows its threads: there is nobody else an answer could be for.
//
// Where it waits: an answer that names somebody waits for them in "Waiting
// for you"; any other answer in a thread they follow waits in "Threads".
// Never both, and opening the thread clears either.
//
// A thread is of its room in this too: whoever walked out of a public room
// reads its threads, as they read the room, and hears nothing of them. A
// thread they follow there counts nothing and is not on their page of
// threads; its topic is not theirs to hold. What still reaches them is what
// reaches them from the room: an answer that names them, @username, which
// waits where they are named.
//
// A message deleted with answers under it stays as the place they hang
// from: without its words, its files or its author, for as long as one
// answer is left.

// what the room's flow shows, as a condition on messages m
const inRoom = thread.RoomShows

// one of the people who answered
type Face struct {
	UserID      int64  `json:"userId"`
	DisplayName string `json:"displayName"`
	Avatar      string `json:"avatar"`
}

// What the room is told when a thread moves: how many answers, when the
// last one, and whose faces. Not what was said: that is for whoever opens
// the thread.
type ThreadMark struct {
	RootID       int64      `json:"rootId"`
	Answers      int        `json:"answers"`
	LastAnswerAt *time.Time `json:"lastAnswerAt"`
	Faces        []Face     `json:"faces"`
}

type ThreadUnread struct {
	RootID int64 `json:"rootId"`
	Unread int   `json:"unread"`
}

// what the frame of another page needs to know: an answer waits in a thread
type ThreadActivity struct {
	Workspace string `json:"workspace"`
	ChannelID int64  `json:"channelId"`
	RootID    int64  `json:"rootId"`
	// it names this person: it waits where they are named, not among the threads
	Mention bool `json:"mention"`
	Quiet   bool `json:"quiet"`
}

// a thread was read; rootId 0 says all of them were
type ThreadRead struct {
	Workspace string `json:"workspace"`
	RootID    int64  `json:"rootId"`
}

// what waits in the threads of a workspace, for the frame
type ThreadCounts struct {
	// answers not read in the threads this person follows, those that name
	// them aside
	Unread int `json:"unread"`
	// answers that name them, in threads, not read
	Mentions int `json:"mentions"`
}

type Thread struct {
	// the message the thread hangs under
	Root Message `json:"root"`
	// a page of its answers, in the order they were said
	Answers []Message `json:"answers"`
	// older answers exist before the first one returned
	HasMore bool `json:"hasMore"`
	// and newer ones after the last
	HasNewer bool `json:"hasNewer"`
	// whether the reader hears of new answers here
	Following bool `json:"following"`
	// how many answers they have not read, and the first of them
	Unread      int     `json:"unread"`
	FirstUnread int64   `json:"firstUnread"`
	Saved       []int64 `json:"saved"`
}

const threadPage = 50

// the count, the last moment and the last faces of the threads under these
// messages, in two queries however long the page is
func threadMarks(ctx context.Context, at map[int64]*Message, ids []int64) error {
	rows, err := db.DB.QueryContext(ctx,
		`select thread_root, count(*), max(created_at) from messages
		  where thread_root = any($1) and deleted_at is null group by thread_root`, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	var roots []int64
	for rows.Next() {
		var root int64
		var n int
		var last time.Time
		if err := rows.Scan(&root, &n, &last); err != nil {
			return err
		}
		at[root].Answers, at[root].LastAnswerAt = n, &last
		roots = append(roots, root)
	}
	if err := rows.Err(); err != nil || len(roots) == 0 {
		return err
	}
	faces, err := db.DB.QueryContext(ctx,
		`select r.root, u.id, u.display_name, coalesce(u.avatar, '')
		   from unnest($1::bigint[]) r(root)
		  cross join lateral (
		        select a.user_id, max(a.id) as last from messages a
		         where a.thread_root = r.root and a.deleted_at is null and a.user_id is not null
		         group by a.user_id order by last desc limit 3) f
		   join users u on u.id = f.user_id
		  order by r.root, f.last desc`, roots)
	if err != nil {
		return err
	}
	defer faces.Close()
	for faces.Next() {
		var root int64
		var f Face
		if err := faces.Scan(&root, &f.UserID, &f.DisplayName, &f.Avatar); err != nil {
			return err
		}
		f.Avatar = avatarURL(f.Avatar)
		at[root].Faces = append(at[root].Faces, f)
	}
	return faces.Err()
}

func threadMark(ctx context.Context, root int64) (ThreadMark, error) {
	m := Message{ID: root, Faces: []Face{}}
	if err := threadMarks(ctx, map[int64]*Message{root: &m}, []int64{root}); err != nil {
		return ThreadMark{}, err
	}
	return ThreadMark{RootID: root, Answers: m.Answers, LastAnswerAt: m.LastAnswerAt, Faces: m.Faces}, nil
}

// unreadAmong is which of these messages of a room hold a thread the reader
// follows and has not read to the end: none, read from outside the room. A
// failure is an empty answer, as for what they kept
func unreadAmong(ctx context.Context, c Channel, userID int64, messages []Message) []ThreadUnread {
	out := []ThreadUnread{}
	if c.Left {
		return out
	}
	var roots []int64
	for _, m := range messages {
		if m.Answers > 0 {
			roots = append(roots, m.ID)
		}
	}
	if len(roots) == 0 {
		return out
	}
	rows, err := db.DB.QueryContext(ctx,
		`select tf.root_id, count(*)
		   from thread_follows tf
		   join messages a on a.thread_root = tf.root_id and a.deleted_at is null
		        and a.id > tf.read_upto and a.user_id is distinct from $1
		  where tf.user_id = $1 and tf.following and tf.root_id = any($2)
		  group by tf.root_id`, userID, roots)
	if err != nil {
		borgo.LogContext(ctx).Error("unread among", "err", err)
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var u ThreadUnread
		if rows.Scan(&u.RootID, &u.Unread) == nil {
			out = append(out, u)
		}
	}
	return out
}

// the thread a message belongs to: the message it hangs under, and who
// said that one
type threadRef struct {
	root    int64
	starter int64
}

// threadOf finds the thread of a message of this room: its own when it
// answers nothing. A deleted message has none, unless answers still hang
// under it.
func threadOf(ctx context.Context, channelID, id int64) (threadRef, error) {
	var ref threadRef
	err := db.DB.QueryRowContext(ctx,
		`select r.id, coalesce(case when r.deleted_at is null then r.user_id end, 0)
		   from messages m join messages r on r.id = coalesce(m.thread_root, m.id)
		  where m.id = $1 and m.channel_id = $2 and r.channel_id = $2
		    and (m.deleted_at is null or (m.thread_root is null
		         and exists (select 1 from messages a where a.thread_root = m.id and a.deleted_at is null)))`,
		id, channelID).Scan(&ref.root, &ref.starter)
	return ref, err
}

// follow makes these people followers of a thread, each for their reason,
// unless they have said already whether they follow it: a choice is kept.
// In the order of their ids, so that two answers written at once wait for
// each other and not on each other.
func follow(ctx context.Context, tx *sql.Tx, root, answer int64, why map[int64]thread.Cause) error {
	ids := make([]int64, 0, len(why))
	for id := range why {
		ids = append(ids, id)
	}
	slices.Sort(ids)
	for _, id := range ids {
		query := `insert into thread_follows (root_id, user_id, read_upto) values ($1, $2, $3) on conflict do nothing`
		if why[id] == thread.Wrote {
			// whoever writes in a thread has read it, follower or not
			query = `insert into thread_follows (root_id, user_id, read_upto) values ($1, $2, $3)
			         on conflict (root_id, user_id) do update set read_upto = greatest(thread_follows.read_upto, excluded.read_upto)`
		}
		if _, err := tx.ExecContext(ctx, query, root, id, thread.ReadFrom(why[id], answer)); err != nil {
			return err
		}
	}
	return nil
}

// joinThread is called as an answer is written: its author, the people it
// brings to the thread - those it names; in a direct conversation, the
// others in it - and whoever said the message it hangs under come to follow
// the thread, and everybody who follows it now is returned - the author
// aside, who does not hear of their own answer.
func joinThread(ctx context.Context, tx *sql.Tx, ref threadRef, me, answer int64, brought map[int64]bool) (map[int64]bool, error) {
	why := map[int64]thread.Cause{}
	if ref.starter != 0 {
		why[ref.starter] = thread.Started
	}
	for id, is := range brought {
		if is {
			why[id] = thread.Named
		}
	}
	why[me] = thread.Wrote
	if err := follow(ctx, tx, ref.root, answer, why); err != nil {
		return nil, err
	}
	rows, err := tx.QueryContext(ctx, `select user_id from thread_follows where root_id = $1 and following and user_id <> $2`, ref.root, me)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[int64]bool{}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out[id] = true
	}
	return out, rows.Err()
}

// followNamed is the same for the names an edit wrote into an answer
func followNamed(ctx context.Context, tx *sql.Tx, root, answer int64, named map[int64]bool) error {
	why := map[int64]thread.Cause{}
	for id := range named {
		why[id] = thread.Named
	}
	return follow(ctx, tx, root, answer, why)
}

// where a message is heard: in its room when it is shown there, and in its
// thread - its own, when it answers nothing: somebody may have it open
func heardIn(c Channel, msg Message) (room, own string) {
	if msg.ThreadRoot == 0 {
		return topicOf("channel:", c.ID), topicOf("thread:", msg.ID)
	}
	if msg.AlsoInRoom {
		room = topicOf("channel:", c.ID)
	}
	return room, topicOf("thread:", msg.ThreadRoot)
}

func pushEdited(c Channel, msg Message) {
	room, own := heardIn(c, msg)
	if room != "" {
		//borgo:topic channel:{id}
		if err := borgo.Push(room, "message-edited", msg); err != nil {
			log.Printf("push edit: %v", err)
		}
	}
	//borgo:topic thread:{id}
	if err := borgo.Push(own, "message-edited", msg); err != nil {
		log.Printf("push edit: %v", err)
	}
}

func pushReactions(c Channel, msg Message, update ReactionUpdate) {
	room, own := heardIn(c, msg)
	if room != "" {
		//borgo:topic channel:{id}
		if err := borgo.Push(room, "message-reactions", update); err != nil {
			log.Printf("push reactions: %v", err)
		}
	}
	//borgo:topic thread:{id}
	if err := borgo.Push(own, "message-reactions", update); err != nil {
		log.Printf("push reactions: %v", err)
	}
}

func pushDeleted(c Channel, msg Message) {
	room, own := heardIn(c, msg)
	ref := MessageRef{ID: msg.ID}
	if room != "" {
		//borgo:topic channel:{id}
		if err := borgo.Push(room, "message-deleted", ref); err != nil {
			log.Printf("push delete: %v", err)
		}
	}
	//borgo:topic thread:{id}
	if err := borgo.Push(own, "message-deleted", ref); err != nil {
		log.Printf("push delete: %v", err)
	}
}

// the room learns that a thread under one of its messages moved
func pushThreadMark(ctx context.Context, c Channel, root int64) (ThreadMark, bool) {
	mark, err := threadMark(ctx, root)
	if err != nil {
		borgo.LogContext(ctx).Error("thread mark", "err", err)
		return ThreadMark{}, false
	}
	//borgo:topic channel:{id}
	if err := borgo.Push(topicOf("channel:", c.ID), "thread", mark); err != nil {
		borgo.LogContext(ctx).Error("push thread", "err", err)
	}
	return mark, true
}

// toldDeleted says a message is gone to whoever was showing it. One that
// answers still hang under is not taken out of the room: it is shown as
// what is left of it. And the last answer to go takes such a message with it.
func toldDeleted(ctx context.Context, c Channel, msg Message) {
	if msg.ThreadRoot == 0 {
		if msg.Answers > 0 {
			if left, err := loadMessageWhere(ctx, c.ID, msg.ID, ``); err == nil {
				pushEdited(c, left)
				return
			}
		}
		pushDeleted(c, msg)
		return
	}
	pushDeleted(c, msg)
	mark, ok := pushThreadMark(ctx, c, msg.ThreadRoot)
	if !ok || mark.Answers > 0 {
		return
	}
	var gone bool
	if err := db.DB.QueryRowContext(ctx, `select deleted_at is not null from messages where id = $1`, msg.ThreadRoot).Scan(&gone); err == nil && gone {
		//borgo:topic channel:{id}
		if err := borgo.Push(topicOf("channel:", c.ID), "message-deleted", MessageRef{ID: msg.ThreadRoot}); err != nil {
			borgo.LogContext(ctx).Error("push delete", "err", err)
		}
	}
}

// how the room rings for each of these people: "all" for whoever never said
func roomLevels(ctx context.Context, channelID int64, ids []int64) map[int64]string {
	out := map[int64]string{}
	rows, err := db.DB.QueryContext(ctx,
		`select user_id, notify, muted from channel_members where channel_id = $1 and user_id = any($2)`, channelID, ids)
	if err != nil {
		borgo.LogContext(ctx).Error("room levels", "err", err)
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var level string
		var muted bool
		if rows.Scan(&id, &level, &muted) != nil {
			continue
		}
		if muted && level == "all" {
			level = "mentions"
		}
		out[id] = level
	}
	return out
}

// tellThread is called after an answer is written. The thread hears the
// answer; the room hears that the count under one of its messages moved,
// and nothing of what was said; the people who follow the thread, and the
// people the answer names, are told that it waits for them - if they are
// among readers, which is who say found may be told of it: the people in
// the room, and whoever it names by name from outside a public room they
// left. Nobody else is told anything.
//
// apart says the answer stays in its thread. One that was also said in the
// room has rung there for the people it names: rung is who, and they are
// not rung a second time.
func tellThread(ctx context.Context, c Channel, slug string, msg Message, author Me, readers map[int64]string, followers, named map[int64]bool, apart bool, rung map[int64]bool) {
	//borgo:topic thread:{id}
	if err := borgo.Push(topicOf("thread:", msg.ThreadRoot), "message", msg); err != nil {
		borgo.LogContext(ctx).Error("push answer", "err", err)
	}
	pushThreadMark(ctx, c, msg.ThreadRoot)

	var ids []int64
	for id := range readers {
		if id != author.UserID && (followers[id] || named[id]) {
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		return
	}
	levels, quiet := roomLevels(ctx, c.ID, ids), quietAmong(ctx, ids)
	here := presence.attentive(c.WorkspaceID)
	letters, lettered := map[int64]string{}, map[int64]bool{}
	var away []int64
	for _, id := range ids {
		told := thread.Tell(thread.Reader{Follows: followers[id], Named: named[id], Level: levels[id], Quiet: quiet[id], Here: here[id]})
		if !told.Waits {
			continue
		}
		//borgo:topic user:{id}
		if err := borgo.Push(topicOf("user:", id), "thread-activity", ThreadActivity{Workspace: slug, ChannelID: c.ID, RootID: msg.ThreadRoot, Mention: apart && told.Mention, Quiet: quiet[id]}); err != nil {
			borgo.LogContext(ctx).Error("push thread activity", "err", err)
		}
		if told.Reaches && !rung[id] {
			away = append(away, id)
			letters[id], lettered[id] = readers[id], true
		}
	}
	notifyAbsent(ctx, c, c.WorkspaceID, slug, msg, author, letters, lettered, quiet)
	pushAbsent(ctx, c, slug, msg, author, away)
}

// Asked of any message of it. Without a place asked for, the page is the
// one a reader wants: around the first answer they have not read, or the
// end of the thread. ?before=<id> and ?after=<id> page through a long one;
// ?around=<id> is where a link to an answer lands.
//
//borgo:route GET /api/w/{workspace}/channels/{channel}/messages/{message}/thread
func viewThread(w http.ResponseWriter, r *http.Request) {
	const broke = "could not read the thread"
	me, _, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	id, err := strconv.ParseInt(r.PathValue("message"), 10, 64)
	if err != nil {
		fail(w, http.StatusBadRequest, "message id must be a number")
		return
	}
	ref, err := threadOf(r.Context(), c.ID, id)
	if err != nil {
		fail(w, http.StatusNotFound, "no such message")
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
	root, err := loadMessageWhere(r.Context(), c.ID, ref.root, ``)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	out := Thread{Root: root, Answers: []Message{}}
	var readUpto int64
	var chose bool
	switch err := db.DB.QueryRowContext(r.Context(),
		`select following, read_upto from thread_follows where root_id = $1 and user_id = $2`, ref.root, me.UserID).Scan(&chose, &readUpto); err {
	case nil:
		out.Following = chose
	case sql.ErrNoRows:
		// before anybody answered, whoever said it follows what comes
		out.Following = ref.starter == me.UserID
	default:
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	// read from outside the room, nothing in it is counted as waiting
	if out.Following && !c.Left {
		if err := db.DB.QueryRowContext(r.Context(),
			`select count(*), coalesce(min(id), 0) from messages
			  where thread_root = $1 and deleted_at is null and id > $2 and user_id is distinct from $3`,
			ref.root, readUpto, me.UserID).Scan(&out.Unread, &out.FirstUnread); err != nil {
			fail(w, http.StatusInternalServerError, broke)
			return
		}
	}
	read := func(query string, args ...any) ([]Message, error) {
		rows, err := db.DB.QueryContext(r.Context(),
			messageSelect+` where m.thread_root = $1 and m.channel_id = $2 and m.deleted_at is null`+query, append([]any{ref.root, c.ID}, args...)...)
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
	if !hasBefore && !hasAfter && !hasAround && out.FirstUnread != 0 {
		around, hasAround = out.FirstUnread, true
	}
	switch {
	case hasAfter:
		page, err := read(` and m.id > $3 order by m.id limit $4`, after, threadPage+1)
		if err != nil {
			fail(w, http.StatusInternalServerError, broke)
			return
		}
		if len(page) > threadPage {
			page, out.HasNewer = page[:threadPage], true
		}
		out.Answers = append(out.Answers, page...)
	case hasAround:
		// the answer asked for is the last of the older half
		older, newer := threadPage-threadPage/2, threadPage/2
		back, err := read(` and m.id <= $3 order by m.id desc limit $4`, around, older+1)
		if err != nil {
			fail(w, http.StatusInternalServerError, broke)
			return
		}
		if len(back) > older {
			back, out.HasMore = back[:older], true
		}
		slices.Reverse(back)
		ahead, err := read(` and m.id > $3 order by m.id limit $4`, around, newer+1)
		if err != nil {
			fail(w, http.StatusInternalServerError, broke)
			return
		}
		if len(ahead) > newer {
			ahead, out.HasNewer = ahead[:newer], true
		}
		out.Answers = append(append(out.Answers, back...), ahead...)
	default:
		query, args := ` order by m.id desc limit $3`, []any{threadPage + 1}
		if hasBefore {
			query, args = ` and m.id < $3 order by m.id desc limit $4`, []any{before, threadPage + 1}
		}
		page, err := read(query, args...)
		if err != nil {
			fail(w, http.StatusInternalServerError, broke)
			return
		}
		if len(page) > threadPage {
			page, out.HasMore = page[:threadPage], true
		}
		slices.Reverse(page)
		out.Answers = append(out.Answers, page...)
	}
	// the root and the page are decorated together, and told apart again
	all := append([]Message{out.Root}, out.Answers...)
	if err := decorate(r.Context(), all); err != nil {
		borgo.Log(r).Error("decorate thread", "err", err)
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	out.Root, out.Answers = all[0], all[1:]
	out.Saved = savedAmong(r.Context(), me.UserID, all)
	borgo.JSON(w, http.StatusOK, out)
}

// The thread is read to its end: nothing in it waits for this person. Asked
// of any message of it, by whoever opened it. Whoever does not follow it
// had nothing waiting there, and still does not follow it.
//
//borgo:route POST /api/w/{workspace}/channels/{channel}/messages/{message}/thread/read
func readThread(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "read", 240, time.Minute, "slow down a little") {
		return
	}
	id, err := strconv.ParseInt(r.PathValue("message"), 10, 64)
	if err != nil {
		fail(w, http.StatusBadRequest, "message id must be a number")
		return
	}
	ref, err := threadOf(r.Context(), c.ID, id)
	if err != nil {
		fail(w, http.StatusNotFound, "no such message")
		return
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`update thread_follows set read_upto = greatest(read_upto, (select coalesce(max(id), 0) from messages where thread_root = $1))
		  where root_id = $1 and user_id = $2`, ref.root, me.UserID); err != nil {
		fail(w, http.StatusInternalServerError, "could not mark the thread read")
		return
	}
	// the same person's other tabs drop the mark too
	//borgo:topic user:{id}
	if err := borgo.Push(topicOf("user:", me.UserID), "thread-read", ThreadRead{Workspace: r.PathValue("workspace"), RootID: ref.root}); err != nil {
		borgo.Log(r).Error("push thread read", "err", err)
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// a thread somebody follows, as the page of threads shows it
type ThreadEntry struct {
	Root Message `json:"root"`
	// its last answers, oldest first
	Last        []Message `json:"last"`
	Unread      int       `json:"unread"`
	ChannelName string    `json:"channelName"`
	ChannelKind string    `json:"channelKind"`
}

type ThreadList struct {
	Threads []ThreadEntry `json:"threads"`
}

// the threads this person follows in the rooms they can read today: the
// rule of readableJoin, asked of each thread's last answer. A thread with
// no answer left is not one
const followedThreads = `
   from thread_follows tf
   join lateral (select a.* from messages a
                  where a.thread_root = tf.root_id and a.deleted_at is null
                  order by a.id desc limit 1) m on true` + readableJoin + `
  where tf.user_id = $2 and` + readableWhere

// not read by this person in a thread: after the last answer they read,
// and not their own
const unreadAnswers = `a.thread_root = tf.root_id and a.deleted_at is null and a.id > tf.read_upto and a.user_id is distinct from $2`

// The threads one person follows across a workspace, in the rooms they
// are in, those with something unread first, each with its last answers.
//
//borgo:route GET /api/w/{workspace}/threads
func listThreads(w http.ResponseWriter, r *http.Request) {
	const broke = "could not read your threads"
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select t.root_id, t.name, t.kind, t.unread from (
		     select tf.root_id, c.name, c.kind, m.id as last,
		            (select count(*) from messages a where `+unreadAnswers+`) as unread`+followedThreads+` and tf.following and `+access.InSQL+`) t
		  order by (t.unread > 0) desc, t.last desc limit 100`, m.WorkspaceID, me.UserID)
	if err != nil {
		borgo.Log(r).Error("threads", "err", err)
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer rows.Close()
	out := ThreadList{Threads: []ThreadEntry{}}
	var roots []int64
	for rows.Next() {
		var e ThreadEntry
		if err := rows.Scan(&e.Root.ID, &e.ChannelName, &e.ChannelKind, &e.Unread); err != nil {
			fail(w, http.StatusInternalServerError, broke)
			return
		}
		e.Last = []Message{}
		out.Threads = append(out.Threads, e)
		roots = append(roots, e.Root.ID)
	}
	if err := rows.Err(); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if len(roots) == 0 {
		borgo.JSON(w, http.StatusOK, out)
		return
	}
	// the roots and their last answers: these ids were all found in rooms
	// this person reads
	said, err := db.DB.QueryContext(r.Context(),
		messageSelect+` where m.id = any($1) or m.id in (
		     select a.id from unnest($1::bigint[]) r(root)
		      cross join lateral (select id from messages x
		                           where x.thread_root = r.root and x.deleted_at is null
		                           order by x.id desc limit 2) a)
		  order by m.id`, roots)
	if err != nil {
		borgo.Log(r).Error("threads", "err", err)
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer said.Close()
	var all []Message
	for said.Next() {
		var msg Message
		if err := scanMessage(said, &msg); err != nil {
			fail(w, http.StatusInternalServerError, broke)
			return
		}
		all = append(all, msg)
	}
	if err := decorate(r.Context(), all); err != nil {
		borgo.Log(r).Error("threads", "err", err)
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	at := map[int64]*ThreadEntry{}
	for i := range out.Threads {
		at[out.Threads[i].Root.ID] = &out.Threads[i]
	}
	for _, msg := range all {
		if e, ok := at[msg.ID]; ok {
			e.Root = msg
		} else if e, ok := at[msg.ThreadRoot]; ok {
			e.Last = append(e.Last, msg)
		}
	}
	borgo.JSON(w, http.StatusOK, out)
}

// Every thread this person follows here is read to its end, and so is
// every answer that names them in one.
//
//borgo:route POST /api/w/{workspace}/threads/read
func readThreads(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "read", 240, time.Minute, "slow down a little") {
		return
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`update thread_follows f set read_upto = greatest(f.read_upto, t.last)
		   from (select tf.root_id, m.id as last`+followedThreads+`) t
		  where f.root_id = t.root_id and f.user_id = $2`, m.WorkspaceID, me.UserID); err != nil {
		borgo.Log(r).Error("read threads", "err", err)
		fail(w, http.StatusInternalServerError, "could not mark the threads read")
		return
	}
	//borgo:topic user:{id}
	if err := borgo.Push(topicOf("user:", me.UserID), "thread-read", ThreadRead{Workspace: r.PathValue("workspace")}); err != nil {
		borgo.Log(r).Error("push thread read", "err", err)
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// threadCounts is what waits for one person in the threads of a workspace:
// beside the rooms' own counts, never inside them. An answer is counted
// once: where this person is named if it names them, among the threads if
// it does not. Among the threads only in a room they are in; where they are
// named, in any room they may read.
func threadCounts(ctx context.Context, m Membership) (ThreadCounts, error) {
	var out ThreadCounts
	err := db.DB.QueryRowContext(ctx,
		`select coalesce(sum(t.unread), 0), coalesce(sum(t.named), 0) from (
		     select (select count(*) from messages a
		              where `+unreadAnswers+` and tf.following and `+access.InSQL+`
		                and (a.also_in_room or not exists (select 1 from mentions mt where mt.message_id = a.id and mt.user_id = $2))) as unread,
		            (select count(*) from messages a join mentions mt on mt.message_id = a.id and mt.user_id = $2
		              where `+unreadAnswers+` and not a.also_in_room) as named`+followedThreads+` and c.archived_at is null) t`,
		m.WorkspaceID, m.UserID).Scan(&out.Unread, &out.Mentions)
	return out, err
}
