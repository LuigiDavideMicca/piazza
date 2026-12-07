package api

import (
	"context"
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

// What was done to a workspace and by whom - who was let in, shown the
// door, given another role; which rooms opened, closed, changed hands -
// kept for its admins to read. Written after the thing is done, by the
// handler that did it; a line that cannot be written is logged and does
// not undo what happened.

type Action struct {
	ID     int64     `json:"id"`
	Actor  string    `json:"actor"`
	Action string    `json:"action"`
	Target string    `json:"target"`
	At     time.Time `json:"at"`
}

type ActionList struct {
	Actions []Action `json:"actions"`
	// older ones exist: ask again with before=<the last id>
	HasMore bool `json:"hasMore"`
}

const actionsPage = 50

func noted(r *http.Request, workspaceID int64, action, target string) {
	me, _ := borgo.GetSession[Me](r)
	if _, err := db.DB.ExecContext(context.WithoutCancel(r.Context()),
		`insert into workspace_actions (workspace_id, actor_id, actor_name, action, target) values ($1, $2, $3, $4, $5)`,
		workspaceID, me.UserID, "@"+me.Username, action, cutTo(target, 300)); err != nil {
		log.Printf("workspace record: %s %s by @%s was not written: %v", action, target, me.Username, err)
	}
}

//borgo:route GET /api/w/{workspace}/actions
func listActions(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleAdmin)
	if !ok {
		return
	}
	before, _ := strconv.ParseInt(r.URL.Query().Get("before"), 10, 64)
	rows, err := db.DB.QueryContext(r.Context(),
		`select id, actor_name, action, target, at from workspace_actions
		  where workspace_id = $1 and ($2 = 0 or id < $2) order by id desc limit $3`, m.WorkspaceID, before, actionsPage+1)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the record")
		return
	}
	defer rows.Close()
	out := ActionList{Actions: []Action{}}
	for rows.Next() {
		var a Action
		if err := rows.Scan(&a.ID, &a.Actor, &a.Action, &a.Target, &a.At); err != nil {
			fail(w, http.StatusInternalServerError, "could not read the record")
			return
		}
		out.Actions = append(out.Actions, a)
	}
	if len(out.Actions) > actionsPage {
		out.Actions, out.HasMore = out.Actions[:actionsPage], true
	}
	borgo.JSON(w, http.StatusOK, out)
}

// ---------------------------------------------------------------------------
// how long what is said is kept

type Retention struct {
	// days a message is kept; 0 keeps everything
	Days int `json:"days"`
}

//borgo:route GET /api/w/{workspace}/retention
func readRetention(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleAdmin)
	if !ok {
		return
	}
	var out Retention
	if err := db.DB.QueryRowContext(r.Context(),
		`select coalesce(retention_days, 0) from workspaces where id = $1`, m.WorkspaceID).Scan(&out.Days); err != nil {
		fail(w, http.StatusInternalServerError, "could not read that")
		return
	}
	borgo.JSON(w, http.StatusOK, out)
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
	if in.Days < 0 || in.Days > 3650 {
		failField(w, http.StatusBadRequest, "days", "a number of days from 1 to 3650, or 0 to keep everything")
		return
	}
	var days *int
	if in.Days > 0 {
		days = &in.Days
	}
	if _, err := db.DB.ExecContext(r.Context(), `update workspaces set retention_days = $1 where id = $2`, days, m.WorkspaceID); err != nil {
		fail(w, http.StatusInternalServerError, "could not save that")
		return
	}
	what := "everything is kept"
	if in.Days > 0 {
		what = "messages are kept " + strconv.Itoa(in.Days) + " days"
	}
	noted(r, m.WorkspaceID, "retention", what)
	audit(r, Event{Kind: "settings.changed", Workspace: m.WorkspaceID, Target: what})
	// from now, not from the sweeper's next hour: what the owner just asked for is true when the page comes back
	if in.Days > 0 {
		go sweepOld(context.Background())
	}
	borgo.JSON(w, http.StatusOK, in)
}

// sweepOld takes away what is older than its workspace keeps: the message,
// the reactions to it, and its files from the disk. A message that answers
// still hang under goes as a deleted one does - its words and its files,
// not its place - and is removed for good after the last of them: a thread
// is never left without what it hangs from. Up to 25,000 messages a pass: a
// workspace that sets a short time on a long history is emptied over a few
// hours, not in one. A pinned
// message stays: pinning is how something is said to matter past its day.
// A batch at a time, so a workspace that just set a short time does not
// hold the database for the length of its history.
func sweepOld(ctx context.Context) {
	emptyOldRoots(ctx)
	for range 50 {
		rows, err := db.DB.QueryContext(ctx,
			`select m.id from messages m
			   join channels c on c.id = m.channel_id
			   join workspaces w on w.id = c.workspace_id
			  where w.retention_days is not null and m.pinned_at is null
			    and m.created_at < now() - make_interval(days => w.retention_days)
			    and not exists (select 1 from messages a where a.thread_root = m.id)
			  order by m.id limit 500`)
		if err != nil {
			log.Printf("retention: %v", err)
			return
		}
		var ids []int64
		for rows.Next() {
			var id int64
			if rows.Scan(&id) == nil {
				ids = append(ids, id)
			}
		}
		rows.Close()
		if len(ids) == 0 {
			return
		}
		files, err := db.DB.QueryContext(ctx, `delete from attachments where message_id = any($1) returning id`, ids)
		if err != nil {
			log.Printf("retention: files: %v", err)
			return
		}
		for files.Next() {
			var key string
			if files.Scan(&key) == nil {
				if err := uploads.Remove(key); err != nil {
					log.Printf("retention: file %s: %v", key, err)
				}
			}
		}
		files.Close()
		if _, err := db.DB.ExecContext(ctx, `delete from messages where id = any($1)`, ids); err != nil {
			log.Printf("retention: %v", err)
			return
		}
	}
}

// emptyOldRoots takes the words and the files of messages past their time
// that answers still hang under, and leaves the messages: what a person
// deleting one would leave.
func emptyOldRoots(ctx context.Context) {
	rows, err := db.DB.QueryContext(ctx,
		`update messages m set deleted_at = now(), body = ''
		   from channels c join workspaces w on w.id = c.workspace_id
		  where c.id = m.channel_id and w.retention_days is not null
		    and m.pinned_at is null and m.deleted_at is null
		    and m.created_at < now() - make_interval(days => w.retention_days)
		    and exists (select 1 from messages a where a.thread_root = m.id)
		returning m.id`)
	if err != nil {
		log.Printf("retention: threads: %v", err)
		return
	}
	var ids []int64
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	if len(ids) == 0 {
		return
	}
	files, err := db.DB.QueryContext(ctx, `delete from attachments where message_id = any($1) returning id`, ids)
	if err != nil {
		log.Printf("retention: files: %v", err)
		return
	}
	for files.Next() {
		var key string
		if files.Scan(&key) == nil {
			if err := uploads.Remove(key); err != nil {
				log.Printf("retention: file %s: %v", key, err)
			}
		}
	}
	files.Close()
	for _, table := range []string{"reactions", "mentions"} {
		if _, err := db.DB.ExecContext(ctx, `delete from `+table+` where message_id = any($1)`, ids); err != nil {
			log.Printf("retention: %s: %v", table, err)
		}
	}
}
