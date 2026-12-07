package api

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/access"
	"piazza/db"
)

type RoleChange struct {
	Username string `json:"username"`
	Role     Role   `json:"role"`
}

// Every change to who holds a workspace takes this lock first, so the count
// of owners is read after the change it would race with has committed.
func lockRoles(ctx context.Context, tx *sql.Tx, workspaceID int64) error {
	var id int64
	return tx.QueryRowContext(ctx, `select id from workspaces where id = $1 for update`, workspaceID).Scan(&id)
}

// The role the request arrived with was read before the lock: an owner
// demoted in between would act as the owner they no longer are. Asked again
// here, where nothing can change it; gone from the workspace is no role.
func roleUnderLock(ctx context.Context, tx *sql.Tx, workspaceID, userID int64) (Role, error) {
	var role Role
	err := tx.QueryRowContext(ctx,
		`select role from memberships where workspace_id = $1 and user_id = $2`, workspaceID, userID).Scan(&role)
	return role, err
}

func owners(ctx context.Context, tx *sql.Tx, workspaceID int64) (int, error) {
	var n int
	err := tx.QueryRowContext(ctx,
		`select count(*) from memberships where workspace_id = $1 and role = 'owner'`, workspaceID).Scan(&n)
	return n, err
}

//borgo:route POST /api/w/{workspace}/members/role
func changeRole(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleAdmin)
	if !ok {
		return
	}
	in, err := borgo.Bind[RoleChange](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if _, known := roleRank[in.Role]; !known {
		failField(w, http.StatusBadRequest, "role", "unknown role")
		return
	}
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not change the role")
		return
	}
	defer tx.Rollback()
	// no row to lock: the workspace was closed while this was on its way
	if err := lockRoles(r.Context(), tx, m.WorkspaceID); err != nil {
		fail(w, http.StatusNotFound, "no such workspace")
		return
	}
	if m.Role, err = roleUnderLock(r.Context(), tx, m.WorkspaceID, m.UserID); err != nil || !m.Role.atLeast(RoleAdmin) {
		fail(w, http.StatusForbidden, "your role in this workspace does not allow that")
		return
	}
	// an admin may not create an owner, nor touch one: that is the owner's
	// own power, and without this rule an admin promotes themselves
	if in.Role == RoleOwner && !m.Role.atLeast(RoleOwner) {
		fail(w, http.StatusForbidden, "only an owner can hand out ownership")
		return
	}
	// an admin names members and guests. Naming an admin is an owner's call:
	// otherwise an admin makes more of themselves and outvotes the owner
	if in.Role == RoleAdmin && !m.Role.atLeast(RoleOwner) {
		fail(w, http.StatusForbidden, "only an owner can name an admin")
		return
	}
	var target Membership
	err = tx.QueryRowContext(r.Context(),
		`select m.workspace_id, m.user_id, m.role from memberships m
		   join users u on u.id = m.user_id
		  where m.workspace_id = $1 and u.username = $2`,
		m.WorkspaceID, strings.ToLower(strings.TrimSpace(in.Username)),
	).Scan(&target.WorkspaceID, &target.UserID, &target.Role)
	if err != nil {
		fail(w, http.StatusNotFound, "no such member")
		return
	}
	if target.Role == RoleOwner && !m.Role.atLeast(RoleOwner) {
		fail(w, http.StatusForbidden, "only an owner can change an owner")
		return
	}
	// the same line removeMember draws: an admin stepping down is their own
	// business, another admin's role is an owner's
	if target.Role == RoleAdmin && target.UserID != m.UserID && !m.Role.atLeast(RoleOwner) {
		fail(w, http.StatusForbidden, "only an owner can change an admin")
		return
	}
	if target.Role == RoleOwner && in.Role != RoleOwner {
		if n, err := owners(r.Context(), tx, m.WorkspaceID); err != nil || n < 2 {
			fail(w, http.StatusConflict, "a workspace keeps at least one owner")
			return
		}
	}
	_, err = tx.ExecContext(r.Context(),
		`update memberships set role = $1 where workspace_id = $2 and user_id = $3`,
		string(in.Role), m.WorkspaceID, target.UserID)
	if err == nil && in.Role == RoleGuest && target.Role != RoleGuest {
		// for a member, a row in a public channel only remembers what they
		// read; for a guest the same row is the key to the room. Becoming a
		// guest must not turn every room once read into a room let into
		_, err = tx.ExecContext(r.Context(),
			`delete from channel_members cm using channels c
			  where c.id = cm.channel_id and c.workspace_id = $1 and c.kind = 'public' and cm.user_id = $2`,
			m.WorkspaceID, target.UserID)
		if err == nil {
			// and what they walked out of as a member is forgotten: a guest is
			// in the rooms they are let into, and nothing else is asked
			err = forgetLeft(r.Context(), tx, m.WorkspaceID, target.UserID)
		}
	}
	if err == nil && target.Role == RoleGuest && in.Role != RoleGuest {
		// a guest made a member arrives among the members: in the rooms a
		// newcomer starts in, and the ones they were already let into
		err = land(r.Context(), tx, m.WorkspaceID, target.UserID)
	}
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, "could not change the role")
		return
	}
	target.Role = in.Role
	workspaceChanged(m.WorkspaceID, r.PathValue("workspace"))
	userChanged(target.UserID, r.PathValue("workspace"))
	// a guest holds only the rooms they were let into
	recheckSockets(target.UserID)
	noted(r, m.WorkspaceID, "role", nameOf(r.Context(), target.UserID)+" is now "+string(in.Role))
	borgo.JSON(w, http.StatusOK, target)
}

// leaving, or being shown the door
//
//borgo:route DELETE /api/w/{workspace}/members/{user}
func removeMember(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	id, err := strconv.ParseInt(r.PathValue("user"), 10, 64)
	if err != nil {
		fail(w, http.StatusBadRequest, "user id must be a number")
		return
	}
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not remove them")
		return
	}
	defer tx.Rollback()
	// no row to lock: the workspace was closed while this was on its way
	if err := lockRoles(r.Context(), tx, m.WorkspaceID); err != nil {
		fail(w, http.StatusNotFound, "no such workspace")
		return
	}
	if m.Role, err = roleUnderLock(r.Context(), tx, m.WorkspaceID, m.UserID); err != nil {
		fail(w, http.StatusNotFound, "no such workspace")
		return
	}
	var target Membership
	if err := tx.QueryRowContext(r.Context(),
		`select workspace_id, user_id, role from memberships where workspace_id = $1 and user_id = $2`,
		m.WorkspaceID, id).Scan(&target.WorkspaceID, &target.UserID, &target.Role); err != nil {
		fail(w, http.StatusNotFound, "no such member")
		return
	}
	if id != me.UserID {
		// an admin removes members and guests; only an owner removes an admin
		// or another owner
		if !m.Role.atLeast(RoleAdmin) || (target.Role.atLeast(RoleAdmin) && !m.Role.atLeast(RoleOwner)) {
			fail(w, http.StatusForbidden, "your role in this workspace does not allow that")
			return
		}
	}
	if target.Role == RoleOwner {
		if n, err := owners(r.Context(), tx, m.WorkspaceID); err != nil || n < 2 {
			fail(w, http.StatusConflict, "a workspace keeps at least one owner")
			return
		}
	}
	// the rooms go with the membership: a row left behind would let them
	// back into every private channel the day they are invited again
	_, err = tx.ExecContext(r.Context(),
		`delete from channel_members cm using channels c
		  where c.id = cm.channel_id and c.workspace_id = $1 and cm.user_id = $2`, m.WorkspaceID, id)
	if err == nil {
		// invited again, they arrive as a newcomer does, not as they left
		err = forgetLeft(r.Context(), tx, m.WorkspaceID, id)
	}
	if err == nil {
		_, err = tx.ExecContext(r.Context(),
			`delete from memberships where workspace_id = $1 and user_id = $2`, m.WorkspaceID, id)
	}
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, "could not remove them")
		return
	}
	presence.leave(m.WorkspaceID, id)
	workspaceChanged(m.WorkspaceID, r.PathValue("workspace"))
	userChanged(id, r.PathValue("workspace"))
	recheckSockets(id)
	if id == me.UserID {
		noted(r, m.WorkspaceID, "left", "")
	} else {
		noted(r, m.WorkspaceID, "removed", nameOf(r.Context(), id))
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

type Invite struct {
	Token     string    `json:"token"`
	Role      Role      `json:"role"`
	ExpiresAt time.Time `json:"expiresAt"`
	CreatedBy string    `json:"createdBy"`
	// the address it was written to, when it was sent by mail
	Email string `json:"email"`
	// whether a letter went out with it
	Sent bool `json:"sent"`
}

type InviteList struct {
	Invites []Invite `json:"invites"`
}

type NewInvite struct {
	Role  Role   `json:"role"`
	Email string `json:"email"`
}

const inviteLife = 7 * 24 * time.Hour

// An invite carries its writer's standing, and is worth what that is worth
// today: one that makes an admin needs its writer still an owner, any other
// needs them still an admin - or still a member, where the workspace lets
// its members invite, and for as long as it does. Demoted, removed or gone,
// or the setting taken back, they leave no doors open behind them. For
// "invites i".
const inviteAlive = `i.used_at is null and i.expires_at > now()
	and exists (
		select 1 from memberships o
		 where o.workspace_id = i.workspace_id and o.user_id = i.created_by
		   and ` + access.InviteStandsSQL + `)`

// The rooms a newcomer starts in. While the workspace has marked none, that
// is every public room, as it always was, and nothing is written here. Once
// it has marked any, it is those and the commons: the newcomer is written
// out of every other public room, as if they had left it - they read it,
// find it under all rooms, and walk in when they like. A room they already
// hold a row in is one they were let into as a guest, and stays theirs.
// Who is already a member is not touched by what the defaults become.
func land(ctx context.Context, tx *sql.Tx, workspaceID, userID int64) error {
	_, err := tx.ExecContext(ctx,
		`insert into channel_left (channel_id, user_id)
		 select c.id, $2 from channels c
		  where c.workspace_id = $1 and c.kind = 'public' and c.slug <> $3 and not c.is_default
		    and not exists (select 1 from channel_members cm where cm.channel_id = c.id and cm.user_id = $2)
		    and exists (select 1 from channels d
		                 where d.workspace_id = $1 and d.kind = 'public' and d.is_default and d.archived_at is null)
		 on conflict do nothing`, workspaceID, userID, access.Commons)
	return err
}

// forgetLeft takes away what a person walked out of in one workspace
func forgetLeft(ctx context.Context, tx *sql.Tx, workspaceID, userID int64) error {
	_, err := tx.ExecContext(ctx,
		`delete from channel_left gone using channels c
		  where c.id = gone.channel_id and c.workspace_id = $1 and gone.user_id = $2`, workspaceID, userID)
	return err
}

// MAX_MEMBERS, asked where a person is about to be let in
func workspaceFull(ctx context.Context, workspaceID int64) (bool, error) {
	if instance.maxMembers == 0 {
		return false, nil
	}
	var n int
	err := db.DB.QueryRowContext(ctx, `select count(*) from memberships where workspace_id = $1`, workspaceID).Scan(&n)
	return n >= instance.maxMembers, err
}

func fullWords() string {
	return "this workspace has " + strconv.Itoa(instance.maxMembers) + " people, which is as many as one holds on this server"
}

// Who writes invites is the workspace's to say: its admins, as it ships,
// or every member. For whom is not: access.MayInviteAs.
//
//borgo:route POST /api/w/{workspace}/invites
func createInvite(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleMember)
	if !ok {
		return
	}
	if !permit(w, r, m, access.Invite, nil) {
		return
	}
	in, err := borgo.Bind[NewInvite](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if in.Role == "" {
		in.Role = RoleMember
	}
	// ownership is handed over to somebody who is already here, never mailed
	if _, known := roleRank[in.Role]; !known || in.Role == RoleOwner {
		failField(w, http.StatusBadRequest, "role", "an invite is for an admin, a member or a guest")
		return
	}
	if !access.MayInviteAs(string(m.Role), string(in.Role)) {
		fail(w, http.StatusForbidden, "only an owner can invite an admin")
		return
	}
	email := strings.ToLower(strings.TrimSpace(in.Email))
	if email != "" && (!emailRe.MatchString(email) || len(email) > 254) {
		failField(w, http.StatusBadRequest, "email", "that does not look like an email address")
		return
	}
	if !throttleUser(w, me.UserID, "invite", 40, time.Hour, "that is a lot of invites for one hour") {
		return
	}
	if full, err := workspaceFull(r.Context(), m.WorkspaceID); err != nil || full {
		fail(w, http.StatusConflict, fullWords())
		return
	}
	raw := make([]byte, 24)
	if _, err := rand.Read(raw); err != nil {
		fail(w, http.StatusInternalServerError, "could not create the invite")
		return
	}
	invite := Invite{Token: hex.EncodeToString(raw), Role: in.Role, ExpiresAt: time.Now().Add(inviteLife), CreatedBy: me.DisplayName, Email: email}
	// the invite and the letter that carries it are kept together, or neither
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not create the invite")
		return
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(r.Context(),
		`insert into invites (token, workspace_id, role, created_by, expires_at, email) values ($1, $2, $3, $4, $5, nullif($6, ''))`,
		invite.Token, m.WorkspaceID, string(invite.Role), me.UserID, invite.ExpiresAt, email,
	); err != nil {
		fail(w, http.StatusInternalServerError, "could not create the invite")
		return
	}
	if email != "" && mailEnabled() {
		var workspace string
		if err := tx.QueryRowContext(r.Context(), `select name from workspaces where id = $1`, m.WorkspaceID).Scan(&workspace); err == nil {
			err = sendMail(r.Context(), tx, "invite:"+tokenHash(invite.Token)[:16], email, me.DisplayName+" invites you to "+workspace+" on piazza",
				me.DisplayName+" invites you to join "+workspace+", a workspace on piazza, as "+string(in.Role)+".\n\n"+
					"Walk in through this link:\n\n"+link("/invite/"+invite.Token)+"\n\n"+
					"It opens the door once, and for a week. If you do not know "+me.DisplayName+", ignore this letter.")
			if err != nil {
				log.Printf("invite letter: %v", err)
				fail(w, http.StatusInternalServerError, "could not create the invite")
				return
			}
			invite.Sent = true
		}
	}
	if err := tx.Commit(); err != nil {
		fail(w, http.StatusInternalServerError, "could not create the invite")
		return
	}
	wakeWork()
	noted(r, m.WorkspaceID, "invited", strings.TrimSpace("as "+string(in.Role)+" "+email))
	borgo.JSON(w, http.StatusCreated, invite)
}

//borgo:route GET /api/w/{workspace}/invites
func listInvites(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleMember)
	if !ok {
		return
	}
	if !permit(w, r, m, access.Invite, nil) {
		return
	}
	// the link is the invite: an admin who could read an owner's invite for
	// an admin could hand it to anybody, themselves included. And a member
	// who may invite reads the ones they wrote: an admin's are an admin's
	rows, err := db.DB.QueryContext(r.Context(),
		`select i.token, i.role, i.expires_at, coalesce(u.display_name, 'someone who left'), coalesce(i.email, '')
		   from invites i left join users u on u.id = i.created_by
		  where i.workspace_id = $1 and i.claimed_by is null and `+inviteAlive+`
		    and (i.role <> 'admin' or $2 = 'owner')
		    and ($3 or i.created_by = $4)
		  order by i.expires_at desc`, m.WorkspaceID, string(m.Role), m.Role.atLeast(RoleAdmin), me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the invites")
		return
	}
	defer rows.Close()
	out := InviteList{Invites: []Invite{}}
	for rows.Next() {
		var i Invite
		if err := rows.Scan(&i.Token, &i.Role, &i.ExpiresAt, &i.CreatedBy, &i.Email); err != nil {
			fail(w, http.StatusInternalServerError, "could not read the invites")
			return
		}
		out.Invites = append(out.Invites, i)
	}
	borgo.JSON(w, http.StatusOK, out)
}

//borgo:route DELETE /api/w/{workspace}/invites/{token}
func revokeInvite(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleMember)
	if !ok {
		return
	}
	if !permit(w, r, m, access.Invite, nil) {
		return
	}
	// an admin takes back any; a member who may invite, their own
	res, err := db.DB.ExecContext(r.Context(),
		`delete from invites where token = $1 and workspace_id = $2 and used_at is null and ($3 or created_by = $4)`,
		r.PathValue("token"), m.WorkspaceID, m.Role.atLeast(RoleAdmin), me.UserID,
	)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not revoke the invite")
		return
	}
	// nothing was taken back: nothing is written of it
	if n, _ := res.RowsAffected(); n == 0 {
		borgo.JSON(w, http.StatusOK, Done{OK: true})
		return
	}
	noted(r, m.WorkspaceID, "invite-revoked", "")
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// what the holder of a link is told before they have an account: the name
// on the door and the role offered, nothing about who is inside
type InviteInfo struct {
	Workspace string `json:"workspace"`
	Slug      string `json:"slug"`
	Role      Role   `json:"role"`
	InvitedBy string `json:"invitedBy"`
}

//borgo:route GET /api/invites/{token}
func readInvite(w http.ResponseWriter, r *http.Request) {
	// a visitor not signed in is user 0, who has claimed nothing
	me, _ := borgo.GetSession[Me](r)
	var info InviteInfo
	err := db.DB.QueryRowContext(r.Context(),
		`select w.name, w.slug, i.role, coalesce(u.display_name, 'someone')
		   from invites i join workspaces w on w.id = i.workspace_id
		   left join users u on u.id = i.created_by
		  where i.token = $1 and `+inviteAlive+`
		    and (i.claimed_by is null or i.claimed_by = $2)`, r.PathValue("token"), me.UserID,
	).Scan(&info.Workspace, &info.Slug, &info.Role, &info.InvitedBy)
	if err != nil {
		fail(w, http.StatusNotFound, "this invite was used, revoked, or has expired")
		return
	}
	borgo.JSON(w, http.StatusOK, info)
}

//borgo:route POST /api/invites/{token}/accept
func acceptInvite(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	const broke = "could not accept the invite"
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer tx.Rollback()
	var ws Workspace
	// walking in changes who holds the workspace, so it waits its turn with
	// the role changes: the writer's ownership is read after any demotion
	// this would race. For update: two people race one link, and the second
	// finds it used
	err = tx.QueryRowContext(r.Context(),
		`select w.id from invites i join workspaces w on w.id = i.workspace_id where i.token = $1 for update of w`,
		r.PathValue("token")).Scan(&ws.ID)
	if err == nil {
		err = tx.QueryRowContext(r.Context(),
			`select w.id, w.slug, w.name, i.role
			   from invites i join workspaces w on w.id = i.workspace_id
			  where i.token = $1 and `+inviteAlive+`
			    and (i.claimed_by is null or i.claimed_by = $2)
			    for update of i`, r.PathValue("token"), me.UserID,
		).Scan(&ws.ID, &ws.Slug, &ws.Name, &ws.Role)
	}
	if err != nil {
		fail(w, http.StatusNotFound, "this invite was used, revoked, or has expired")
		return
	}
	var inside bool
	if err := tx.QueryRowContext(r.Context(),
		`select exists (select 1 from memberships where workspace_id = $1 and user_id = $2)`, ws.ID, me.UserID).Scan(&inside); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if !inside {
		if full, err := workspaceFull(r.Context(), ws.ID); err != nil || full {
			fail(w, http.StatusConflict, "this workspace is full: ask whoever invited you to make room")
			return
		}
	}
	res, err := tx.ExecContext(r.Context(),
		`insert into memberships (workspace_id, user_id, role) values ($1, $2, $3) on conflict do nothing`,
		ws.ID, me.UserID, string(ws.Role))
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	// already inside: the link is not spent on someone it changes nothing for
	if n, _ := res.RowsAffected(); n == 0 {
		refuse(w, http.StatusConflict, ErrorBody{Error: "you are already in " + ws.Name, Field: ws.Slug})
		return
	}
	// a guest is in no room until somebody lets them into one
	if ws.Role != RoleGuest {
		if err := land(r.Context(), tx, ws.ID, me.UserID); err != nil {
			fail(w, http.StatusInternalServerError, broke)
			return
		}
	}
	if _, err := tx.ExecContext(r.Context(),
		`update invites set used_at = now(), used_by = $2 where token = $1`, r.PathValue("token"), me.UserID,
	); err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	workspaceChanged(ws.ID, ws.Slug)
	noted(r, ws.ID, "joined", "as "+string(ws.Role))
	borgo.JSON(w, http.StatusOK, ws)
}
