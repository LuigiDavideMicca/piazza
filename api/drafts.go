package api

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

// What a person has half written in a room or a thread, kept for them so
// that it follows them to their other devices. The words only, never a
// file; read and written by that person alone, said on their own topic so
// that their other tabs see it, and let go of when it is sent, when they
// can no longer read the room (forgetLost), after DRAFT_DAYS untouched, or
// with the account. Whoever asked to keep drafts on the device keeps none
// here.

// the most drafts one person keeps here, in every room and thread together
const maxDrafts = 200

type Draft struct {
	ChannelID int64 `json:"channelId"`
	// 0 for the room's own field, or the message a thread hangs under
	Thread int64 `json:"thread"`
	// "" when there is none
	Body      string     `json:"body"`
	UpdatedAt *time.Time `json:"updatedAt"`
}

type DraftSave struct {
	Thread int64  `json:"thread"`
	Body   string `json:"body"`
	// the tab that wrote it, said back with it so that tab knows its own
	// words when they come back. Any short string the browser chose
	Tab string `json:"tab"`
}

// said on user:{id} when a draft of theirs changed, from any device
type DraftChanged struct {
	Workspace string `json:"workspace"`
	Draft
	Tab string `json:"tab"`
}

type DraftsSetting struct {
	// kept on the device written on, and nowhere else
	Local bool `json:"local"`
}

func draftsLocal(ctx context.Context, userID int64) (bool, error) {
	var local bool
	err := db.DB.QueryRowContext(ctx, `select drafts_local from users where id = $1`, userID).Scan(&local)
	return local, err
}

// the thread a draft is for: the message it hangs under, of this room
func draftThread(ctx context.Context, channelID, id int64) (int64, error) {
	if id == 0 {
		return 0, nil
	}
	ref, err := threadOf(ctx, channelID, id)
	return ref.root, err
}

func draftTold(userID int64, slug string, d Draft, tab string) {
	//borgo:topic user:{id}
	if err := borgo.Push(topicOf("user:", userID), "draft", DraftChanged{Workspace: slug, Draft: d, Tab: tab}); err != nil {
		log.Printf("push draft: %v", err)
	}
}

//borgo:route GET /api/w/{workspace}/channels/{channel}/draft
func readDraft(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	thread, err := strconv.ParseInt(r.URL.Query().Get("thread"), 10, 64)
	if r.URL.Query().Get("thread") == "" {
		thread, err = 0, nil
	}
	if err != nil || thread < 0 {
		failField(w, http.StatusBadRequest, "thread", "thread must be a number")
		return
	}
	d := Draft{ChannelID: c.ID, Thread: thread}
	var at time.Time
	err = db.DB.QueryRowContext(r.Context(),
		`select body, updated_at from drafts
		  where user_id = $1 and channel_id = $2 and thread_root = $3
		    and updated_at > now() - make_interval(days => $4)`,
		me.UserID, c.ID, thread, live().draftDays).Scan(&d.Body, &at)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		fail(w, http.StatusInternalServerError, "could not read the draft")
		return
	}
	if err == nil {
		d.UpdatedAt = &at
	}
	borgo.JSON(w, http.StatusOK, d)
}

// The draft as it is now: written over whatever was there, the last word
// winning, at the server's own time. Nothing written clears it.
//
//borgo:route PUT /api/w/{workspace}/channels/{channel}/draft
func saveDraft(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	// a field saves a moment after the typing stops: a few a second is a script
	if !throttleUser(w, me.UserID, "draft", 240, time.Minute, "slow down a little") {
		return
	}
	in, err := borgo.Bind[DraftSave](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if len(in.Tab) > 64 {
		in.Tab = in.Tab[:64]
	}
	// a NUL is no letter, and the database takes no text with one in it
	body := strings.ReplaceAll(in.Body, string(rune(0)), "")
	if strings.TrimSpace(body) == "" {
		body = ""
	}
	if utf8.RuneCountInString(body) > maxBody {
		failField(w, http.StatusBadRequest, "body", "a message is 1 to 8000 characters, or at least a file")
		return
	}
	thread, err := draftThread(r.Context(), c.ID, in.Thread)
	if err != nil {
		failField(w, http.StatusNotFound, "thread", "the message answered is not in this room")
		return
	}
	d := Draft{ChannelID: c.ID, Thread: thread, Body: body}
	local, err := writeDraft(r.Context(), me.UserID, &d)
	if local {
		fail(w, http.StatusConflict, "you keep your drafts on this device only: Settings says so")
		return
	}
	if err != nil {
		borgo.Log(r).Error("save draft", "err", err)
		fail(w, http.StatusInternalServerError, "could not save the draft")
		return
	}
	draftTold(me.UserID, r.PathValue("workspace"), d, in.Tab)
	borgo.JSON(w, http.StatusOK, d)
}

// writeDraft keeps d, or with no words lets go of it. Whether the person
// keeps their drafts on their device is read under a lock on their row, the
// one setDraftsLocal takes to turn it on: a save on its way as they turn it
// on is either refused or let go of with the rest, never kept after. Past
// maxDrafts, the drafts untouched the longest go.
func writeDraft(ctx context.Context, userID int64, d *Draft) (local bool, err error) {
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	if err := tx.QueryRowContext(ctx, `select drafts_local from users where id = $1 for share`, userID).Scan(&local); err != nil || local {
		return local, err
	}
	if d.Body == "" {
		_, err = tx.ExecContext(ctx,
			`delete from drafts where user_id = $1 and channel_id = $2 and thread_root = $3`, userID, d.ChannelID, d.Thread)
	} else {
		var at time.Time
		err = tx.QueryRowContext(ctx,
			`insert into drafts (user_id, channel_id, thread_root, body) values ($1, $2, $3, $4)
			 on conflict (user_id, channel_id, thread_root) do update set body = excluded.body, updated_at = now()
			 returning updated_at`, userID, d.ChannelID, d.Thread, d.Body).Scan(&at)
		d.UpdatedAt = &at
		if err == nil {
			_, err = tx.ExecContext(ctx,
				`delete from drafts where user_id = $1 and (channel_id, thread_root) not in (
				   select channel_id, thread_root from drafts where user_id = $1 order by updated_at desc limit $2)`, userID, maxDrafts)
		}
	}
	if err != nil {
		return false, err
	}
	return false, tx.Commit()
}

// clearDraft is a draft sent: it is gone from every device of its writer
func clearDraft(ctx context.Context, userID, channelID, thread int64, slug string) {
	res, err := db.DB.ExecContext(ctx,
		`delete from drafts where user_id = $1 and channel_id = $2 and thread_root = $3`, userID, channelID, thread)
	if err != nil {
		borgo.LogContext(ctx).Error("clear draft", "err", err)
		return
	}
	if n, _ := res.RowsAffected(); n > 0 {
		draftTold(userID, slug, Draft{ChannelID: channelID, Thread: thread}, "")
	}
}

// Kept on the device or on the server too. Turned to the device, every
// draft the server holds of this person's is let go of at once.
//
//borgo:route PUT /api/profile/drafts
func setDraftsLocal(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	if !throttleUser(w, me.UserID, "profile", 60, time.Hour, "that is a lot of changes") {
		return
	}
	in, err := borgo.Bind[DraftsSetting](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err == nil {
		defer tx.Rollback()
		_, err = tx.ExecContext(r.Context(), `update users set drafts_local = $2 where id = $1`, me.UserID, in.Local)
	}
	if err == nil && in.Local {
		_, err = tx.ExecContext(r.Context(), `delete from drafts where user_id = $1`, me.UserID)
	}
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not save that")
		return
	}
	//borgo:topic user:{id}
	if err := borgo.Push(topicOf("user:", me.UserID), "drafts", in); err != nil {
		borgo.Log(r).Error("push drafts setting", "err", err)
	}
	borgo.JSON(w, http.StatusOK, in)
}

// drafts untouched for DRAFT_DAYS go, a few thousand at a time
func sweepDrafts(ctx context.Context) {
	for range 100 {
		res, err := db.DB.ExecContext(ctx,
			`delete from drafts where ctid in (
			   select ctid from drafts where updated_at < now() - make_interval(days => $1) limit 5000)`, live().draftDays)
		if err != nil {
			borgo.LogContext(ctx).Error("sweep drafts", "err", err)
			return
		}
		if n, _ := res.RowsAffected(); n < 5000 {
			return
		}
	}
}
