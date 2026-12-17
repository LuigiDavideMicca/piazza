package api

import (
	"context"
	"database/sql"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/lang"
)

// A placeholder is the account an import made for somebody the archive
// named and this server did not know (api/import.go). It is claimed by an
// invite written for it: whoever accepts that invite, with an account of
// their own made for the purpose or one they had, is given everything the
// placeholder held - what it wrote, its reactions, its rooms, its groups, its
// place in the workspace and its role there - and the placeholder goes.
// Writing the invite is the admins' decision, as any invite is: nobody
// claims an account by having had its address.

type ClaimInvite struct {
	// where to send it; the address the archive gave when this is empty
	Email string `json:"email"`
}

//borgo:route POST /api/w/{workspace}/members/{user}/claim
func inviteToClaim(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleAdmin)
	if !ok {
		return
	}
	id, ok := memberID(w, r)
	if !ok {
		return
	}
	in, err := borgo.Bind[ClaimInvite](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	var role Role
	var until *time.Time
	var email, name string
	if err := db.DB.QueryRowContext(r.Context(),
		`select a.role, a.until, u.claim_email, u.display_name from memberships_away a join users u on u.id = a.user_id
		  where a.workspace_id = $1 and a.user_id = $2 and a.why = 'unclaimed' and u.placeholder`, m.WorkspaceID, id).Scan(&role, &until, &email, &name); err != nil {
		fail(w, http.StatusNotFound, "nobody here waits to be claimed under that number")
		return
	}
	// an owner's place, or an admin's, is handed over by an owner
	if role.atLeast(RoleAdmin) && !m.Role.atLeast(RoleOwner) {
		fail(w, http.StatusForbidden, "only an owner can invite somebody to claim an admin's or an owner's place")
		return
	}
	if e := strings.ToLower(strings.TrimSpace(in.Email)); e != "" {
		email = e
	}
	if email != "" && (!emailRe.MatchString(email) || len(email) > 254) {
		failField(w, http.StatusBadRequest, "email", "that does not look like an email address")
		return
	}
	if !throttleUser(w, me.UserID, "invite", 40, time.Hour, "that is a lot of invites for one hour") {
		return
	}
	// an invite is for an admin, a member or a guest: the role itself comes
	// from the placeholder when the invite is accepted
	asked := role
	if asked == RoleOwner {
		asked = RoleAdmin
	}
	if until != nil && !until.After(time.Now()) {
		until = nil
	}
	invite := Invite{Role: asked, ExpiresAt: time.Now().Add(inviteLife), CreatedBy: me.DisplayName, Email: email, MaxUses: 1, Until: until, Rooms: []string{}, UsedBy: []InviteUse{}}
	const broke = "could not write the invite"
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer tx.Rollback()
	if invite.Token, err = inviteSecret(); err == nil {
		invite.ID, err = writeInvite(r.Context(), tx, m.WorkspaceID, me.UserID, invite, []int64{})
	}
	if err == nil {
		_, err = tx.ExecContext(r.Context(), `update invites set claims = $2 where id = $1`, invite.ID, id)
	}
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if email != "" && mailEnabled() {
		if workspace, err := workspaceName(r.Context(), m.WorkspaceID); err == nil {
			l := claimLetterIn(inviteTongue(r.Context(), email, me.UserID), me.DisplayName, workspace, name, invite, link("/invite/"+invite.Token))
			if err := sendMail(r.Context(), tx, "invite:"+tokenHash(invite.Token)[:16], email, l.Subject, l.Body); err != nil {
				borgo.Log(r).Error("claim letter", "err", err)
				fail(w, http.StatusInternalServerError, broke)
				return
			}
			invite.Sent = true
		}
	}
	if err := tx.Commit(); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	wakeWork()
	noted(r, m.WorkspaceID, "invited", "to claim "+nameOf(r.Context(), id))
	audit(r, Event{Kind: "invite.created", Workspace: m.WorkspaceID, Subject: id, Target: "to claim, as " + string(role)})
	borgo.JSON(w, http.StatusCreated, invite)
}

// claimLetterIn is the invite's letter, in the reader's language, with a
// line that says what waits for them
func claimLetterIn(code, by, workspace, name string, i Invite, url string) letter {
	l := inviteLetterIn(code, by, workspace, i, url)
	l.Body = paragraphs(l.Body, lang.T(code, "What {name} wrote in {workspace} before it came to piazza is waiting for you there, under your name.", "name", name, "workspace", workspace))
	return l
}

// acceptClaim is acceptInvite for an invite that hands over a placeholder:
// the invite's row is locked, and this answers.
func acceptClaim(w http.ResponseWriter, r *http.Request, tx *sql.Tx, me Me, ws Workspace, placeholder int64) {
	const broke = "could not accept the invite"
	var role Role
	var until *time.Time
	if err := tx.QueryRowContext(r.Context(),
		`select a.role, a.until from memberships_away a join users u on u.id = a.user_id
		  where a.workspace_id = $1 and a.user_id = $2 and a.why = 'unclaimed' and u.placeholder
		  for update of a`, ws.ID, placeholder).Scan(&role, &until); err != nil {
		fail(w, http.StatusNotFound, "this invite was used, revoked, or has expired")
		return
	}
	var inside, away bool
	if err := tx.QueryRowContext(r.Context(),
		`select exists (select 1 from memberships where workspace_id = $1 and user_id = $2),
		        exists (select 1 from memberships_away where workspace_id = $1 and user_id = $2)`, ws.ID, me.UserID).Scan(&inside, &away); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if away {
		fail(w, http.StatusForbidden, "your place in this workspace is on hold: ask its admins to bring you back")
		return
	}
	if !inside {
		if full, err := workspaceFull(r.Context(), ws.ID); err != nil || full {
			fail(w, http.StatusConflict, "this workspace is full: ask whoever invited you to make room")
			return
		}
		if role != RoleGuest || (until != nil && !until.After(time.Now())) {
			until = nil
		}
		if _, err := tx.ExecContext(r.Context(),
			`insert into memberships (workspace_id, user_id, role, until) values ($1, $2, $3, $4)`, ws.ID, me.UserID, string(role), until); err != nil {
			fail(w, http.StatusInternalServerError, broke)
			return
		}
		if role != RoleGuest {
			if err := land(r.Context(), tx, ws.ID, me.UserID); err != nil {
				fail(w, http.StatusInternalServerError, broke)
				return
			}
		}
	}
	name := nameOf(r.Context(), placeholder)
	if err := mergePlaceholder(r.Context(), tx, placeholder, me.UserID, ws.ID); err != nil {
		borgo.Log(r).Error("claim", "err", err)
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if err := tx.Commit(); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	ws.Role = role
	if inside {
		ws.Role = ""
	}
	workspaceChanged(ws.ID, ws.Slug)
	userChanged(me.UserID, ws.Slug)
	noted(r, ws.ID, "claimed", name)
	audit(r, Event{Kind: "member.claimed", Workspace: ws.ID, Target: name})
	borgo.JSON(w, http.StatusOK, ws)
}

// mergePlaceholder gives an account everything a placeholder held in its
// workspace, and deletes the placeholder.
func mergePlaceholder(ctx context.Context, tx *sql.Tx, from, to, workspaceID int64) error {
	steps := []string{
		`update messages set user_id = $2 where user_id = $1`,
		`update messages set pinned_by = $2 where pinned_by = $1`,
		`update attachments set user_id = $2 where user_id = $1`,
		`insert into reactions (message_id, user_id, emoji, created_at) select message_id, $2, emoji, created_at from reactions where user_id = $1 on conflict do nothing`,
		`insert into channel_members (channel_id, user_id, last_read_at) select channel_id, $2, now() from channel_members where user_id = $1 on conflict do nothing`,
		`insert into user_group_members (group_id, user_id) select group_id, $2 from user_group_members where user_id = $1 on conflict do nothing`,
		`insert into poll_votes (option_id, user_id) select option_id, $2 from poll_votes where user_id = $1 on conflict do nothing`,
		`insert into thread_follows (root_id, user_id, following, read_upto) select root_id, $2, following, read_upto from thread_follows where user_id = $1 on conflict do nothing`,
		`update channels set created_by = $2 where created_by = $1`,
		`update user_groups set created_by = $2 where created_by = $1`,
		`update custom_emoji set created_by = $2 where created_by = $1`,
		// what the identity provider held of the placeholder, brought with
		// an import: its SCIM person, unless the claimer has one here, the
		// role and the rooms the directory gave, the rules it wrote
		`update scim_users s set user_id = $2 where s.user_id = $1
		    and not exists (select 1 from scim_users x where x.workspace_id = s.workspace_id and x.user_id = $2)`,
		`insert into directory_roles (workspace_id, user_id, role) select workspace_id, $2, role from directory_roles where user_id = $1 on conflict do nothing`,
		`insert into directory_rooms (channel_id, user_id) select channel_id, $2 from directory_rooms where user_id = $1 on conflict do nothing`,
		`update directory_rules set created_by = $2 where created_by = $1`,
	}
	for _, q := range steps {
		if _, err := tx.ExecContext(ctx, q, from, to); err != nil {
			return err
		}
	}
	// a conversation is addressed by its people: the ones the placeholder
	// was in are readdressed, where no other conversation of the same
	// people holds the address already
	rows, err := tx.QueryContext(ctx,
		`select c.id, array_to_string(array_agg(cm.user_id order by cm.user_id), ',') from channels c
		   join channel_members cm on cm.channel_id = c.id and cm.user_id <> $1
		  where c.workspace_id = $2 and c.kind = 'dm'
		    and exists (select 1 from channel_members x where x.channel_id = c.id and x.user_id = $1)
		  group by c.id`, from, workspaceID)
	if err != nil {
		return err
	}
	type readdress struct {
		id   int64
		slug string
	}
	var moves []readdress
	for rows.Next() {
		var id int64
		var list string
		if err := rows.Scan(&id, &list); err != nil {
			rows.Close()
			return err
		}
		ids := idsOf(list)
		sort.Slice(ids, func(i, j int) bool { return ids[i] < ids[j] })
		slug := "dm"
		for _, p := range ids {
			slug += "-" + strconv.FormatInt(p, 10)
		}
		moves = append(moves, readdress{id, slug})
	}
	rows.Close()
	if _, err := tx.ExecContext(ctx, `delete from users where id = $1 and placeholder`, from); err != nil {
		return err
	}
	for _, mv := range moves {
		if _, err := tx.ExecContext(ctx,
			`update channels set slug = $2, name = $2 where id = $1
			    and not exists (select 1 from channels o where o.workspace_id = $3 and o.slug = $2)`, mv.id, mv.slug, workspaceID); err != nil {
			return err
		}
	}
	return nil
}
