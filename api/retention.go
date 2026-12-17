package api

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

// How long what is said is kept.
//
// A workspace has a rule for its rooms, and beside it: a room may have its
// own, conversations between people may have theirs, and a file or a voice
// message may leave its message sooner than the message goes. Nothing set,
// everything is kept. A pinned message stays whatever the rule: pinning is
// how something is said to matter past its day. And a legal hold
// (api/holds.go) suspends all of it for the rooms and the people it names.
//
// The rule is written once, in SQL, and read two ways: by the sweep, from
// what each workspace has set, and by the preview, from what an owner is
// about to set - so the preview counts exactly what the sweep would take.

type Retention struct {
	// days a message in a room is kept; 0 keeps everything
	Days int `json:"days"`
	// days a message between people is kept: nil follows the rooms, 0 keeps everything
	DMDays *int `json:"dmDays"`
	// days a file, and a voice message, stays on its message: nil, as long
	// as the message does
	FileDays  *int `json:"fileDays"`
	VoiceDays *int `json:"voiceDays"`
	// the rooms with a rule of their own
	Rooms []RoomRetention `json:"rooms"`
}

type RoomRetention struct {
	ChannelID int64  `json:"channelId"`
	Name      string `json:"name"`
	// 0 keeps everything said in this room
	Days int `json:"days"`
}

// a room's own rule: nil follows the workspace
type RoomRetentionChange struct {
	Days *int `json:"days"`
}

// what a rule would take away now, were it set
type RetentionPreview struct {
	// messages in rooms and in conversations between people
	RoomMessages int `json:"roomMessages"`
	DMMessages   int `json:"dmMessages"`
	// files and voice messages that would leave messages that stay
	Files         int `json:"files"`
	VoiceMessages int `json:"voiceMessages"`
	// what is past its day and stays: pinned, or under a legal hold
	Pinned int `json:"pinned"`
	Held   int `json:"held"`
	// the oldest thing that would go, nil when nothing would
	Oldest *time.Time `json:"oldest"`
}

func validDays(n *int, min int) bool { return n == nil || (*n >= min && *n <= 3650) }

func readRules(ctx context.Context, workspaceID int64) (Retention, error) {
	out := Retention{Rooms: []RoomRetention{}}
	var days, dm, file, voice sql.NullInt64
	if err := db.DB.QueryRowContext(ctx,
		`select retention_days, retention_dm_days, retention_file_days, retention_voice_days from workspaces where id = $1`,
		workspaceID).Scan(&days, &dm, &file, &voice); err != nil {
		return out, err
	}
	out.Days = int(days.Int64)
	out.DMDays, out.FileDays, out.VoiceDays = intOrNil(dm), intOrNil(file), intOrNil(voice)
	return out, nil
}

func intOrNil(n sql.NullInt64) *int {
	if !n.Valid {
		return nil
	}
	v := int(n.Int64)
	return &v
}

//borgo:route GET /api/w/{workspace}/retention
func readRetention(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleAdmin)
	if !ok {
		return
	}
	out, err := readRules(r.Context(), m.WorkspaceID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read that")
		return
	}
	// the rooms with a rule of their own, as far as this admin may know of
	// a room: a private one they are not in is not named to them
	rows, err := db.DB.QueryContext(r.Context(),
		`select c.id, c.name, c.retention_days from channels c
		  where c.workspace_id = $1 and c.kind <> 'dm' and c.retention_days is not null
		    and (c.kind = 'public' or exists (select 1 from channel_members cm where cm.channel_id = c.id and cm.user_id = $2))
		  order by c.name`, m.WorkspaceID, m.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read that")
		return
	}
	defer rows.Close()
	for rows.Next() {
		var room RoomRetention
		if err := rows.Scan(&room.ChannelID, &room.Name, &room.Days); err != nil {
			fail(w, http.StatusInternalServerError, "could not read that")
			return
		}
		out.Rooms = append(out.Rooms, room)
	}
	borgo.JSON(w, http.StatusOK, out)
}

func checkRules(w http.ResponseWriter, in Retention) bool {
	switch {
	case in.Days < 0 || in.Days > 3650:
		failField(w, http.StatusBadRequest, "days", "a number of days from 1 to 3650, or 0 to keep everything")
	case !validDays(in.DMDays, 0):
		failField(w, http.StatusBadRequest, "dmDays", "a number of days from 1 to 3650, or 0 to keep everything")
	case !validDays(in.FileDays, 1):
		failField(w, http.StatusBadRequest, "fileDays", "a number of days from 1 to 3650, or nothing to keep files as long as their messages")
	case !validDays(in.VoiceDays, 1):
		failField(w, http.StatusBadRequest, "voiceDays", "a number of days from 1 to 3650, or nothing to keep files as long as their messages")
	default:
		return true
	}
	return false
}

func daysWords(n int) string {
	if n == 0 {
		return "kept"
	}
	return "kept " + strconv.Itoa(n) + " days"
}

//borgo:route PUT /api/w/{workspace}/retention
func setRetention(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	in, err := borgo.Bind[Retention](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if !checkRules(w, in) {
		return
	}
	var days *int
	if in.Days > 0 {
		days = &in.Days
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`update workspaces set retention_days = $1, retention_dm_days = $3, retention_file_days = $4, retention_voice_days = $5 where id = $2`,
		days, m.WorkspaceID, in.DMDays, in.FileDays, in.VoiceDays); err != nil {
		fail(w, http.StatusInternalServerError, "could not save that")
		return
	}
	what := "everything is kept"
	if in.Days > 0 {
		what = "messages are kept " + strconv.Itoa(in.Days) + " days"
	}
	if in.DMDays != nil {
		what += ", conversations " + daysWords(*in.DMDays)
	}
	if in.FileDays != nil {
		what += ", files " + daysWords(*in.FileDays)
	}
	if in.VoiceDays != nil {
		what += ", voice messages " + daysWords(*in.VoiceDays)
	}
	noted(r, m.WorkspaceID, "retention", what)
	audit(r, Event{Kind: "settings.changed", Workspace: m.WorkspaceID, Target: what})
	// from now, not from the sweeper's next hour: what the owner just asked for is true when the page comes back
	go sweepOld(context.Background())
	in.Rooms = []RoomRetention{}
	borgo.JSON(w, http.StatusOK, in)
}

// A room's own rule, or back to the workspace's. Not a conversation
// between people: those have one rule, the workspace's for all of them.
//
//borgo:route PUT /api/w/{workspace}/channels/{channel}/retention
func setRoomRetention(w http.ResponseWriter, r *http.Request) {
	_, m, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if !m.Role.atLeast(RoleOwner) {
		fail(w, http.StatusForbidden, "your role in this workspace does not allow that")
		return
	}
	if c.Kind == "dm" {
		fail(w, http.StatusBadRequest, "a conversation has no rule of its own: the workspace has one for all of them")
		return
	}
	in, err := borgo.Bind[RoomRetentionChange](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if !validDays(in.Days, 0) {
		failField(w, http.StatusBadRequest, "days", "a number of days from 1 to 3650, or 0 to keep everything")
		return
	}
	if _, err := db.DB.ExecContext(r.Context(), `update channels set retention_days = $1 where id = $2`, in.Days, c.ID); err != nil {
		fail(w, http.StatusInternalServerError, "could not save that")
		return
	}
	what := "#" + c.Name + " follows the workspace"
	if in.Days != nil {
		what = "#" + c.Name + ": messages are " + daysWords(*in.Days)
	}
	noted(r, m.WorkspaceID, "retention", what)
	audit(r, Event{Kind: "settings.changed", Workspace: m.WorkspaceID, Target: what})
	go sweepOld(context.Background())
	borgo.JSON(w, http.StatusOK, in)
}

// What the rules in the body would take away, counted now and changing
// nothing. With channelId, Days is tried as that room's own rule.
type RetentionTrial struct {
	Retention
	ChannelID int64 `json:"channelId"`
	RoomDays  *int  `json:"roomDays"`
}

//borgo:route POST /api/w/{workspace}/retention/preview
func previewRetention(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "retention-preview", 60, time.Hour, "that is a lot of previews") {
		return
	}
	in, err := borgo.Bind[RetentionTrial](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if !checkRules(w, in.Retention) {
		return
	}
	if !validDays(in.RoomDays, 0) {
		failField(w, http.StatusBadRequest, "roomDays", "a number of days from 1 to 3650, or 0 to keep everything")
		return
	}
	// a room's own rule is tried where it can be set (setRoomRetention): in a
	// room this owner reads, and not a conversation. Otherwise the counts
	// would say how much is said, and since when, in a room they are not in
	if in.ChannelID != 0 {
		if c, err := readableChannel(r.Context(), in.ChannelID, m); err != nil || c.Kind == "dm" {
			fail(w, http.StatusNotFound, "no such channel")
			return
		}
	}
	out, err := countPast(r.Context(), m.WorkspaceID, in)
	if err != nil {
		borgo.Log(r).Error("retention: preview", "err", err)
		fail(w, http.StatusInternalServerError, "could not count that")
		return
	}
	borgo.JSON(w, http.StatusOK, out)
}

// ---------------------------------------------------------------------------
// the rule, in SQL

// rulesSet is each workspace's rule as it is set: what the sweep reads
const rulesSet = `rules as (
	select w.id as workspace_id, w.retention_days as room_days, w.retention_dm_days as dm_days,
	       w.retention_file_days as file_days, w.retention_voice_days as voice_days,
	       null::bigint as tried_room, null::int as tried_days, false as tried
	  from workspaces w)`

// rulesTried is one workspace's rule as somebody is about to set it: what
// the preview reads. $1 the workspace, $2-$5 the four numbers, $6 and $7 a
// room and the rule tried for it, $8 whether a room's is tried at all
const rulesTried = `rules as (
	select $1::bigint as workspace_id, nullif($2::int, 0) as room_days, $3::int as dm_days,
	       $4::int as file_days, $5::int as voice_days,
	       $6::bigint as tried_room, $7::int as tried_days, $8::bool as tried)`

// keepDays is the days a message is kept, by the room it is in: null or 0
// keeps it. Read with channels as c and rules as ru
const keepDays = `(case when c.kind = 'dm' then coalesce(ru.dm_days, ru.room_days)
	      when ru.tried and c.id = ru.tried_room then coalesce(ru.tried_days, ru.room_days)
	      else coalesce(c.retention_days, ru.room_days) end)`

// held says a legal hold covers a message: its room's, or its author's.
// Read with messages as m and channels as c
const underHold = `exists (select 1 from legal_holds h where h.workspace_id = c.workspace_id and h.released_at is null
	      and ((h.kind = 'room' and h.channel_id = c.id) or (h.kind = 'person' and h.user_id = m.user_id)))`

// pastMessages is the messages past their day, with whether each is spared.
// A message already deleted by hand is nothing more to take.
const pastMessages = `past as (
	select m.id, m.created_at, c.kind, m.pinned_at is not null as pinned, ` + underHold + ` as held,
	       exists (select 1 from messages a where a.thread_root = m.id) as answered, m.deleted_at is not null as gone
	  from messages m
	  join channels c on c.id = m.channel_id
	  join rules ru on ru.workspace_id = c.workspace_id
	 where ` + keepDays + ` > 0 and m.created_at < now() - make_interval(days => ` + keepDays + `))`

// pastFiles is the files past the day of their kind, on messages that are
// not themselves past theirs (those go with the message)
const pastFiles = `oldfiles as (
	select a.id, a.message_id, a.created_at, a.voice_ms is not null as voice, m.pinned_at is not null as pinned, ` + underHold + ` as held
	  from attachments a
	  join messages m on m.id = a.message_id
	  join channels c on c.id = m.channel_id
	  join rules ru on ru.workspace_id = c.workspace_id
	 where a.created_at < now() - make_interval(days => case when a.voice_ms is null then ru.file_days else ru.voice_days end)
	   and not (` + keepDays + ` > 0 and m.created_at < now() - make_interval(days => ` + keepDays + `)))`

func countPast(ctx context.Context, workspaceID int64, in RetentionTrial) (RetentionPreview, error) {
	var out RetentionPreview
	var oldest, oldestFile sql.NullTime
	args := []any{workspaceID, in.Days, in.DMDays, in.FileDays, in.VoiceDays, in.ChannelID, in.RoomDays, in.ChannelID != 0}
	var pinned, heldN, filePinned, fileHeld int
	if err := db.DB.QueryRowContext(ctx, `with `+rulesTried+`, `+pastMessages+`
		select count(*) filter (where kind <> 'dm' and not pinned and not held and not gone),
		       count(*) filter (where kind = 'dm' and not pinned and not held and not gone),
		       count(*) filter (where pinned and not gone), count(*) filter (where held and not pinned and not gone),
		       min(created_at) filter (where not pinned and not held and not gone)
		  from past`, args...).Scan(&out.RoomMessages, &out.DMMessages, &pinned, &heldN, &oldest); err != nil {
		return out, err
	}
	if err := db.DB.QueryRowContext(ctx, `with `+rulesTried+`, `+pastFiles+`
		select count(*) filter (where not voice and not pinned and not held),
		       count(*) filter (where voice and not pinned and not held),
		       count(*) filter (where pinned), count(*) filter (where held and not pinned),
		       min(created_at) filter (where not pinned and not held)
		  from oldfiles`, args...).Scan(&out.Files, &out.VoiceMessages, &filePinned, &fileHeld, &oldestFile); err != nil {
		return out, err
	}
	out.Pinned, out.Held = pinned+filePinned, heldN+fileHeld
	for _, at := range []sql.NullTime{oldest, oldestFile} {
		if at.Valid && (out.Oldest == nil || at.Time.Before(*out.Oldest)) {
			t := at.Time
			out.Oldest = &t
		}
	}
	return out, nil
}

// ---------------------------------------------------------------------------
// the sweep

func messageIDs(ctx context.Context, query string, args ...any) ([]int64, error) {
	rows, err := db.DB.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

// dropFilesOf takes the files of these messages: the rows, then the bytes
func dropFilesOf(ctx context.Context, ids []int64) error {
	files, err := db.DB.QueryContext(ctx, `delete from attachments where message_id = any($1) returning id`, ids)
	if err != nil {
		return err
	}
	var gone []string
	for files.Next() {
		var key string
		if files.Scan(&key) == nil {
			gone = append(gone, key)
		}
	}
	files.Close()
	removeAttachments(gone)
	return files.Err()
}

// sweepOld takes away what is older than its rule keeps: the message, the
// reactions to it, and its files from where the files are. A message that
// answers still hang under goes as a deleted one does - its words and its
// files, not its place - and is removed for good after the last of them: a
// thread is never left without what it hangs from. Up to 25,000 messages a
// pass: a workspace that sets a short time on a long history is emptied
// over a few hours, not in one, and the database is never held for the
// length of a history. What is pinned stays, and so does what a legal hold
// covers.
func sweepOld(ctx context.Context) {
	emptyOldRoots(ctx)
	for range 50 {
		ids, err := messageIDs(ctx, `with `+rulesSet+`, `+pastMessages+`
			select id from past where not pinned and not held and not answered order by id limit 500`)
		if err != nil {
			borgo.LogContext(ctx).Error("retention", "err", err)
			return
		}
		if len(ids) == 0 {
			break
		}
		if err := dropFilesOf(ctx, ids); err != nil {
			borgo.LogContext(ctx).Error("retention: files", "err", err)
			return
		}
		if _, err := db.DB.ExecContext(ctx, `delete from messages where id = any($1)`, ids); err != nil {
			borgo.LogContext(ctx).Error("retention", "err", err)
			return
		}
	}
	sweepOldFiles(ctx)
}

// emptyOldRoots takes the words and the files of messages past their time
// that answers still hang under, and leaves the messages: what a person
// deleting one would leave.
func emptyOldRoots(ctx context.Context) {
	ids, err := messageIDs(ctx, `with `+rulesSet+`, `+pastMessages+`
		update messages m set deleted_at = now(), body = ''
		  from past where past.id = m.id and not past.pinned and not past.held and past.answered and not past.gone
		returning m.id`)
	if err != nil {
		borgo.LogContext(ctx).Error("retention: threads", "err", err)
		return
	}
	if len(ids) == 0 {
		return
	}
	if err := dropFilesOf(ctx, ids); err != nil {
		borgo.LogContext(ctx).Error("retention: files", "err", err)
		return
	}
	for _, table := range []string{"reactions", "mentions"} {
		if _, err := db.DB.ExecContext(ctx, `delete from `+table+` where message_id = any($1)`, ids); err != nil {
			borgo.LogContext(ctx).Error(fmt.Sprintf("retention: %s", table), "err", err)
		}
	}
}

// sweepOldFiles takes the files and the voice messages past the day of
// their kind off messages that stay. A message that was nothing but its
// file is left as a deleted one is: its place, and nothing in it.
func sweepOldFiles(ctx context.Context) {
	for range 50 {
		rows, err := db.DB.QueryContext(ctx, `with `+rulesSet+`, `+pastFiles+`
			delete from attachments a using (select id, message_id from oldfiles where not pinned and not held order by id limit 500) old
			 where a.id = old.id returning a.id, old.message_id`)
		if err != nil {
			borgo.LogContext(ctx).Error("retention: old files", "err", err)
			return
		}
		var gone []string
		var from []int64
		for rows.Next() {
			var key string
			var message int64
			if rows.Scan(&key, &message) == nil {
				gone, from = append(gone, key), append(from, message)
			}
		}
		rows.Close()
		if len(gone) == 0 {
			return
		}
		removeAttachments(gone)
		if _, err := db.DB.ExecContext(ctx,
			`update messages m set deleted_at = now()
			  where m.id = any($1) and m.body = '' and m.deleted_at is null
			    and not exists (select 1 from attachments a where a.message_id = m.id)
			    and m.fwd_body = '' and not exists (select 1 from polls p where p.message_id = m.id)
			    and not exists (select 1 from voice_sessions v where v.message_id = m.id)`, from); err != nil {
			borgo.LogContext(ctx).Error("retention: emptied messages", "err", err)
		}
	}
}
