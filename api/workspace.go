package api

import (
	"context"
	"database/sql"
	"net/http"
	"strings"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/lang"
)

// What a workspace weighs and holds, for whoever keeps it in order
type Usage struct {
	StorageBytes int64 `json:"storageBytes"`
	// 0 when this instance sets no limit
	StorageMax int64 `json:"storageMax"`
	Members    int   `json:"members"`
	MaxMembers int   `json:"maxMembers"`
	Rooms      int   `json:"rooms"`
	Messages   int   `json:"messages"`
	Files      int   `json:"files"`
}

//borgo:route GET /api/w/{workspace}/usage
func workspaceUsage(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleAdmin)
	if !ok {
		return
	}
	u := Usage{StorageMax: live().maxStorageBytes, MaxMembers: live().maxMembers}
	err := db.DB.QueryRowContext(r.Context(),
		`select (select count(*) from memberships where workspace_id = $1),
		        (select count(*) from channels where workspace_id = $1 and kind <> 'dm'),
		        (select count(*) from messages msg join channels c on c.id = msg.channel_id
		          where c.workspace_id = $1 and msg.deleted_at is null),
		        (select count(*) from attachments a join channels c on c.id = a.channel_id where c.workspace_id = $1),
		        (select coalesce(sum(a.bytes), 0) from attachments a join channels c on c.id = a.channel_id where c.workspace_id = $1)`,
		m.WorkspaceID).Scan(&u.Members, &u.Rooms, &u.Messages, &u.Files, &u.StorageBytes)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the workspace")
		return
	}
	borgo.JSON(w, http.StatusOK, u)
}

// The rows go in one statement, by the schema's own cascades; the bytes go
// after, because a file with no row is litter and a row with no file is a
// broken message. Everyone inside is told, and their page walks them out.
func deleteWorkspace(ctx context.Context, workspaceID int64) error {
	swept, err := dropWorkspace(ctx, db.DB, workspaceID)
	if err != nil {
		return err
	}
	swept()
	// whoever was in it is still holding its topics
	recheckTopic(topicOf("workspace:", workspaceID))
	return nil
}

type querier interface {
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

// dropWorkspace deletes the rows through q, and hands back what is left to
// do once they are really gone: inside a transaction, after its commit.
func dropWorkspace(ctx context.Context, q querier, workspaceID int64) (func(), error) {
	var files []string
	rows, err := q.QueryContext(ctx,
		`select a.id from attachments a join channels c on c.id = a.channel_id where c.workspace_id = $1
		 union all
		 select f.id from held_files f join held_messages k on k.message_id = f.message_id where k.workspace_id = $1`, workspaceID)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			files = append(files, id)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	var people []int64
	members, err := q.QueryContext(ctx, `select user_id from memberships where workspace_id = $1`, workspaceID)
	if err != nil {
		return nil, err
	}
	for members.Next() {
		var id int64
		if members.Scan(&id) == nil {
			people = append(people, id)
		}
	}
	members.Close()

	// the accounts an import made for people nobody has claimed yet are
	// the workspace's own: they go with it
	placeholders, err := q.QueryContext(ctx,
		`delete from users u using memberships_away a
		  where a.workspace_id = $1 and a.user_id = u.id and a.why = 'unclaimed' and u.placeholder returning u.id`, workspaceID)
	if err != nil {
		return nil, err
	}
	placeholders.Close()
	var slug string
	if err := q.QueryRowContext(ctx, `delete from workspaces where id = $1 returning slug`, workspaceID).Scan(&slug); err != nil {
		return nil, err
	}
	return func() {
		go removeAttachments(files)
		for _, id := range people {
			presence.leave(workspaceID, id)
			userChanged(id, slug)
		}
		revalidateStats()
	}, nil
}

type WorkspaceDeletion struct {
	// the workspace's address, typed out: a click is not enough to close a
	// place other people talk in
	Confirm string `json:"confirm"`
}

//borgo:route DELETE /api/w/{workspace}
func removeWorkspace(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	in, err := borgo.Bind[WorkspaceDeletion](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if strings.ToLower(strings.TrimSpace(in.Confirm)) != r.PathValue("workspace") {
		failField(w, http.StatusBadRequest, "confirm", lang.Say("type the workspace's address to confirm: {address}", "address", r.PathValue("workspace")))
		return
	}
	const broke = "could not delete the workspace"
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer tx.Rollback()
	// closing a workspace is the last thing an owner does with it: decided
	// under the lock that role changes take, by the role held there. An owner
	// demoted while this request was on its way closes nothing, and a
	// workspace somebody else just closed is not there to close
	if lockRoles(r.Context(), tx, m.WorkspaceID) != nil {
		fail(w, http.StatusNotFound, "no such workspace")
		return
	}
	if role, err := roleUnderLock(r.Context(), tx, m.WorkspaceID, m.UserID); err != nil || !role.atLeast(RoleOwner) {
		fail(w, http.StatusForbidden, "your role in this workspace does not allow that")
		return
	}
	// what a hold keeps is not lost by closing the place it is kept in
	if n, err := holdsStanding(r.Context(), m.WorkspaceID, 0); err != nil || n > 0 {
		fail(w, http.StatusConflict, "this workspace has a legal hold standing: release it before closing the workspace")
		return
	}
	swept, err := dropWorkspace(r.Context(), tx, m.WorkspaceID)
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		borgo.Log(r).Error("delete workspace", "err", err)
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	swept()
	audit(r, Event{Kind: "workspace.closed", Workspace: m.WorkspaceID, Target: "/w/" + r.PathValue("workspace")})
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

type MuteToggle struct {
	Muted bool `json:"muted"`
}

// a muted room keeps counting and stops ringing. The row is the same one
// that remembers what was read: a member of a public room may have none yet
//
//borgo:route POST /api/w/{workspace}/channels/{channel}/mute
func muteChannel(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	in, err := borgo.Bind[MuteToggle](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`insert into channel_members (channel_id, user_id, last_read_at, muted, notify)
		 values ($1, $2, now(), $3, case when $3 then 'mentions' else 'all' end)
		 on conflict (channel_id, user_id) do update set muted = $3, notify = case when $3 then 'mentions' else 'all' end`, c.ID, me.UserID, in.Muted); err != nil {
		fail(w, http.StatusInternalServerError, "could not change that")
		return
	}
	userChanged(me.UserID, r.PathValue("workspace"))
	c.Muted = in.Muted
	borgo.JSON(w, http.StatusOK, c)
}
