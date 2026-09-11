package api

import (
	"log"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

type Workspace struct {
	ID   int64  `json:"id"`
	Slug string `json:"slug"`
	Name string `json:"name"`
	Role Role   `json:"role"`
}

type Channel struct {
	ID          int64  `json:"id"`
	WorkspaceID int64  `json:"workspaceId"`
	Slug        string `json:"slug"`
	Name        string `json:"name"`
	Kind        string `json:"kind"`
	Archived    bool   `json:"archived"`
}

type WorkspaceList struct {
	Workspaces []Workspace `json:"workspaces"`
}

type ChannelList struct {
	Channels []Channel `json:"channels"`
}

var slugRe = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,38}$`)

type NewWorkspace struct {
	Slug string `json:"slug"`
	Name string `json:"name"`
}

//borgo:route POST /api/workspaces
func createWorkspace(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		borgo.JSON(w, http.StatusUnauthorized, ErrorBody{Error: "sign in to continue"})
		return
	}
	in, err := borgo.Bind[NewWorkspace](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	in.Slug = strings.ToLower(strings.TrimSpace(in.Slug))
	in.Name = strings.TrimSpace(in.Name)
	if !slugRe.MatchString(in.Slug) {
		borgo.JSON(w, http.StatusBadRequest, ErrorBody{Error: "2-39 characters: lowercase letters, digits and dashes", Field: "slug"})
		return
	}
	if in.Name == "" || len(in.Name) > 80 {
		borgo.JSON(w, http.StatusBadRequest, ErrorBody{Error: "a name is required, up to 80 characters", Field: "name"})
		return
	}

	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not create the workspace"})
		return
	}
	defer tx.Rollback()

	var ws Workspace
	if err := tx.QueryRowContext(r.Context(),
		`insert into workspaces (slug, name) values ($1, $2) returning id, slug, name`,
		in.Slug, in.Name,
	).Scan(&ws.ID, &ws.Slug, &ws.Name); err != nil {
		if isUnique(err, "workspaces_slug_key") {
			borgo.JSON(w, http.StatusConflict, ErrorBody{Error: "that address is taken", Field: "slug"})
			return
		}
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not create the workspace"})
		return
	}
	// the creator owns it, and a general channel exists from minute one
	if _, err := tx.ExecContext(r.Context(),
		`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner')`,
		ws.ID, me.UserID,
	); err != nil {
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not create the workspace"})
		return
	}
	if _, err := tx.ExecContext(r.Context(),
		`insert into channels (workspace_id, slug, name, kind, created_by) values ($1, 'general', 'general', 'public', $2)`,
		ws.ID, me.UserID,
	); err != nil {
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not create the workspace"})
		return
	}
	if err := tx.Commit(); err != nil {
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not create the workspace"})
		return
	}
	ws.Role = RoleOwner
	// the about page counts these: the copy everyone shares stops being
	// true the moment this row lands
	if err := borgo.RevalidateTag("stats"); err != nil {
		log.Printf("revalidate stats: %v", err)
	}
	borgo.JSON(w, http.StatusCreated, ws)
}

//borgo:route GET /api/workspaces
func listWorkspaces(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		borgo.JSON(w, http.StatusUnauthorized, ErrorBody{Error: "sign in to continue"})
		return
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select w.id, w.slug, w.name, m.role
		   from workspaces w join memberships m on m.workspace_id = w.id
		  where m.user_id = $1 order by w.name`, me.UserID)
	if err != nil {
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not read your workspaces"})
		return
	}
	defer rows.Close()
	out := WorkspaceList{Workspaces: []Workspace{}}
	for rows.Next() {
		var ws Workspace
		if err := rows.Scan(&ws.ID, &ws.Slug, &ws.Name, &ws.Role); err != nil {
			borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not read your workspaces"})
			return
		}
		out.Workspaces = append(out.Workspaces, ws)
	}
	borgo.JSON(w, http.StatusOK, out)
}

type NewChannel struct {
	Slug string `json:"slug"`
	Name string `json:"name"`
	Kind string `json:"kind"`
}

//borgo:route POST /api/w/{workspace}/channels
func createChannel(w http.ResponseWriter, r *http.Request) {
	// a member may open a public channel; a private one is an admin decision,
	// and a guest opens nothing
	me, m, ok := require(w, r, r.PathValue("workspace"), RoleMember)
	if !ok {
		return
	}
	in, err := borgo.Bind[NewChannel](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	in.Slug = strings.ToLower(strings.TrimSpace(in.Slug))
	in.Name = strings.TrimSpace(in.Name)
	if in.Kind == "" {
		in.Kind = "public"
	}
	if in.Kind != "public" && in.Kind != "private" {
		borgo.JSON(w, http.StatusBadRequest, ErrorBody{Error: `kind must be "public" or "private"`, Field: "kind"})
		return
	}
	if in.Kind == "private" && !m.Role.atLeast(RoleAdmin) {
		borgo.JSON(w, http.StatusForbidden, ErrorBody{Error: "only an admin can open a private channel"})
		return
	}
	if !slugRe.MatchString(in.Slug) {
		borgo.JSON(w, http.StatusBadRequest, ErrorBody{Error: "2-39 characters: lowercase letters, digits and dashes", Field: "slug"})
		return
	}
	if in.Name == "" {
		in.Name = in.Slug
	}

	var c Channel
	err = db.DB.QueryRowContext(r.Context(),
		`insert into channels (workspace_id, slug, name, kind, created_by)
		 values ($1, $2, $3, $4, $5)
		 returning id, workspace_id, slug, name, kind, archived_at is not null`,
		m.WorkspaceID, in.Slug, in.Name, in.Kind, me.UserID,
	).Scan(&c.ID, &c.WorkspaceID, &c.Slug, &c.Name, &c.Kind, &c.Archived)
	if err != nil {
		if isUnique(err, "channels_workspace_id_slug_key") {
			borgo.JSON(w, http.StatusConflict, ErrorBody{Error: "a channel with that address already exists", Field: "slug"})
			return
		}
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not create the channel"})
		return
	}
	// the opener is a member of what they opened, private or not
	if _, err := db.DB.ExecContext(r.Context(),
		`insert into channel_members (channel_id, user_id) values ($1, $2) on conflict do nothing`,
		c.ID, me.UserID,
	); err != nil {
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "channel created, but you were not added to it"})
		return
	}
	borgo.JSON(w, http.StatusCreated, c)
}

//borgo:route GET /api/w/{workspace}/channels
func listChannels(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, r.PathValue("workspace"), RoleGuest)
	if !ok {
		return
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select c.id, c.workspace_id, c.slug, c.name, c.kind, c.archived_at is not null
		   from channels c
		  where c.workspace_id = $1
		    and (
		      (c.kind = 'public' and $3 <> 'guest')
		      or exists (select 1 from channel_members cm where cm.channel_id = c.id and cm.user_id = $2)
		    )
		  order by c.kind, c.name`,
		m.WorkspaceID, me.UserID, string(m.Role))
	if err != nil {
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not read the channels"})
		return
	}
	defer rows.Close()
	out := ChannelList{Channels: []Channel{}}
	for rows.Next() {
		var c Channel
		if err := rows.Scan(&c.ID, &c.WorkspaceID, &c.Slug, &c.Name, &c.Kind, &c.Archived); err != nil {
			borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not read the channels"})
			return
		}
		out.Channels = append(out.Channels, c)
	}
	borgo.JSON(w, http.StatusOK, out)
}

type RoleChange struct {
	Username string `json:"username"`
	Role     Role   `json:"role"`
}

//borgo:route POST /api/w/{workspace}/members/role
func changeRole(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, r.PathValue("workspace"), RoleAdmin)
	if !ok {
		return
	}
	in, err := borgo.Bind[RoleChange](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if _, known := roleRank[in.Role]; !known {
		borgo.JSON(w, http.StatusBadRequest, ErrorBody{Error: "unknown role", Field: "role"})
		return
	}
	// an admin may not create an owner, nor touch one: that is the owner's
	// own power, and without this rule an admin promotes themselves
	if in.Role == RoleOwner && !m.Role.atLeast(RoleOwner) {
		borgo.JSON(w, http.StatusForbidden, ErrorBody{Error: "only an owner can hand out ownership"})
		return
	}
	var target Membership
	err = db.DB.QueryRowContext(r.Context(),
		`select m.workspace_id, m.user_id, m.role from memberships m
		   join users u on u.id = m.user_id
		  where m.workspace_id = $1 and u.username = $2`,
		m.WorkspaceID, strings.ToLower(in.Username),
	).Scan(&target.WorkspaceID, &target.UserID, &target.Role)
	if err != nil {
		borgo.JSON(w, http.StatusNotFound, ErrorBody{Error: "no such member"})
		return
	}
	if target.Role == RoleOwner && !m.Role.atLeast(RoleOwner) {
		borgo.JSON(w, http.StatusForbidden, ErrorBody{Error: "only an owner can change an owner"})
		return
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`update memberships set role = $1 where workspace_id = $2 and user_id = $3`,
		string(in.Role), m.WorkspaceID, target.UserID,
	); err != nil {
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not change the role"})
		return
	}
	target.Role = in.Role
	borgo.JSON(w, http.StatusOK, target)
}

func channelIDParam(r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("channel"), 10, 64)
	return id, err == nil
}
