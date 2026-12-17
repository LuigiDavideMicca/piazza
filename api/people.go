package api

import (
	"context"
	"database/sql"
	"net/http"
	"strconv"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

// ---------------------------------------------------------------------------
// who is away from a workspace for now
//
// Deactivating somebody moves their row out of memberships into
// memberships_away, and bringing them back moves it home. Every question
// piazza asks about who is inside asks memberships, so the moment the row
// leaves, every route refuses them, every socket of theirs is asked again
// and refused, and no join written before or after this finds them. What
// they wrote and sent stays in its rooms under their name; the rooms they
// were in stay theirs for the day they come back. Not the same as being
// removed, which lets go of all of that, nor as an instance admin's
// suspension, which closes the whole account.

// present is the half of the question memberships cannot answer by itself:
// a guest past their last day still holds the row until the sweep puts it
// away, and holds nothing with it. Asked of a membership read as alias.
func present(alias string) string {
	return "(" + alias + ".until is null or " + alias + ".until > now())"
}

// present, for the joins written as constants, where memberships is "mem"
const presentMem = "(mem.until is null or mem.until > now())"

// putAway moves a membership out of the workspace, as it is
func putAway(ctx context.Context, tx *sql.Tx, workspaceID, userID int64, why string, by int64) error {
	_, err := tx.ExecContext(ctx,
		`with gone as (delete from memberships where workspace_id = $1 and user_id = $2 returning workspace_id, user_id, role, created_at, until)
		 insert into memberships_away (workspace_id, user_id, role, created_at, until, why, away_by)
		 select workspace_id, user_id, role, created_at, until, $3, nullif($4::bigint, 0) from gone
		 on conflict (workspace_id, user_id) do nothing`,
		workspaceID, userID, why, by)
	return err
}

// once the row has moved: everything that held the person in the
// workspace's live parts lets go of them
func wentAway(workspaceID, userID int64, slug string) {
	presence.leave(workspaceID, userID)
	workspaceChanged(workspaceID, slug)
	userChanged(userID, slug)
	recheckSockets(userID)
}

func memberID(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("user"), 10, 64)
	if err != nil {
		fail(w, http.StatusBadRequest, "user id must be a number")
		return 0, false
	}
	return id, true
}

// The lines are removeMember's: an admin deactivates members and guests,
// only an owner an admin or another owner, and the last owner nobody. The
// role is read under the lock role changes take, so an owner demoted while
// this was on its way decides nothing.
//
//borgo:route POST /api/w/{workspace}/members/{user}/deactivate
func deactivateMember(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleAdmin)
	if !ok {
		return
	}
	id, ok := memberID(w, r)
	if !ok {
		return
	}
	if id == me.UserID {
		fail(w, http.StatusConflict, "you do not deactivate yourself: leave the workspace instead")
		return
	}
	const broke = "could not deactivate them"
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer tx.Rollback()
	if err := lockRoles(r.Context(), tx, m.WorkspaceID); err != nil {
		fail(w, http.StatusNotFound, "no such workspace")
		return
	}
	if m.Role, err = roleUnderLock(r.Context(), tx, m.WorkspaceID, m.UserID); err != nil || !m.Role.atLeast(RoleAdmin) {
		fail(w, http.StatusForbidden, "your role in this workspace does not allow that")
		return
	}
	var target Role
	if err := tx.QueryRowContext(r.Context(),
		`select role from memberships where workspace_id = $1 and user_id = $2`, m.WorkspaceID, id).Scan(&target); err != nil {
		fail(w, http.StatusNotFound, "no such member")
		return
	}
	if target.atLeast(RoleAdmin) && !m.Role.atLeast(RoleOwner) {
		fail(w, http.StatusForbidden, "only an owner can deactivate an admin or an owner")
		return
	}
	if target == RoleOwner {
		if n, err := owners(r.Context(), tx, m.WorkspaceID); err != nil || n < 2 {
			fail(w, http.StatusConflict, "a workspace keeps at least one owner")
			return
		}
	}
	if err := putAway(r.Context(), tx, m.WorkspaceID, id, "deactivated", me.UserID); err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	wentAway(m.WorkspaceID, id, r.PathValue("workspace"))
	noted(r, m.WorkspaceID, "deactivated", nameOf(r.Context(), id))
	audit(r, Event{Kind: "member.deactivated", Workspace: m.WorkspaceID, Subject: id})
	dropPersonalTokens(r, m.WorkspaceID, id)
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

type Comeback struct {
	// for a guest: a new last day. Nothing brings a guest whose last day
	// passed back with none, and leaves a day still ahead as it was
	Until *time.Time `json:"until"`
}

// Back as they went: the same role, the same rooms, the day they first
// joined. A place on this server is asked for again, since being away held
// none. Bringing back an admin or an owner is an owner's.
//
//borgo:route POST /api/w/{workspace}/members/{user}/reactivate
func reactivateMember(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleAdmin)
	if !ok {
		return
	}
	id, ok := memberID(w, r)
	if !ok {
		return
	}
	in, err := borgo.Bind[Comeback](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	const broke = "could not bring them back"
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer tx.Rollback()
	if err := lockRoles(r.Context(), tx, m.WorkspaceID); err != nil {
		fail(w, http.StatusNotFound, "no such workspace")
		return
	}
	if m.Role, err = roleUnderLock(r.Context(), tx, m.WorkspaceID, m.UserID); err != nil || !m.Role.atLeast(RoleAdmin) {
		fail(w, http.StatusForbidden, "your role in this workspace does not allow that")
		return
	}
	var role Role
	var until *time.Time
	if err := tx.QueryRowContext(r.Context(),
		`select role, until from memberships_away where workspace_id = $1 and user_id = $2 and why <> 'unclaimed'`, m.WorkspaceID, id).Scan(&role, &until); err != nil {
		fail(w, http.StatusNotFound, "no such member")
		return
	}
	if role.atLeast(RoleAdmin) && !m.Role.atLeast(RoleOwner) {
		fail(w, http.StatusForbidden, "only an owner can bring back an admin or an owner")
		return
	}
	if !checkUntil(w, role, in.Until) {
		return
	}
	switch {
	case in.Until != nil:
		until = in.Until
	case until != nil && !until.After(time.Now()):
		until = nil
	}
	if live().maxMembers > 0 {
		var n int
		if err := tx.QueryRowContext(r.Context(), `select count(*) from memberships where workspace_id = $1`, m.WorkspaceID).Scan(&n); err != nil || n >= live().maxMembers {
			fail(w, http.StatusConflict, fullWords())
			return
		}
	}
	_, err = tx.ExecContext(r.Context(),
		`with back as (delete from memberships_away where workspace_id = $1 and user_id = $2 returning workspace_id, user_id, role, created_at)
		 insert into memberships (workspace_id, user_id, role, created_at, until)
		 select workspace_id, user_id, role, created_at, $3::timestamptz from back`, m.WorkspaceID, id, until)
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	workspaceChanged(m.WorkspaceID, r.PathValue("workspace"))
	userChanged(id, r.PathValue("workspace"))
	noted(r, m.WorkspaceID, "reactivated", nameOf(r.Context(), id))
	audit(r, Event{Kind: "member.reactivated", Workspace: m.WorkspaceID, Subject: id})
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

type GuestUntil struct {
	// the guest's last day; nothing is no end
	Until *time.Time `json:"until"`
}

// A guest's last day, set, moved or taken away by an admin. Past it the
// guest is let in nowhere, and the sweep puts them away.
//
//borgo:route PUT /api/w/{workspace}/members/{user}/until
func setGuestUntil(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleAdmin)
	if !ok {
		return
	}
	id, ok := memberID(w, r)
	if !ok {
		return
	}
	in, err := borgo.Bind[GuestUntil](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	const broke = "could not save that"
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer tx.Rollback()
	if err := lockRoles(r.Context(), tx, m.WorkspaceID); err != nil {
		fail(w, http.StatusNotFound, "no such workspace")
		return
	}
	if m.Role, err = roleUnderLock(r.Context(), tx, m.WorkspaceID, m.UserID); err != nil || !m.Role.atLeast(RoleAdmin) {
		fail(w, http.StatusForbidden, "your role in this workspace does not allow that")
		return
	}
	var role Role
	if err := tx.QueryRowContext(r.Context(),
		`select role from memberships where workspace_id = $1 and user_id = $2 and `+present("memberships"), m.WorkspaceID, id).Scan(&role); err != nil {
		fail(w, http.StatusNotFound, "no such member")
		return
	}
	if role != RoleGuest {
		failField(w, http.StatusConflict, "until", "only a guest has a last day")
		return
	}
	if !checkUntil(w, role, in.Until) {
		return
	}
	if _, err := tx.ExecContext(r.Context(),
		`update memberships set until = $3 where workspace_id = $1 and user_id = $2`, m.WorkspaceID, id, in.Until); err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	workspaceChanged(m.WorkspaceID, r.PathValue("workspace"))
	what := nameOf(r.Context(), id) + ", no last day"
	if in.Until != nil {
		what = nameOf(r.Context(), id) + " until " + in.Until.UTC().Format("2 January 2006")
	}
	noted(r, m.WorkspaceID, "guest-until", what)
	until := "none"
	if in.Until != nil {
		until = in.Until.UTC().Format("2006-01-02")
	}
	audit(r, Event{Kind: "member.until", Workspace: m.WorkspaceID, Subject: id, Target: until})
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

type AwayMember struct {
	ID          int64  `json:"id"`
	Username    string `json:"username"`
	DisplayName string `json:"displayName"`
	Avatar      string `json:"avatar"`
	Role        Role   `json:"role"`
	// "deactivated", "expired": a guest whose last day passed, or
	// "unclaimed": somebody an import named, who has no account here yet
	Why   string     `json:"why"`
	Since time.Time  `json:"since"`
	Until *time.Time `json:"until"`
	// who deactivated them; "" for a guest whose day passed, or an account gone
	By string `json:"by"`
	// for somebody an import named and nobody has claimed yet ("unclaimed"):
	// the address the archive gave them, "" when it gave none
	ClaimEmail string `json:"claimEmail"`
}

type AwayList struct {
	People []AwayMember `json:"people"`
}

// who is away, for the admins who bring them back
//
//borgo:route GET /api/w/{workspace}/members/away
func listAway(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleAdmin)
	if !ok {
		return
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select u.id, u.username, u.display_name, coalesce(u.avatar, ''), a.role, a.why, a.away_since, a.until, coalesce(b.display_name, ''),
		        case when a.why = 'unclaimed' then u.claim_email else '' end
		   from memberships_away a join users u on u.id = a.user_id
		   left join users b on b.id = a.away_by
		  where a.workspace_id = $1
		  order by a.away_since desc`, m.WorkspaceID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read who is away")
		return
	}
	defer rows.Close()
	out := AwayList{People: []AwayMember{}}
	for rows.Next() {
		var p AwayMember
		if err := rows.Scan(&p.ID, &p.Username, &p.DisplayName, &p.Avatar, &p.Role, &p.Why, &p.Since, &p.Until, &p.By, &p.ClaimEmail); err != nil {
			fail(w, http.StatusInternalServerError, "could not read who is away")
			return
		}
		p.Avatar = avatarURL(p.Avatar)
		out.People = append(out.People, p)
	}
	borgo.JSON(w, http.StatusOK, out)
}

// awayFrom is who of a workspace is away: what they wrote carries a mark
func awayFrom(ctx context.Context, workspaceID int64) ([]int64, error) {
	rows, err := db.DB.QueryContext(ctx, `select user_id from memberships_away where workspace_id = $1`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []int64{}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

// The guests whose last day has passed. Every request already finds them
// nowhere; this takes their row out of memberships, which lets go of their
// sockets and their seat in a call, and tells the workspace. On the clock.
func sweepGuests(ctx context.Context) {
	rows, err := db.DB.QueryContext(ctx,
		`with gone as (delete from memberships where until is not null and until <= now()
		                returning workspace_id, user_id, role, created_at, until),
		      kept as (insert into memberships_away (workspace_id, user_id, role, created_at, until, why)
		               select workspace_id, user_id, role, created_at, until, 'expired' from gone
		               on conflict (workspace_id, user_id) do nothing
		               returning workspace_id, user_id)
		 select k.workspace_id, k.user_id, w.slug, u.username
		   from kept k join workspaces w on w.id = k.workspace_id join users u on u.id = k.user_id`)
	if err != nil {
		borgo.LogContext(ctx).Error("sweep guests", "err", err)
		return
	}
	type ended struct {
		workspace, user int64
		slug, username  string
	}
	var all []ended
	for rows.Next() {
		var e ended
		if rows.Scan(&e.workspace, &e.user, &e.slug, &e.username) == nil {
			all = append(all, e)
		}
	}
	rows.Close()
	for _, e := range all {
		wentAway(e.workspace, e.user, e.slug)
		if _, err := db.DB.ExecContext(ctx,
			`insert into workspace_actions (workspace_id, actor_id, actor_name, action, target) values ($1, null, $2, 'guest-ended', '')`,
			e.workspace, "@"+e.username); err != nil {
			borgo.LogContext(ctx).Error("workspace record: a guest's last day was not written", "err", err)
		}
		// nobody did it: the day came. The guest is both who and whom
		auditFrom(ctx, Event{Kind: "member.expired", Workspace: e.workspace, Actor: e.user, ActorName: "@" + e.username, Subject: e.user})
	}
}
