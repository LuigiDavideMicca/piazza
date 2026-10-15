package api

import (
	"context"
	"database/sql"
	"errors"
	"net/http"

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

// Read per request from the database, never from the session: a role that
// rides in a signed cookie outlives the demotion that revoked it, and borgo
// issues no way to revoke a session. The cost is a query per request, which
// is the correct cost.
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

// The guard every protected handler opens with, by hand, because there is no
// middleware to hang it on and borgo.Authed only answers "is anybody there".
// Returns false having already answered the request.
func require(w http.ResponseWriter, r *http.Request, workspaceSlug string, min Role) (Me, Membership, bool) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		borgo.JSON(w, http.StatusUnauthorized, ErrorBody{Error: "sign in to continue"})
		return Me{}, Membership{}, false
	}
	m, err := membership(r.Context(), workspaceSlug, me.UserID)
	if errors.Is(err, sql.ErrNoRows) {
		// 404, not 403: whether a workspace exists is itself private
		borgo.JSON(w, http.StatusNotFound, ErrorBody{Error: "no such workspace"})
		return Me{}, Membership{}, false
	}
	if err != nil {
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not read your membership"})
		return Me{}, Membership{}, false
	}
	if !m.Role.atLeast(min) {
		borgo.JSON(w, http.StatusForbidden, ErrorBody{
			Error: "your role in this workspace does not allow that",
		})
		return Me{}, Membership{}, false
	}
	return me, m, true
}

// A channel a member may read: public channels of their workspace, plus the
// private channels and dms they were added to. Guests get nothing they were
// not explicitly added to, whatever the channel's kind.
func readableChannel(ctx context.Context, channelID, userID int64, role Role) (Channel, error) {
	var c Channel
	err := db.DB.QueryRowContext(ctx,
		`select c.id, c.workspace_id, c.slug, c.name, c.kind, c.archived_at is not null
		   from channels c
		  where c.id = $1
		    and (
		      (c.kind = 'public' and $3 <> 'guest'
		       and exists (select 1 from memberships m
		                    where m.workspace_id = c.workspace_id and m.user_id = $2))
		      or exists (select 1 from channel_members cm
		                  where cm.channel_id = c.id and cm.user_id = $2)
		    )`,
		channelID, userID, string(role),
	).Scan(&c.ID, &c.WorkspaceID, &c.Slug, &c.Name, &c.Kind, &c.Archived)
	return c, err
}

// the render service's question, before any page under /w/{slug} renders:
// is this user in that workspace, and as what. Answered here, where the
// role lives, never from the session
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
