package api

import (
	"context"
	"log"
	"net/http"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/access"
	"piazza/db"
)

// Back from a holiday, a hundred rooms say something is new, and none of it
// is still news. Every room is read to now, in one workspace or in all of
// them, and so is every thread followed there: what names this person, in
// a room or in a thread, is read with it, since that is what reading a room
// does too.
//
// Only what this person may read is touched, by the rule every room is read
// by (access.ReadableSQL): a public room they left is read too, since their
// name still reaches them there, and a guest is given no row in a room they
// were not let into - a row is what lets a guest read. In a public room a
// member's row says what they have read and nothing more.

type ReadAll struct {
	Workspace string `json:"workspace"`
}

type ReadAllDone struct {
	// the rooms that had something unread, now read
	Rooms int `json:"rooms"`
}

// readEverything reads every room and every followed thread of one
// workspace for one person, up to now. The rooms that had something new
// are the only ones written: a member of a workspace with five hundred
// public rooms they never opened gets no five hundred rows for nothing.
func readEverything(ctx context.Context, m Membership) (int, error) {
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx,
		`insert into channel_members (channel_id, user_id, last_read_at)
		 select c.id, $2, now()
		   from channels c
		   join memberships mem on mem.workspace_id = c.workspace_id and mem.user_id = $2 and `+presentMem+`
		   left join channel_members cm on cm.channel_id = c.id and cm.user_id = $2
		  where c.workspace_id = $1 and `+access.ReadableSQL+`
		    and exists (select 1 from messages msg
		                 where msg.channel_id = c.id and msg.deleted_at is null
		                   and msg.created_at > coalesce(cm.last_read_at, mem.created_at))
		 on conflict (channel_id, user_id) do update set last_read_at = greatest(channel_members.last_read_at, excluded.last_read_at)`,
		m.WorkspaceID, m.UserID)
	if err != nil {
		return 0, err
	}
	rooms, _ := res.RowsAffected()
	if _, err := tx.ExecContext(ctx,
		`update thread_follows f set read_upto = greatest(f.read_upto, t.last)
		   from (select tf.root_id, m.id as last`+followedThreads+`) t
		  where f.root_id = t.root_id and f.user_id = $2`, m.WorkspaceID, m.UserID); err != nil {
		return 0, err
	}
	return int(rooms), tx.Commit()
}

// toldReadAll tells this person's other tabs and devices: each refreshes what it
// counts for the workspace
func toldReadAll(userID int64, slug string) {
	//borgo:topic user:{id}
	if err := borgo.Push(topicOf("user:", userID), "read-all", ReadAll{Workspace: slug}); err != nil {
		log.Printf("push read all: %v", err)
	}
}

// Every room of one workspace, read.
//
//borgo:route POST /api/w/{workspace}/read
func readWorkspace(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "read-all", 20, time.Minute, "slow down a little") {
		return
	}
	n, err := readEverything(r.Context(), m)
	if err != nil {
		borgo.Log(r).Error("read workspace", "err", err)
		fail(w, http.StatusInternalServerError, "could not mark the rooms read")
		return
	}
	toldReadAll(me.UserID, r.PathValue("workspace"))
	waitingKept.forget(me.UserID)
	borgo.JSON(w, http.StatusOK, ReadAllDone{Rooms: n})
}

// Every room of every workspace this person is in, read.
//
//borgo:route POST /api/read
func readAllWorkspaces(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	if !throttleUser(w, me.UserID, "read-all", 20, time.Minute, "slow down a little") {
		return
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select mem.workspace_id, w.slug, mem.role from memberships mem join workspaces w on w.id = mem.workspace_id
		  where mem.user_id = $1 and `+presentMem+` order by mem.workspace_id`, me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not mark the rooms read")
		return
	}
	type place struct {
		m    Membership
		slug string
	}
	var mine []place
	for rows.Next() {
		p := place{m: Membership{UserID: me.UserID}}
		if err := rows.Scan(&p.m.WorkspaceID, &p.slug, &p.m.Role); err != nil {
			rows.Close()
			fail(w, http.StatusInternalServerError, "could not mark the rooms read")
			return
		}
		mine = append(mine, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		fail(w, http.StatusInternalServerError, "could not mark the rooms read")
		return
	}
	total := 0
	for _, p := range mine {
		n, err := readEverything(r.Context(), p.m)
		if err != nil {
			borgo.Log(r).Error("read all", "err", err)
			fail(w, http.StatusInternalServerError, "could not mark the rooms read")
			return
		}
		total += n
		toldReadAll(me.UserID, p.slug)
	}
	waitingKept.forget(me.UserID)
	borgo.JSON(w, http.StatusOK, ReadAllDone{Rooms: total})
}
