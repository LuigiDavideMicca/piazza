package api

import (
	"context"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/access"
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
		borgo.Log(r).Error(fmt.Sprintf("workspace record: %s %s by @%s was not written", action, target, me.Username), "err", err)
	}
}

// notedIn writes a line that names a room. For a private room it keeps
// beside it the same line with the room unnamed (hidden): what an admin who
// is not in the room reads. The rest of the app hides such a room from them,
// and the record did not (attack round A13).
func notedIn(r *http.Request, workspaceID int64, action, target, hidden string, c Channel) {
	if c.Kind != "private" {
		noted(r, workspaceID, action, target)
		return
	}
	me, _ := borgo.GetSession[Me](r)
	if _, err := db.DB.ExecContext(context.WithoutCancel(r.Context()),
		`insert into workspace_actions (workspace_id, actor_id, actor_name, action, target, private_room, hidden_target) values ($1, $2, $3, $4, $5, $6, $7)`,
		workspaceID, me.UserID, "@"+me.Username, action, cutTo(target, 300), c.ID, cutTo(hidden, 300)); err != nil {
		borgo.Log(r).Error(fmt.Sprintf("workspace record: %s by @%s was not written", action, me.Username), "err", err)
	}
}

// how the record names a private room to whoever is not in it, as the
// reports do (docs/reports.md)
const unnamedRoom = "a private room"

//borgo:route GET /api/w/{workspace}/actions
func listActions(w http.ResponseWriter, r *http.Request) {
	_, m, ok := requireTo(w, r, access.ReadRecord)
	if !ok {
		return
	}
	before, _ := strconv.ParseInt(r.URL.Query().Get("before"), 10, 64)
	rows, err := db.DB.QueryContext(r.Context(),
		`select a.id, a.actor_name, a.action,
		        case when a.private_room is null or exists (select 1 from channel_members cm where cm.channel_id = a.private_room and cm.user_id = $4)
		             then a.target else coalesce(a.hidden_target, '') end,
		        a.at
		   from workspace_actions a
		  where a.workspace_id = $1 and ($2 = 0 or a.id < $2) order by a.id desc limit $3`, m.WorkspaceID, before, actionsPage+1, m.UserID)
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
