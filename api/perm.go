package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

// Four levels, ordered. The rank is what lets a handler ask "admin or above"
// instead of listing the roles it accepts and forgetting one when a level is
// added later.
//
//borgo:type Role "owner" | "admin" | "member" | "guest"
type Role string

const (
	RoleGuest  Role = "guest"
	RoleMember Role = "member"
	RoleAdmin  Role = "admin"
	RoleOwner  Role = "owner"
)

var roleRank = map[Role]int{RoleGuest: 0, RoleMember: 1, RoleAdmin: 2, RoleOwner: 3}

func (r Role) atLeast(min Role) bool { return roleRank[r] >= roleRank[min] }

type Membership struct {
	WorkspaceID int64 `json:"workspaceId"`
	UserID      int64 `json:"userId"`
	Role        Role  `json:"role"`
}

type ErrorBody struct {
	Error string `json:"error"`
	Field string `json:"field,omitempty"`
}

// Written past borgo.JSON on purpose. The generator follows helpers, and it
// leaves an error out of a route's type only when the status is a constant
// at the call: through a helper that takes the status, ErrorBody joined the
// response type of every route that can refuse. FRICTION F17.
func refuse(w http.ResponseWriter, status int, body ErrorBody) {
	raw, err := json.Marshal(body)
	if err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	w.Write(raw)
}

func fail(w http.ResponseWriter, status int, message string) {
	refuse(w, status, ErrorBody{Error: message})
}

func failField(w http.ResponseWriter, status int, field, message string) {
	refuse(w, status, ErrorBody{Error: message, Field: field})
}

// Read per request from the database, never from the session: a role that
// rides in a signed cookie outlives the demotion that revoked it.
func membership(ctx context.Context, workspaceSlug string, userID int64) (Membership, error) {
	var m Membership
	err := db.DB.QueryRowContext(ctx,
		`select m.workspace_id, m.user_id, m.role
		   from memberships m join workspaces w on w.id = m.workspace_id
		  where w.slug = $1 and m.user_id = $2`,
		workspaceSlug, userID,
	).Scan(&m.WorkspaceID, &m.UserID, &m.Role)
	return m, err
}

// Returns false having already answered the request.
func require(w http.ResponseWriter, r *http.Request, min Role) (Me, Membership, bool) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return Me{}, Membership{}, false
	}
	m, err := membership(r.Context(), r.PathValue("workspace"), me.UserID)
	if errors.Is(err, sql.ErrNoRows) {
		// 404, not 403: whether a workspace exists is itself private
		fail(w, http.StatusNotFound, "no such workspace")
		return Me{}, Membership{}, false
	}
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read your membership")
		return Me{}, Membership{}, false
	}
	if !m.Role.atLeast(min) {
		fail(w, http.StatusForbidden, "your role in this workspace does not allow that")
		return Me{}, Membership{}, false
	}
	return me, m, true
}

const channelColumns = `c.id, c.workspace_id, c.slug, c.name, c.kind, c.topic, c.archived_at is not null, c.posting`

func scanChannel(row interface{ Scan(...any) error }, c *Channel, more ...any) error {
	return row.Scan(append([]any{&c.ID, &c.WorkspaceID, &c.Slug, &c.Name, &c.Kind, &c.Topic, &c.Archived, &c.Posting}, more...)...)
}

// A channel a member may read: public channels of their workspace, plus the
// private channels and dms they were added to. Guests get nothing they were
// not explicitly added to. The workspace is part of the question: the role
// was read for one workspace and says nothing about a channel in another.
func readableChannel(ctx context.Context, channelID int64, m Membership) (Channel, error) {
	var c Channel
	err := scanChannel(db.DB.QueryRowContext(ctx,
		`select `+channelColumns+`
		   from channels c
		  where c.id = $1 and c.workspace_id = $2
		    and (
		      (c.kind = 'public' and $4 <> 'guest')
		      or exists (select 1 from channel_members cm
		                  where cm.channel_id = c.id and cm.user_id = $3)
		    )`,
		channelID, m.WorkspaceID, m.UserID, string(m.Role),
	), &c)
	return c, err
}

// what every channel route opens with: signed in, in the workspace, and able
// to read the channel the url names. A channel you cannot read answers like
// one that does not exist, or the 403 becomes a directory of private rooms
func channelScope(w http.ResponseWriter, r *http.Request) (Me, Membership, Channel, bool) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return Me{}, Membership{}, Channel{}, false
	}
	id, err := strconv.ParseInt(r.PathValue("channel"), 10, 64)
	if err != nil {
		fail(w, http.StatusBadRequest, "channel id must be a number")
		return Me{}, Membership{}, Channel{}, false
	}
	c, err := readableChannel(r.Context(), id, m)
	if err != nil {
		fail(w, http.StatusNotFound, "no such channel")
		return Me{}, Membership{}, Channel{}, false
	}
	return me, m, c, true
}

// everyone who may read a channel right now: who hears about its activity
func audience(ctx context.Context, c Channel) (map[int64]string, error) {
	rows, err := db.DB.QueryContext(ctx,
		`select u.id, u.username
		   from memberships m join users u on u.id = m.user_id
		  where m.workspace_id = $1
		    and (($2 = 'public' and m.role <> 'guest')
		      or exists (select 1 from channel_members cm
		                  where cm.channel_id = $3 and cm.user_id = m.user_id))`,
		c.WorkspaceID, c.Kind, c.ID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[int64]string{}
	for rows.Next() {
		var id int64
		var username string
		if err := rows.Scan(&id, &username); err != nil {
			return nil, err
		}
		out[id] = username
	}
	return out, rows.Err()
}

// the render service's question, before any page under /w/{slug} renders:
// is this user in that workspace, and as what
//
//borgo:export
func WorkspaceRole(ctx context.Context, userID int64, slug string) (*Membership, error) {
	m, err := membership(ctx, slug, userID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &m, nil
}
