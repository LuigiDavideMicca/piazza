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

	"piazza/db"
)

// A legal hold: an owner says that a room, or what a person wrote, must not
// be lost while something is being settled - a dispute, an audit, a request
// from an authority. While it stands:
//
//   - retention takes nothing the hold covers (api/retention.go);
//   - a message its author or an admin deletes is taken out of the room as
//     any deleted message is, and its words and files are kept aside, read
//     by nobody in the app, carried by the owner's export;
//   - the room cannot be deleted, nor the workspace closed.
//
// It gives nobody anything to read that they could not read before: a hold
// keeps, it does not open. Who set it, when and why is listed for the
// owners and is a line of the security log, as is its release. Released,
// what was kept aside only because of it is destroyed.

type LegalHold struct {
	ID int64 `json:"id"`
	// "room" or "person"
	Kind      string `json:"kind"`
	ChannelID int64  `json:"channelId"`
	UserID    int64  `json:"userId"`
	// the room or the person, as they were named when it was set
	Name   string    `json:"name"`
	Reason string    `json:"reason"`
	SetBy  string    `json:"setBy"`
	SetAt  time.Time `json:"setAt"`
	// nil while it stands
	ReleasedAt *time.Time `json:"releasedAt"`
	ReleasedBy string     `json:"releasedBy"`
	// messages deleted by hand since, and kept aside because of it
	Kept int `json:"kept"`
}

type LegalHolds struct {
	Holds []LegalHold `json:"holds"`
}

type NewLegalHold struct {
	Kind      string `json:"kind"`
	ChannelID int64  `json:"channelId"`
	UserID    int64  `json:"userId"`
	Reason    string `json:"reason"`
}

const maxHolds = 200

// The holds of a workspace, standing first. For its owners alone: that a
// person is held is not an admin's to know.
//
//borgo:route GET /api/w/{workspace}/holds
func listHolds(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select h.id, h.kind, coalesce(h.channel_id, 0), coalesce(h.user_id, 0), h.name, h.reason, h.set_by_name, h.set_at, h.released_at, h.released_by_name,
		        case when h.released_at is not null then 0
		             when h.kind = 'room' then (select count(*) from held_messages k where k.channel_id = h.channel_id)
		             else (select count(*) from held_messages k where k.workspace_id = h.workspace_id and k.user_id = h.user_id) end
		   from legal_holds h where h.workspace_id = $1
		  order by h.released_at is not null, h.id desc limit 500`, m.WorkspaceID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the holds")
		return
	}
	defer rows.Close()
	out := LegalHolds{Holds: []LegalHold{}}
	for rows.Next() {
		var h LegalHold
		if err := rows.Scan(&h.ID, &h.Kind, &h.ChannelID, &h.UserID, &h.Name, &h.Reason, &h.SetBy, &h.SetAt, &h.ReleasedAt, &h.ReleasedBy, &h.Kept); err != nil {
			fail(w, http.StatusInternalServerError, "could not read the holds")
			return
		}
		out.Holds = append(out.Holds, h)
	}
	borgo.JSON(w, http.StatusOK, out)
}

//borgo:route POST /api/w/{workspace}/holds
func setHold(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "hold", 30, time.Hour, "that is a lot of holds") {
		return
	}
	in, err := borgo.Bind[NewLegalHold](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	reason := strings.Join(strings.Fields(in.Reason), " ")
	if utf8.RuneCountInString(reason) > 200 {
		failField(w, http.StatusBadRequest, "reason", "the reason is at most 200 characters: the name of the matter, not its story")
		return
	}
	h := LegalHold{Kind: in.Kind, Reason: reason, SetBy: "@" + me.Username}
	var channel, user any
	switch in.Kind {
	case "room":
		// a room this owner may read: holding is not a way to learn that a
		// private room exists
		c, err := readableChannel(r.Context(), in.ChannelID, m)
		if err != nil || c.Kind == "dm" {
			failField(w, http.StatusNotFound, "channelId", "no such room")
			return
		}
		h.ChannelID, h.Name, channel = c.ID, "#"+c.Name, c.ID
	case "person":
		// anybody who is or was of the workspace and still has an account:
		// what somebody wrote before leaving is often what is to be kept
		var username string
		err := db.DB.QueryRowContext(r.Context(),
			`select u.username from users u
			  where u.id = $2 and u.bot_of is null and (
			        exists (select 1 from memberships mem where mem.workspace_id = $1 and mem.user_id = u.id)
			     or exists (select 1 from messages msg join channels c on c.id = msg.channel_id where c.workspace_id = $1 and msg.user_id = u.id))`,
			m.WorkspaceID, in.UserID).Scan(&username)
		if err != nil {
			failField(w, http.StatusNotFound, "userId", "no such person in this workspace")
			return
		}
		h.UserID, h.Name, user = in.UserID, "@"+username, in.UserID
	default:
		failField(w, http.StatusBadRequest, "kind", "a hold is on a room or on a person")
		return
	}
	var standing int
	if err := db.DB.QueryRowContext(r.Context(),
		`select count(*) from legal_holds where workspace_id = $1 and released_at is null`, m.WorkspaceID).Scan(&standing); err != nil {
		fail(w, http.StatusInternalServerError, "could not set the hold")
		return
	}
	if standing >= maxHolds {
		fail(w, http.StatusConflict, "that is the most holds a workspace keeps at once: release one first")
		return
	}
	err = db.DB.QueryRowContext(r.Context(),
		`insert into legal_holds (workspace_id, kind, channel_id, user_id, name, reason, set_by, set_by_name)
		 values ($1, $2, $3, $4, $5, $6, $7, $8) returning id, set_at`,
		m.WorkspaceID, h.Kind, channel, user, h.Name, reason, me.UserID, h.SetBy).Scan(&h.ID, &h.SetAt)
	if isUnique(err, "legal_holds_room") || isUnique(err, "legal_holds_person") {
		fail(w, http.StatusConflict, "that is already under a hold")
		return
	}
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not set the hold")
		return
	}
	// the reason is the owner's own words, and the log holds none of those:
	// it says that there is one, the list says what it is
	audit(r, Event{Kind: "hold.set", Workspace: m.WorkspaceID, Subject: h.UserID, Target: h.Name})
	borgo.JSON(w, http.StatusCreated, h)
}

// Released: retention runs again over what it covered, and what was kept
// aside only because of it is destroyed.
//
//borgo:route DELETE /api/w/{workspace}/holds/{id}
func releaseHold(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	var name string
	var user sql.NullInt64
	err := db.DB.QueryRowContext(r.Context(),
		`update legal_holds set released_at = now(), released_by_name = $3
		  where id = $1 and workspace_id = $2 and released_at is null returning name, user_id`,
		id, m.WorkspaceID, "@"+me.Username).Scan(&name, &user)
	if err != nil {
		fail(w, http.StatusNotFound, "no such hold, or it was released already")
		return
	}
	audit(r, Event{Kind: "hold.released", Workspace: m.WorkspaceID, Subject: user.Int64, Target: name})
	go func() {
		ctx := context.Background()
		purgeUnheld(ctx, m.WorkspaceID)
		sweepOld(ctx)
	}()
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// ---------------------------------------------------------------------------
// what a hold does to the rest

// heldNow says whether a standing hold covers a message of this room by
// this author
func heldNow(ctx context.Context, q querier, c Channel, author int64) (bool, error) {
	var yes bool
	err := q.QueryRowContext(ctx,
		`select exists (select 1 from legal_holds h where h.workspace_id = $1 and h.released_at is null
		   and ((h.kind = 'room' and h.channel_id = $2) or (h.kind = 'person' and h.user_id = $3)))`,
		c.WorkspaceID, c.ID, nullID(author)).Scan(&yes)
	return yes, err
}

// keepAside is what deleting a message does first when a hold covers it:
// the words and the files' rows are copied aside, in the transaction that
// deletes them. It answers whether it did: the files' bytes are then left
// where they are.
func keepAside(ctx context.Context, tx *sql.Tx, c Channel, msg Message, by string) (bool, error) {
	covered, err := heldNow(ctx, tx, c, msg.UserID)
	if err != nil || !covered {
		return false, err
	}
	if _, err := tx.ExecContext(ctx,
		`insert into held_messages (message_id, workspace_id, channel_id, user_id, body, said_at, deleted_by_name)
		 select m.id, $2, m.channel_id, m.user_id, m.body, m.created_at, $3 from messages m where m.id = $1
		 on conflict (message_id) do nothing`, msg.ID, c.WorkspaceID, by); err != nil {
		return false, err
	}
	_, err = tx.ExecContext(ctx,
		`insert into held_files (id, message_id, filename, mime, bytes, voice_ms)
		 select a.id, a.message_id, a.filename, a.mime, a.bytes, a.voice_ms from attachments a where a.message_id = $1
		 on conflict (id) do nothing`, msg.ID)
	return err == nil, err
}

// purgeUnheld destroys what was kept aside and is covered by no standing
// hold any more: the rows, then the files' bytes
func purgeUnheld(ctx context.Context, workspaceID int64) {
	rows, err := db.DB.QueryContext(ctx,
		`with free as (
		   select k.message_id from held_messages k
		    where k.workspace_id = $1 and not exists (
		          select 1 from legal_holds h where h.workspace_id = k.workspace_id and h.released_at is null
		             and ((h.kind = 'room' and h.channel_id = k.channel_id) or (h.kind = 'person' and h.user_id = k.user_id)))),
		 files as (delete from held_files f using free where f.message_id = free.message_id returning f.id),
		 gone as (delete from held_messages k using free where k.message_id = free.message_id)
		 select id from files`, workspaceID)
	if err != nil {
		log.Printf("holds: purge: %v", err)
		return
	}
	var keys []string
	for rows.Next() {
		var key string
		if rows.Scan(&key) == nil {
			keys = append(keys, key)
		}
	}
	rows.Close()
	removeAttachments(keys)
}

// roomHeld says whether deleting a room would lose something a hold keeps:
// the room is held, or somebody who is held wrote in it, or something
// deleted from it is kept aside
func roomHeld(ctx context.Context, c Channel) (bool, error) {
	var yes bool
	err := db.DB.QueryRowContext(ctx,
		`select exists (select 1 from legal_holds h where h.workspace_id = $1 and h.released_at is null and (
		          (h.kind = 'room' and h.channel_id = $2)
		       or (h.kind = 'person' and exists (select 1 from messages m where m.channel_id = $2 and m.user_id = h.user_id))))
		     or exists (select 1 from held_messages k where k.channel_id = $2)`, c.WorkspaceID, c.ID).Scan(&yes)
	return yes, err
}

// holdsStanding counts the holds that stand in a workspace, or on one room
func holdsStanding(ctx context.Context, workspaceID, channelID int64) (int, error) {
	var n int
	err := db.DB.QueryRowContext(ctx,
		`select count(*) from legal_holds where workspace_id = $1 and released_at is null and ($2 = 0 or (kind = 'room' and channel_id = $2))`,
		workspaceID, channelID).Scan(&n)
	return n, err
}
