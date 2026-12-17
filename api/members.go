package api

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/access"
	"piazza/db"
	"piazza/lang"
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
	// a last day is a guest's: made a member, they stay for as long as members do
	_, err = tx.ExecContext(r.Context(),
		`update memberships set role = $1, until = case when $1 = 'guest' then until end where workspace_id = $2 and user_id = $3`,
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
		if err == nil {
			// a guest holds no role of the workspace's own and keeps no room
			err = dropRolesOf(r.Context(), tx, m.WorkspaceID, target.UserID)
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
	was := target.Role
	target.Role = in.Role
	workspaceChanged(m.WorkspaceID, r.PathValue("workspace"))
	userChanged(target.UserID, r.PathValue("workspace"))
	// a guest holds only the rooms they were let into
	recheckSockets(target.UserID)
	noted(r, m.WorkspaceID, "role", nameOf(r.Context(), target.UserID)+" is now "+string(in.Role))
	audit(r, Event{Kind: "role.changed", Workspace: m.WorkspaceID, Subject: target.UserID, Target: string(was) + " to " + string(in.Role)})
	// a guest cuts no token, and keeps none cut as a member: made a member
	// again, they cut new ones
	if in.Role == RoleGuest && was != RoleGuest {
		dropPersonalTokens(r, m.WorkspaceID, target.UserID)
	}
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
	// somebody away from the workspace is still somebody it can let go of
	// for good: what they wrote stays, their place and their rooms do not
	var target Membership
	var away bool
	if err := tx.QueryRowContext(r.Context(),
		`select workspace_id, user_id, role, false from memberships where workspace_id = $1 and user_id = $2
		 union all
		 select workspace_id, user_id, role, true from memberships_away where workspace_id = $1 and user_id = $2`,
		m.WorkspaceID, id).Scan(&target.WorkspaceID, &target.UserID, &target.Role, &away); err != nil {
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
	// an owner who is away is no owner the workspace counts on
	if target.Role == RoleOwner && !away {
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
		// and with none of the roles they held
		err = dropRolesOf(r.Context(), tx, m.WorkspaceID, id)
	}
	if err == nil {
		_, err = tx.ExecContext(r.Context(),
			`delete from memberships where workspace_id = $1 and user_id = $2`, m.WorkspaceID, id)
	}
	if err == nil {
		_, err = tx.ExecContext(r.Context(),
			`delete from memberships_away where workspace_id = $1 and user_id = $2`, m.WorkspaceID, id)
	}
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, "could not remove them")
		return
	}
	presence.leave(m.WorkspaceID, id)
	workspaceChanged(m.WorkspaceID, r.PathValue("workspace"))
	userChanged(id, r.PathValue("workspace"))
	recheckSockets(id)
	dropPersonalTokens(r, m.WorkspaceID, id)
	if id == me.UserID {
		noted(r, m.WorkspaceID, "left", "")
	} else {
		noted(r, m.WorkspaceID, "removed", nameOf(r.Context(), id))
		audit(r, Event{Kind: "member.removed", Workspace: m.WorkspaceID, Subject: id})
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

type Invite struct {
	// what the page names it by: the secret is not kept, so it cannot be
	ID int64 `json:"id"`
	// the link's secret. Given once, when the invite is written; read back
	// afterwards only for the invites written before 0.6, which kept it
	Token     string    `json:"token"`
	Role      Role      `json:"role"`
	ExpiresAt time.Time `json:"expiresAt"`
	CreatedBy string    `json:"createdBy"`
	// the address it was written to, when it was sent by mail
	Email string `json:"email"`
	// whether a letter went out with it
	Sent bool `json:"sent"`
	// how many people may walk in through it, and how many have
	MaxUses int `json:"maxUses"`
	Uses    int `json:"uses"`
	// for a guest: their last day in the workspace
	Until *time.Time `json:"until"`
	// the rooms whoever walks in lands in, besides everybody's
	Rooms []string `json:"rooms"`
	// who walked in through a link for many, the latest first
	UsedBy []InviteUse `json:"usedBy"`
}

type InviteUse struct {
	Name string    `json:"name"`
	At   time.Time `json:"at"`
}

type InviteList struct {
	Invites []Invite `json:"invites"`
}

type NewInvite struct {
	Role  Role   `json:"role"`
	Email string `json:"email"`
	// a link for many: how many people may walk in through it, up to
	// maxUses. Nothing, or one, is an invite for one person
	MaxUses int `json:"maxUses"`
	// how many days the link stays open, up to linkDays; nothing is a week
	Days int `json:"days"`
	// for a guest: their last day. Nothing is no end
	Until *time.Time `json:"until"`
	// rooms to land in besides the ones every newcomer starts in
	Rooms []int64 `json:"rooms"`
}

const (
	inviteLife = 7 * 24 * time.Hour
	// a link for many is a door left open: how wide, and for how long, has a
	// ceiling, so that a link passed further than meant lets in a crowd
	// and not the whole internet, and closes by itself within a month
	maxUses  = 500
	linkDays = 30
	// a few rooms to start in; more is a workspace's defaults to set
	maxInviteRooms = 20
	// how far ahead a guest's last day may be set
	guestYears = 5
)

// An invite carries its writer's standing, and is worth what that is worth
// today: one that makes an admin needs its writer still an owner, any other
// needs them still an admin - or still a member, where the workspace lets
// its members invite, and for as long as it does. Demoted, removed or gone,
// or the setting taken back, they leave no doors open behind them. A link
// for many is alive while it has room left; one for a guest, while the
// guest's last day is still ahead. For "invites i".
const inviteAlive = `i.used_at is null and i.revoked_at is null and i.uses < i.max_uses and i.expires_at > now()
	and (i.until is null or i.until > now())
	and exists (
		select 1 from memberships o
		 where o.workspace_id = i.workspace_id and o.user_id = i.created_by
		   and ` + access.InviteStandsSQL + `)`

// The two ways a link is kept: the SHA-256 of its secret, from 0.6 on, or
// the secret itself, before. hashed says which of the two a row holds, so a
// hash read out of a stolen database is no secret here. The first half
// finds the row by its key; the second asks it the right way. For
// "invites i", with the secret as $1 and its hash as $2: inviteKeys.
const inviteIs = `i.token in ($1, $2) and i.token = case when i.hashed then $2 else $1 end`

func inviteKeys(secret string) (string, string) {
	secret = strings.TrimSpace(secret)
	return secret, tokenHash(secret)
}

// a new link's secret: what goes in the link, and in a letter
func inviteSecret() (string, error) {
	raw := make([]byte, 24)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	return hex.EncodeToString(raw), nil
}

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

// The rooms an invite may name, by the hand that wrote it: a public room
// for a member or an admin is one they could walk into by themselves, so
// whoever may invite names it. A private room, or any room for a guest, is
// a door only an admin opens - addChannelMember's rule - and a private one
// only from inside it. Asked when the invite is written, by the writer's
// role then, and again when somebody walks in, by the role they hold now.
// $1 the workspace, $2 the rooms, $3 the writer, $4 the role invited.
const inviteRoomsSQL = `
	select c.id, c.kind, c.name from channels c
	  join memberships o on o.workspace_id = c.workspace_id and o.user_id = $3
	 where c.workspace_id = $1 and c.id = any($2) and c.kind in ('public', 'private') and c.archived_at is null
	   and (o.role in ('admin', 'owner') or (c.kind = 'public' and $4 <> 'guest'))
	   and (c.kind = 'public' or exists (select 1 from channel_members cm where cm.channel_id = c.id and cm.user_id = $3))`

type invitedRoom struct {
	id   int64
	kind string
	name string
}

func inviteRooms(ctx context.Context, db querier, workspaceID int64, rooms []int64, writer int64, role Role) ([]invitedRoom, error) {
	rows, err := db.QueryContext(ctx, inviteRoomsSQL, workspaceID, rooms, writer, string(role))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []invitedRoom
	for rows.Next() {
		var c invitedRoom
		if err := rows.Scan(&c.id, &c.kind, &c.name); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// the rooms an invite names, each once, every one of them a room this hand
// may let somebody into; false having already answered
func checkInviteRooms(w http.ResponseWriter, r *http.Request, m Membership, role Role, asked []int64) ([]int64, bool) {
	seen := map[int64]bool{}
	var rooms []int64
	for _, id := range asked {
		if id > 0 && !seen[id] {
			seen[id] = true
			rooms = append(rooms, id)
		}
	}
	if len(rooms) == 0 {
		return []int64{}, true
	}
	if len(rooms) > maxInviteRooms {
		failField(w, http.StatusBadRequest, "rooms", lang.Say("an invite names {n} rooms at most", "n", maxInviteRooms))
		return nil, false
	}
	found, err := inviteRooms(r.Context(), db.DB, m.WorkspaceID, rooms, m.UserID, role)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the rooms")
		return nil, false
	}
	if len(found) != len(rooms) {
		failField(w, http.StatusForbidden, "rooms", "you can name the public rooms you are in; a private room, or any room for a guest, is an admin's to open")
		return nil, false
	}
	return rooms, true
}

// a guest's last day, as an invite or the people page sets it: ahead, and
// not beyond guestYears. Nothing is no end. False having already answered
func checkUntil(w http.ResponseWriter, role Role, until *time.Time) bool {
	if until == nil {
		return true
	}
	if role != RoleGuest {
		failField(w, http.StatusBadRequest, "until", "only a guest has a last day")
		return false
	}
	if !until.After(time.Now()) || until.After(time.Now().AddDate(guestYears, 0, 0)) {
		failField(w, http.StatusBadRequest, "until", lang.Say("a last day is a date ahead, within {n} years", "n", guestYears))
		return false
	}
	return true
}

// what lands the newcomer in the rooms their invite names: the ones that
// still stand for it, by what its writer may do now. A guest and a private
// room take a key; a member in a public room is let back in where land
// wrote them out
func landInRooms(ctx context.Context, tx *sql.Tx, workspaceID, userID int64, rooms []int64, writer int64, role Role) error {
	if len(rooms) == 0 {
		return nil
	}
	found, err := inviteRooms(ctx, tx, workspaceID, rooms, writer, role)
	if err != nil {
		return err
	}
	for _, c := range found {
		if c.kind == "private" || role == RoleGuest {
			_, err = tx.ExecContext(ctx,
				`insert into channel_members (channel_id, user_id, last_read_at) values ($1, $2, now()) on conflict do nothing`, c.id, userID)
		} else {
			_, err = tx.ExecContext(ctx, `delete from channel_left where channel_id = $1 and user_id = $2`, c.id, userID)
		}
		if err != nil {
			return err
		}
	}
	return nil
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
	room, err := roomFor(ctx, workspaceID)
	return room == 0, err
}

// how many more people the workspace holds on this server; -1 for no limit.
// Whoever is away holds no place: bringing them back asks for one
func roomFor(ctx context.Context, workspaceID int64) (int, error) {
	if live().maxMembers == 0 {
		return -1, nil
	}
	var n int
	err := db.DB.QueryRowContext(ctx, `select count(*) from memberships where workspace_id = $1`, workspaceID).Scan(&n)
	return max(live().maxMembers-n, 0), err
}

func fullWords() string {
	return lang.Say("this workspace has {n} people, which is as many as one holds on this server", "n", live().maxMembers)
}

// Who writes invites is the workspace's to say: its admins, as it ships,
// or every member. For whom is not: access.MayInviteAs. An invite for one
// person, or a link for many, up to maxUses, open up to linkDays.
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
	if !inviteRole(w, m, &in.Role) {
		return
	}
	email := strings.ToLower(strings.TrimSpace(in.Email))
	if email != "" && (!emailRe.MatchString(email) || len(email) > 254) {
		failField(w, http.StatusBadRequest, "email", "that does not look like an email address")
		return
	}
	if in.MaxUses == 0 {
		in.MaxUses = 1
	}
	if in.MaxUses < 1 || in.MaxUses > maxUses {
		failField(w, http.StatusBadRequest, "maxUses", lang.Say("a link lets in between 1 and {n} people", "n", maxUses))
		return
	}
	if in.MaxUses > 1 && email != "" {
		failField(w, http.StatusBadRequest, "email", "a link for many is passed on, not sent to one address")
		return
	}
	life := inviteLife
	if in.Days != 0 {
		if in.Days < 1 || in.Days > linkDays {
			failField(w, http.StatusBadRequest, "days", lang.Say("a link stays open between 1 and {n} days", "n", linkDays))
			return
		}
		life = time.Duration(in.Days) * 24 * time.Hour
	}
	if !checkUntil(w, in.Role, in.Until) {
		return
	}
	rooms, ok := checkInviteRooms(w, r, m, in.Role, in.Rooms)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "invite", 40, time.Hour, "that is a lot of invites for one hour") {
		return
	}
	// a door for many is opened less often than a door for one
	if in.MaxUses > 1 && !throttleUser(w, me.UserID, "invite-link", 10, time.Hour, "that is a lot of links for one hour") {
		return
	}
	if full, err := workspaceFull(r.Context(), m.WorkspaceID); err != nil || full {
		fail(w, http.StatusConflict, fullWords())
		return
	}
	invite := Invite{Role: in.Role, ExpiresAt: time.Now().Add(life), CreatedBy: me.DisplayName, Email: email, MaxUses: in.MaxUses, Until: in.Until, Rooms: []string{}, UsedBy: []InviteUse{}}
	// the invite and the letter that carries it are kept together, or neither
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not create the invite")
		return
	}
	defer tx.Rollback()
	if invite.Token, err = inviteSecret(); err == nil {
		invite.ID, err = writeInvite(r.Context(), tx, m.WorkspaceID, me.UserID, invite, rooms)
	}
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not create the invite")
		return
	}
	if email != "" && mailEnabled() {
		if workspace, err := workspaceName(r.Context(), m.WorkspaceID); err == nil {
			l := inviteLetterIn(inviteTongue(r.Context(), email, me.UserID), me.DisplayName, workspace, invite, link("/invite/"+invite.Token))
			if err := sendMail(r.Context(), tx, "invite:"+tokenHash(invite.Token)[:16], email, l.Subject, l.Body); err != nil {
				borgo.Log(r).Error("invite letter", "err", err)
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
	what := "as " + string(in.Role)
	if in.MaxUses > 1 {
		what = "a link for " + strconv.Itoa(in.MaxUses) + " " + what
	}
	noted(r, m.WorkspaceID, "invited", strings.TrimSpace(what+" "+email))
	// the address is not the log's to keep: who was invited is in the record
	audit(r, Event{Kind: "invite.created", Workspace: m.WorkspaceID, Target: what})
	borgo.JSON(w, http.StatusCreated, invite)
}

// the role an invite is for: a member when none is said, never an owner -
// ownership is handed over to somebody who is already here, never mailed -
// and never above the hand that writes it. False having already answered
func inviteRole(w http.ResponseWriter, m Membership, role *Role) bool {
	if *role == "" {
		*role = RoleMember
	}
	if _, known := roleRank[*role]; !known || *role == RoleOwner {
		failField(w, http.StatusBadRequest, "role", "an invite is for an admin, a member or a guest")
		return false
	}
	if !access.MayInviteAs(string(m.Role), string(*role)) {
		fail(w, http.StatusForbidden, "only an owner can invite an admin")
		return false
	}
	return true
}

// the row of a new invite: the hash of its secret, never the secret
func writeInvite(ctx context.Context, x querier, workspaceID, writer int64, i Invite, rooms []int64) (int64, error) {
	var id int64
	err := x.QueryRowContext(ctx,
		`insert into invites (token, hashed, workspace_id, role, created_by, expires_at, email, max_uses, until, rooms)
		 values ($1, true, $2, $3, $4, $5, nullif($6, ''), $7, $8, $9) returning id`,
		tokenHash(i.Token), workspaceID, string(i.Role), writer, i.ExpiresAt, i.Email, i.MaxUses, i.Until, rooms,
	).Scan(&id)
	return id, err
}

func workspaceName(ctx context.Context, workspaceID int64) (string, error) {
	var name string
	err := db.DB.QueryRowContext(ctx, `select name from workspaces where id = $1`, workspaceID).Scan(&name)
	return name, err
}

// the language an invite is written in: the invited address's own, when it
// has an account here already, else the language of whoever invites
func inviteTongue(ctx context.Context, email string, by int64) string {
	var code string
	if err := db.DB.QueryRowContext(ctx,
		`select coalesce((select `+tongueOf("u")+` from users u where u.email = $1), (select `+tongueOf("u")+` from users u where u.id = $2), 'en')`,
		email, by).Scan(&code); err != nil {
		return "en"
	}
	return code
}

type NewInvites struct {
	// the addresses, up to maxBulk, each sent an invite of its own
	Emails []string   `json:"emails"`
	Role   Role       `json:"role"`
	Until  *time.Time `json:"until"`
	Rooms  []int64    `json:"rooms"`
}

type InvitesWritten struct {
	// one per address. Where no letter went out, its link is here, and only
	// here: it is not kept
	Invites []Invite `json:"invites"`
}

const maxBulk = 100

// Many people at once: an invite of its own for each address, for one
// person and a week, as one written by hand. Sent by mail where this server
// sends mail; otherwise the links come back, once. All of them, or none:
// one address that is not one refuses the lot, and says which.
//
//borgo:route POST /api/w/{workspace}/invites/bulk
func createInvites(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleMember)
	if !ok {
		return
	}
	if !permit(w, r, m, access.Invite, nil) {
		return
	}
	in, err := borgo.Bind[NewInvites](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if !inviteRole(w, m, &in.Role) {
		return
	}
	seen := map[string]bool{}
	var emails, bad []string
	for _, raw := range in.Emails {
		for _, e := range strings.FieldsFunc(raw, func(c rune) bool { return c == ',' || c == ';' || c == ' ' || c == '\n' || c == '\r' || c == '\t' }) {
			e = strings.ToLower(strings.TrimSpace(e))
			if e == "" || seen[e] {
				continue
			}
			seen[e] = true
			if !emailRe.MatchString(e) || len(e) > 254 {
				bad = append(bad, e)
				continue
			}
			emails = append(emails, e)
		}
	}
	if len(bad) > 0 {
		failField(w, http.StatusBadRequest, "emails", lang.Say("these do not look like email addresses: {addresses}", "addresses", cutTo(strings.Join(bad, ", "), 200)))
		return
	}
	if len(emails) == 0 {
		failField(w, http.StatusBadRequest, "emails", "write at least one address")
		return
	}
	if len(emails) > maxBulk {
		failField(w, http.StatusBadRequest, "emails", lang.Say("up to {n} addresses at once", "n", maxBulk))
		return
	}
	if !checkUntil(w, in.Role, in.Until) {
		return
	}
	rooms, ok := checkInviteRooms(w, r, m, in.Role, in.Rooms)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "invite-bulk", 5, time.Hour, "that is a lot of invites for one hour") {
		return
	}
	// a hundred invites into a workspace with room for ten is ninety
	// people turned away at the door: said now, to whoever writes them
	room, err := roomFor(r.Context(), m.WorkspaceID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not create the invites")
		return
	}
	if room == 0 {
		fail(w, http.StatusConflict, fullWords())
		return
	}
	if room > 0 && len(emails) > room {
		failField(w, http.StatusConflict, "emails", lang.Say("this workspace has room for {n} more people on this server", "n", room))
		return
	}
	const broke = "could not create the invites"
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer tx.Rollback()
	expires := time.Now().Add(inviteLife)
	out := InvitesWritten{Invites: make([]Invite, 0, len(emails))}
	for _, email := range emails {
		i := Invite{Role: in.Role, ExpiresAt: expires, CreatedBy: me.DisplayName, Email: email, MaxUses: 1, Until: in.Until, Rooms: []string{}, UsedBy: []InviteUse{}}
		if i.Token, err = inviteSecret(); err == nil {
			i.ID, err = writeInvite(r.Context(), tx, m.WorkspaceID, me.UserID, i, rooms)
		}
		if err != nil {
			fail(w, http.StatusInternalServerError, broke)
			return
		}
		out.Invites = append(out.Invites, i)
	}
	// the letters are queued in the same transaction: a hundred invites and
	// their hundred letters, or none. The queue sends them a few at a time
	if mailEnabled() {
		if workspace, err := workspaceName(r.Context(), m.WorkspaceID); err == nil {
			for k := range out.Invites {
				i := out.Invites[k]
				l := inviteLetterIn(inviteTongue(r.Context(), i.Email, me.UserID), me.DisplayName, workspace, i, link("/invite/"+i.Token))
				if err := sendMail(r.Context(), tx, "invite:"+tokenHash(i.Token)[:16], i.Email, l.Subject, l.Body); err != nil {
					borgo.Log(r).Error("invite letter", "err", err)
					fail(w, http.StatusInternalServerError, broke)
					return
				}
				out.Invites[k].Sent = true
				// sent: the link is the letter's, and no copy of it travels back
				out.Invites[k].Token = ""
			}
		}
	}
	if err := tx.Commit(); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	wakeWork()
	noted(r, m.WorkspaceID, "invited", strconv.Itoa(len(emails))+" people as "+string(in.Role))
	audit(r, Event{Kind: "invite.bulk", Workspace: m.WorkspaceID, Target: strconv.Itoa(len(emails)) + " people as " + string(in.Role)})
	borgo.JSON(w, http.StatusCreated, out)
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
	// who may invite reads the ones they wrote: an admin's are an admin's.
	// The secret comes back only for an invite written before 0.6, which
	// kept it; since then the database holds its hash and nothing else
	rows, err := db.DB.QueryContext(r.Context(),
		`select i.id, case when i.hashed then '' else i.token end, i.role, i.expires_at, coalesce(u.display_name, 'someone who left'), coalesce(i.email, ''),
		        i.max_uses, i.uses, i.until,
		        coalesce((select string_agg(c.name, chr(10) order by c.name) from channels c where c.id = any(i.rooms) and c.workspace_id = i.workspace_id), '')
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
	at := map[int64]int{}
	var many []int64
	for rows.Next() {
		i := Invite{UsedBy: []InviteUse{}, Rooms: []string{}}
		var rooms string
		if err := rows.Scan(&i.ID, &i.Token, &i.Role, &i.ExpiresAt, &i.CreatedBy, &i.Email, &i.MaxUses, &i.Uses, &i.Until, &rooms); err != nil {
			fail(w, http.StatusInternalServerError, "could not read the invites")
			return
		}
		if rooms != "" {
			i.Rooms = strings.Split(rooms, "\n")
		}
		if i.MaxUses > 1 {
			at[i.ID] = len(out.Invites)
			many = append(many, i.ID)
		}
		out.Invites = append(out.Invites, i)
	}
	rows.Close()
	if len(many) > 0 {
		used, err := db.DB.QueryContext(r.Context(),
			`select iu.invite_id, u.display_name, iu.used_at from invite_uses iu join users u on u.id = iu.user_id
			  where iu.invite_id = any($1) order by iu.used_at desc`, many)
		if err != nil {
			fail(w, http.StatusInternalServerError, "could not read the invites")
			return
		}
		defer used.Close()
		for used.Next() {
			var id int64
			var u InviteUse
			if err := used.Scan(&id, &u.Name, &u.At); err != nil {
				fail(w, http.StatusInternalServerError, "could not read the invites")
				return
			}
			i := &out.Invites[at[id]]
			i.UsedBy = append(i.UsedBy, u)
		}
	}
	borgo.JSON(w, http.StatusOK, out)
}

// Taken back by its secret, as every invite was before it had a number. An
// admin takes back any; a member who may invite, their own. A link for many
// keeps its row, and the record of who walked in through it.
//
//borgo:route DELETE /api/w/{workspace}/invites/{token}
func revokeInvite(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleMember)
	if !ok {
		return
	}
	if !permit(w, r, m, access.Invite, nil) {
		return
	}
	secret, hash := inviteKeys(r.PathValue("token"))
	res, err := db.DB.ExecContext(r.Context(),
		`update invites i set revoked_at = now()
		  where `+inviteIs+` and i.workspace_id = $3 and i.used_at is null and i.revoked_at is null and ($4 or i.created_by = $5)`,
		secret, hash, m.WorkspaceID, m.Role.atLeast(RoleAdmin), me.UserID,
	)
	revoked(w, r, m, res, err)
}

// taken back by its number, as the people page knows it
//
//borgo:route POST /api/w/{workspace}/invites/{id}/revoke
func revokeInviteByID(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleMember)
	if !ok {
		return
	}
	if !permit(w, r, m, access.Invite, nil) {
		return
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		fail(w, http.StatusBadRequest, "invite id must be a number")
		return
	}
	// the same line listInvites draws: an owner's invite for an admin is
	// not an admin's to see, nor to take back
	res, err := db.DB.ExecContext(r.Context(),
		`update invites set revoked_at = now()
		  where id = $1 and workspace_id = $2 and used_at is null and revoked_at is null
		    and ($3 or created_by = $4) and (role <> 'admin' or $5 = 'owner')`,
		id, m.WorkspaceID, m.Role.atLeast(RoleAdmin), me.UserID, string(m.Role),
	)
	revoked(w, r, m, res, err)
}

func revoked(w http.ResponseWriter, r *http.Request, m Membership, res sql.Result, err error) {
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
	audit(r, Event{Kind: "invite.revoked", Workspace: m.WorkspaceID})
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// what the holder of a link is told before they have an account: the name
// on the door and the role offered, nothing about who is inside
type InviteInfo struct {
	Workspace string `json:"workspace"`
	Slug      string `json:"slug"`
	Role      Role   `json:"role"`
	InvitedBy string `json:"invitedBy"`
	// for a guest: their last day
	Until *time.Time `json:"until"`
}

//borgo:route GET /api/invites/{token}
func readInvite(w http.ResponseWriter, r *http.Request) {
	// a visitor not signed in is user 0, who has claimed nothing
	me, _ := borgo.GetSession[Me](r)
	secret, hash := inviteKeys(r.PathValue("token"))
	var info InviteInfo
	err := db.DB.QueryRowContext(r.Context(),
		`select w.name, w.slug, i.role, coalesce(u.display_name, 'someone'), i.until
		   from invites i join workspaces w on w.id = i.workspace_id
		   left join users u on u.id = i.created_by
		  where `+inviteIs+` and `+inviteAlive+`
		    and (i.claimed_by is null or i.claimed_by = $3)`, secret, hash, me.UserID,
	).Scan(&info.Workspace, &info.Slug, &info.Role, &info.InvitedBy, &info.Until)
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
	secret, hash := inviteKeys(r.PathValue("token"))
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer tx.Rollback()
	var ws Workspace
	var inviteID, writer, claims int64
	var until *time.Time
	var rooms string
	// walking in changes who holds the workspace, so it waits its turn with
	// the role changes: the writer's ownership is read after any demotion
	// this would race. For update: two people race one link, and the second
	// finds it used - or, on a link for many, finds one use fewer left
	err = tx.QueryRowContext(r.Context(),
		`select w.id from invites i join workspaces w on w.id = i.workspace_id where `+inviteIs+` for update of w`,
		secret, hash).Scan(&ws.ID)
	if err == nil {
		err = tx.QueryRowContext(r.Context(),
			`select w.id, w.slug, w.name, i.role, i.id, i.created_by, i.until, array_to_string(i.rooms, ','), coalesce(i.claims, 0)
			   from invites i join workspaces w on w.id = i.workspace_id
			  where `+inviteIs+` and `+inviteAlive+`
			    and (i.claimed_by is null or i.claimed_by = $3)
			    for update of i`, secret, hash, me.UserID,
		).Scan(&ws.ID, &ws.Slug, &ws.Name, &ws.Role, &inviteID, &writer, &until, &rooms, &claims)
	}
	if err != nil {
		fail(w, http.StatusNotFound, "this invite was used, revoked, or has expired")
		return
	}
	// an invite to claim what an import kept for somebody: api/claim.go
	if claims != 0 {
		acceptClaim(w, r, tx, me, ws, claims)
		return
	}
	var inside, away bool
	if err := tx.QueryRowContext(r.Context(),
		`select exists (select 1 from memberships where workspace_id = $1 and user_id = $2),
		        exists (select 1 from memberships_away where workspace_id = $1 and user_id = $2)`, ws.ID, me.UserID).Scan(&inside, &away); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	// whoever was deactivated is brought back by the workspace's admins, not
	// by any link that happens to be open, and a guest's last day is not
	// put off by an invite for a longer one
	if away {
		fail(w, http.StatusForbidden, "your place in this workspace is on hold: ask its admins to bring you back")
		return
	}
	if !inside {
		if full, err := workspaceFull(r.Context(), ws.ID); err != nil || full {
			fail(w, http.StatusConflict, "this workspace is full: ask whoever invited you to make room")
			return
		}
	}
	if ws.Role != RoleGuest {
		until = nil
	}
	res, err := tx.ExecContext(r.Context(),
		`insert into memberships (workspace_id, user_id, role, until) values ($1, $2, $3, $4) on conflict do nothing`,
		ws.ID, me.UserID, string(ws.Role), until)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	// already inside: the link is not spent on someone it changes nothing for
	if n, _ := res.RowsAffected(); n == 0 {
		refuse(w, http.StatusConflict, ErrorBody{Error: lang.Say("you are already in {workspace}", "workspace", ws.Name), Field: ws.Slug})
		return
	}
	// a guest is in no room until somebody lets them into one - or the
	// invite does
	if ws.Role != RoleGuest {
		err = land(r.Context(), tx, ws.ID, me.UserID)
	}
	if err == nil {
		err = landInRooms(r.Context(), tx, ws.ID, me.UserID, idsOf(rooms), writer, ws.Role)
	}
	if err == nil {
		_, err = tx.ExecContext(r.Context(),
			`update invites set uses = uses + 1, used_by = $2, used_at = case when uses + 1 >= max_uses then now() end where id = $1`,
			inviteID, me.UserID)
	}
	if err == nil {
		_, err = tx.ExecContext(r.Context(),
			`insert into invite_uses (invite_id, user_id) values ($1, $2)
			 on conflict (invite_id, user_id) do update set used_at = now()`, inviteID, me.UserID)
	}
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	workspaceChanged(ws.ID, ws.Slug)
	noted(r, ws.ID, "joined", "as "+string(ws.Role))
	borgo.JSON(w, http.StatusOK, ws)
}

// the rooms an invite keeps, as array_to_string wrote them
func idsOf(list string) []int64 {
	var out []int64
	for _, part := range strings.Split(list, ",") {
		if id, err := strconv.ParseInt(part, 10, 64); err == nil {
			out = append(out, id)
		}
	}
	return out
}
