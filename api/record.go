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
