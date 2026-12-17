package api

import (
	"context"
	"database/sql"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/access"
	"piazza/db"
	"piazza/directory"
	"piazza/lang"
)

// ---------------------------------------------------------------------------
// roles of a workspace's own
//
// An owner names a role ("HR", "Support lead") and the capabilities it
// carries, from the fixed list of access.Capabilities, and gives it to
// members and admins by hand or through a rule of the identity provider
// they wrote. What a role may do is decided where everything else is, by
// access.Decide through may: no handler looks at a role to answer.

const (
	maxRoles       = 50
	maxRoleNameLen = 40
)

// CustomRole is a role of the workspace's own, with who holds it.
type CustomRole struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
	// from the list every workspace has (access.Capabilities), in its order
	Capabilities []string `json:"capabilities"`
	// who holds it, among the people the reader sees
	Holders []int64 `json:"holders"`
	// of those, who holds it because a rule of the identity provider gave it
	ByDirectory []int64 `json:"byDirectory"`
}

type RoleList struct {
	Roles []CustomRole `json:"roles"`
	// every capability a role may hold, in the order the page lists them
	Capabilities []string `json:"capabilities"`
}

type RoleForm struct {
	Name         string   `json:"name"`
	Capabilities []string `json:"capabilities"`
}

type MemberRoles struct {
	RoleIDs []int64 `json:"roleIds"`
}

func capabilityNames() []string {
	out := make([]string, 0, len(access.Capabilities))
	for _, p := range access.Capabilities {
		out = append(out, string(p))
	}
	return out
}

// rolesOf is every role of a workspace with its holders, in name order.
func rolesOf(ctx context.Context, q querier, workspaceID int64) ([]CustomRole, error) {
	rows, err := q.QueryContext(ctx,
		`select wr.id, wr.name, array_to_string(wr.capabilities, ','),
		        coalesce((select string_agg(mr.user_id::text, ',' order by mr.user_id) from member_roles mr
		                   join memberships mem on mem.workspace_id = mr.workspace_id and mem.user_id = mr.user_id
		                  where mr.role_id = wr.id and `+presentMem+`), ''),
		        coalesce((select string_agg(mr.user_id::text, ',' order by mr.user_id) from member_roles mr
		                   join memberships mem on mem.workspace_id = mr.workspace_id and mem.user_id = mr.user_id
		                  where mr.role_id = wr.id and mr.source = 'directory' and `+presentMem+`), '')
		   from workspace_roles wr where wr.workspace_id = $1 order by lower(wr.name), wr.id`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []CustomRole{}
	for rows.Next() {
		var r CustomRole
		var caps, holders, ruled string
		if err := rows.Scan(&r.ID, &r.Name, &caps, &holders, &ruled); err != nil {
			return nil, err
		}
		r.Capabilities = orderedCapabilities(strings.Split(caps, ","))
		r.Holders, r.ByDirectory = idsOf(holders), idsOf(ruled)
		if r.Holders == nil {
			r.Holders = []int64{}
		}
		if r.ByDirectory == nil {
			r.ByDirectory = []int64{}
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// orderedCapabilities keeps the known ones, once each, in the list's order
func orderedCapabilities(in []string) []string {
	out := []string{}
	for _, p := range access.Capabilities {
		if slices.Contains(in, string(p)) {
			out = append(out, string(p))
		}
	}
	return out
}

// rolesFor is what the frame of a workspace shows of its roles: each role,
// with whoever of the people this person sees holds it - a guest sees the
// roles of the people they share a room with, and nobody else's - and the
// rooms this person moderates.
func rolesFor(ctx context.Context, m Membership, seen []Person) ([]CustomRole, []int64, error) {
	roles, err := rolesOf(ctx, db.DB, m.WorkspaceID)
	if err != nil {
		return nil, nil, err
	}
	visible := map[int64]bool{}
	for _, p := range seen {
		visible[p.ID] = true
	}
	keep := func(ids []int64) []int64 {
		out := []int64{}
		for _, id := range ids {
			if visible[id] {
				out = append(out, id)
			}
		}
		return out
	}
	for i := range roles {
		roles[i].Holders, roles[i].ByDirectory = keep(roles[i].Holders), keep(roles[i].ByDirectory)
	}
	if m.Role == RoleGuest {
		// of the roles, only those somebody they see holds
		roles = slices.DeleteFunc(roles, func(r CustomRole) bool { return len(r.Holders) == 0 })
	}
	var mine string
	if err := db.DB.QueryRowContext(ctx,
		`select coalesce(string_agg(cm.channel_id::text, ',' order by cm.channel_id), '') from channel_moderators cm
		   join channels c on c.id = cm.channel_id where c.workspace_id = $1 and cm.user_id = $2`, m.WorkspaceID, m.UserID).Scan(&mine); err != nil {
		return nil, nil, err
	}
	moderates := idsOf(mine)
	if moderates == nil {
		moderates = []int64{}
	}
	return roles, moderates, nil
}

// the roles of the workspace, and what a role may hold: read by its members
// and above, decided by an owner
//
//borgo:route GET /api/w/{workspace}/roles
func listRoles(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleMember)
	if !ok {
		return
	}
	roles, err := rolesOf(r.Context(), db.DB, m.WorkspaceID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the roles")
		return
	}
	borgo.JSON(w, http.StatusOK, RoleList{Roles: roles, Capabilities: capabilityNames()})
}

// checkRoleForm reads a role's name and capabilities as typed; false having
// already answered
func checkRoleForm(w http.ResponseWriter, in RoleForm) (string, []string, bool) {
	name := strings.TrimSpace(in.Name)
	if name == "" || utf8.RuneCountInString(name) > maxRoleNameLen || strings.ContainsFunc(name, unicode.IsControl) {
		failField(w, http.StatusBadRequest, "name", lang.Say("a role is named in 1 to {n} characters", "n", maxRoleNameLen))
		return "", nil, false
	}
	for _, c := range in.Capabilities {
		if !access.IsCapability(access.Permission(c)) {
			failField(w, http.StatusBadRequest, "capabilities", "no such capability")
			return "", nil, false
		}
	}
	return name, orderedCapabilities(in.Capabilities), true
}

// ownerUnderLock opens a transaction under the lock of roles, held by an
// owner who is one still. nil having already answered.
func ownerUnderLock(w http.ResponseWriter, r *http.Request, m Membership, broke string) *sql.Tx {
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return nil
	}
	if lockRoles(r.Context(), tx, m.WorkspaceID) != nil {
		tx.Rollback()
		fail(w, http.StatusNotFound, "no such workspace")
		return nil
	}
	if role, err := roleUnderLock(r.Context(), tx, m.WorkspaceID, m.UserID); err != nil || role != RoleOwner {
		tx.Rollback()
		fail(w, http.StatusForbidden, "your role in this workspace does not allow that")
		return nil
	}
	return tx
}

func uniqueRoleName(err error) bool {
	return err != nil && strings.Contains(err.Error(), "workspace_roles_name")
}

// what the security log and the record say a role carries
func roleLine(name string, caps []string) string {
	if len(caps) == 0 {
		return name + ": nothing"
	}
	return name + ": " + strings.Join(caps, ", ")
}

// A role named by an owner: a name, and capabilities from the list every
// workspace has (RoleList.capabilities).
//
//borgo:route POST /api/w/{workspace}/roles
func defineRole(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	in, err := borgo.Bind[RoleForm](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	name, caps, ok := checkRoleForm(w, in)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "roles", 120, time.Hour, "slow down a little") {
		return
	}
	const broke = "could not save the role"
	tx := ownerUnderLock(w, r, m, broke)
	if tx == nil {
		return
	}
	defer tx.Rollback()
	var n int
	if err := tx.QueryRowContext(r.Context(), `select count(*) from workspace_roles where workspace_id = $1`, m.WorkspaceID).Scan(&n); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if n >= maxRoles {
		fail(w, http.StatusConflict, lang.Say("a workspace keeps {n} roles at most", "n", maxRoles))
		return
	}
	var id int64
	err = tx.QueryRowContext(r.Context(),
		`insert into workspace_roles (workspace_id, name, capabilities) values ($1, $2, $3) returning id`, m.WorkspaceID, name, caps).Scan(&id)
	if uniqueRoleName(err) {
		failField(w, http.StatusConflict, "name", "the workspace has a role of that name")
		return
	}
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	workspaceChanged(m.WorkspaceID, r.PathValue("workspace"))
	noted(r, m.WorkspaceID, "role-defined", roleLine(name, caps))
	audit(r, Event{Kind: "role.defined", Workspace: m.WorkspaceID, Target: roleLine(name, caps)})
	borgo.JSON(w, http.StatusCreated, CustomRole{ID: id, Name: name, Capabilities: caps, Holders: []int64{}, ByDirectory: []int64{}})
}

func roleParam(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		fail(w, http.StatusBadRequest, "a role is named by its number")
		return 0, false
	}
	return id, true
}

// holdersOf is who holds a role, for their sockets
func holdersOf(ctx context.Context, q querier, roleID int64) []int64 {
	var ids string
	q.QueryRowContext(ctx, `select coalesce(string_agg(user_id::text, ','), '') from member_roles where role_id = $1`, roleID).Scan(&ids)
	return idsOf(ids)
}

// A role renamed, or given other capabilities, by an owner: whoever holds it
// holds what it says now.
//
//borgo:route PUT /api/w/{workspace}/roles/{id}
func redefineRole(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	id, ok := roleParam(w, r)
	if !ok {
		return
	}
	in, err := borgo.Bind[RoleForm](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	name, caps, ok := checkRoleForm(w, in)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "roles", 120, time.Hour, "slow down a little") {
		return
	}
	const broke = "could not save the role"
	tx := ownerUnderLock(w, r, m, broke)
	if tx == nil {
		return
	}
	defer tx.Rollback()
	var was, wasCaps string
	if err := tx.QueryRowContext(r.Context(),
		`select name, array_to_string(capabilities, ',') from workspace_roles where id = $1 and workspace_id = $2 for update`, id, m.WorkspaceID).Scan(&was, &wasCaps); err != nil {
		fail(w, http.StatusNotFound, "no such role")
		return
	}
	_, err = tx.ExecContext(r.Context(),
		`update workspace_roles set name = $3, capabilities = $4 where id = $1 and workspace_id = $2`, id, m.WorkspaceID, name, caps)
	if uniqueRoleName(err) {
		failField(w, http.StatusConflict, "name", "the workspace has a role of that name")
		return
	}
	holders := holdersOf(r.Context(), tx, id)
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	workspaceChanged(m.WorkspaceID, r.PathValue("workspace"))
	// what they may do changed: what their pages show, and the sockets they hold
	recheckSockets(holders...)
	before := orderedCapabilities(strings.Split(wasCaps, ","))
	if was != name || !slices.Equal(before, caps) {
		line := roleLine(was, before) + " → " + roleLine(name, caps)
		noted(r, m.WorkspaceID, "role-redefined", line)
		audit(r, Event{Kind: "role.redefined", Workspace: m.WorkspaceID, Target: line})
	}
	roles, _ := rolesOf(r.Context(), db.DB, m.WorkspaceID)
	for _, role := range roles {
		if role.ID == id {
			borgo.JSON(w, http.StatusOK, role)
			return
		}
	}
	borgo.JSON(w, http.StatusOK, CustomRole{ID: id, Name: name, Capabilities: caps, Holders: []int64{}, ByDirectory: []int64{}})
}

// A role removed by an owner, from everybody who held it and from every rule
// of the identity provider that gave it.
//
//borgo:route DELETE /api/w/{workspace}/roles/{id}
func removeRole(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	id, ok := roleParam(w, r)
	if !ok {
		return
	}
	const broke = "could not remove the role"
	tx := ownerUnderLock(w, r, m, broke)
	if tx == nil {
		return
	}
	defer tx.Rollback()
	holders := holdersOf(r.Context(), tx, id)
	var name string
	if err := tx.QueryRowContext(r.Context(),
		`delete from workspace_roles where id = $1 and workspace_id = $2 returning name`, id, m.WorkspaceID).Scan(&name); err != nil {
		fail(w, http.StatusNotFound, "no such role")
		return
	}
	// a rule of the identity provider gives it no more
	if _, err := tx.ExecContext(r.Context(),
		`update directory_rules set custom_roles = array_remove(custom_roles, $2) where workspace_id = $1 and $2 = any(custom_roles)`, m.WorkspaceID, id); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	workspaceChanged(m.WorkspaceID, r.PathValue("workspace"))
	recheckSockets(holders...)
	noted(r, m.WorkspaceID, "role-removed", name)
	audit(r, Event{Kind: "role.removed", Workspace: m.WorkspaceID, Target: name})
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// The roles one person holds, all at once: what the list names is given,
// what it leaves out is taken away. By an owner, to a member or an admin -
// a guest holds none - and to an owner, who holds everything already and
// for whom it is only a name.
//
//borgo:route PUT /api/w/{workspace}/members/{user}/roles
func setMemberRoles(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	target, err := strconv.ParseInt(r.PathValue("user"), 10, 64)
	if err != nil {
		fail(w, http.StatusBadRequest, "user id must be a number")
		return
	}
	in, err := borgo.Bind[MemberRoles](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if len(in.RoleIDs) > maxRoles {
		failField(w, http.StatusBadRequest, "roleIds", lang.Say("a workspace keeps {n} roles at most", "n", maxRoles))
		return
	}
	if !throttleUser(w, me.UserID, "roles", 120, time.Hour, "slow down a little") {
		return
	}
	const broke = "could not save the roles"
	tx := ownerUnderLock(w, r, m, broke)
	if tx == nil {
		return
	}
	defer tx.Rollback()
	role, err := roleUnderLock(r.Context(), tx, m.WorkspaceID, target)
	if err != nil {
		fail(w, http.StatusNotFound, "no such member")
		return
	}
	if role == RoleGuest && len(in.RoleIDs) > 0 {
		fail(w, http.StatusConflict, "a guest holds no role of the workspace's own: make them a member first")
		return
	}
	var known int
	if err := tx.QueryRowContext(r.Context(),
		`select count(*) from workspace_roles where workspace_id = $1 and id = any($2)`, m.WorkspaceID, in.RoleIDs).Scan(&known); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	wanted := slices.Compact(slices.Sorted(slices.Values(in.RoleIDs)))
	if known != len(wanted) {
		failField(w, http.StatusBadRequest, "roleIds", "no such role")
		return
	}
	granted, revoked, err := syncRoles(r.Context(), tx, m.WorkspaceID, target, wanted, "hand", true)
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	rolesMoved(r.Context(), m.WorkspaceID, r.PathValue("workspace"), target, granted, revoked, r)
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// syncRoles makes the roles one person holds from source the ones wanted:
// gives what is missing and takes away what is not wanted. A role held from
// the other source is left alone, except by an owner's hand (all), which
// decides every role the person holds. It answers with the names given and
// taken away.
func syncRoles(ctx context.Context, tx *sql.Tx, workspaceID, userID int64, wanted []int64, source string, all bool) ([]string, []string, error) {
	if wanted == nil {
		wanted = []int64{}
	}
	var granted, revoked []string
	rows, err := tx.QueryContext(ctx,
		`with gone as (
		     delete from member_roles mr where mr.workspace_id = $1 and mr.user_id = $2 and not (mr.role_id = any($3))
		        and ($5 or mr.source = $4)
		     returning mr.role_id),
		  given as (
		     insert into member_roles (workspace_id, user_id, role_id, source)
		     select $1, $2, wr.id, $4 from workspace_roles wr where wr.workspace_id = $1 and wr.id = any($3)
		     on conflict (workspace_id, user_id, role_id) do nothing
		     returning role_id)
		 select 'given', wr.name from given join workspace_roles wr on wr.id = given.role_id
		 union all
		 select 'gone', wr.name from gone join workspace_roles wr on wr.id = gone.role_id`,
		workspaceID, userID, wanted, source, all)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var what, name string
		if err := rows.Scan(&what, &name); err != nil {
			return nil, nil, err
		}
		if what == "given" {
			granted = append(granted, name)
		} else {
			revoked = append(revoked, name)
		}
	}
	return granted, revoked, rows.Err()
}

// rolesMoved tells whom it concerns that a person's roles changed: the
// workspace's frames, their sockets, the record and the security log. r is
// nil where nobody's hand did it - a rule of the identity provider.
func rolesMoved(ctx context.Context, workspaceID int64, slug string, userID int64, granted, revoked []string, r *http.Request) {
	if len(granted) == 0 && len(revoked) == 0 {
		return
	}
	workspaceChanged(workspaceID, slug)
	userChanged(userID, slug)
	recheckSockets(userID)
	name := nameOf(ctx, userID)
	for _, role := range granted {
		if r != nil {
			noted(r, workspaceID, "role-granted", role+" to "+name)
			audit(r, Event{Kind: "role.granted", Workspace: workspaceID, Subject: userID, Target: role})
		} else {
			recordFrom(ctx, workspaceID, "directory-role-granted", role+" to "+name)
			auditFrom(ctx, Event{Kind: "role.granted", Workspace: workspaceID, Subject: userID, Target: role, Reason: "in a group of a rule"})
		}
	}
	for _, role := range revoked {
		if r != nil {
			noted(r, workspaceID, "role-revoked", role+" from "+name)
			audit(r, Event{Kind: "role.revoked", Workspace: workspaceID, Subject: userID, Target: role})
		} else {
			recordFrom(ctx, workspaceID, "directory-role-revoked", role+" from "+name)
			auditFrom(ctx, Event{Kind: "role.revoked", Workspace: workspaceID, Subject: userID, Target: role, Reason: "in no group of a rule"})
		}
	}
}

// dropRolesOf takes every role of the workspace's own away from somebody
// who is no longer a member or above, and every room they moderated
func dropRolesOf(ctx context.Context, tx *sql.Tx, workspaceID, userID int64) error {
	if _, err := tx.ExecContext(ctx, `delete from member_roles where workspace_id = $1 and user_id = $2`, workspaceID, userID); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx,
		`delete from channel_moderators cm using channels c where c.id = cm.channel_id and c.workspace_id = $1 and cm.user_id = $2`, workspaceID, userID)
	return err
}

// ---------------------------------------------------------------------------
// what the identity provider gives
//
// A rule may give roles of the workspace's own beside a level. Only a rule
// an owner wrote gives them, and only while its writer is an owner still:
// an admin's hand reaches no capability through the provider (attack round
// A4). Only what a rule gave a rule takes back: a role an owner gave by
// hand stays.

// ruledRoles is the roles the rules of the workspace give somebody in these
// groups
func ruledRoles(ctx context.Context, q querier, workspaceID int64, matched []directory.Rule) ([]int64, error) {
	groups := []string{}
	for _, rule := range matched {
		groups = append(groups, strings.ToLower(strings.TrimSpace(rule.Group)))
	}
	var ids string
	err := q.QueryRowContext(ctx,
		`select coalesce(string_agg(distinct x::text, ','), '') from directory_rules r, unnest(r.custom_roles) x
		  where r.workspace_id = $1 and lower(trim(r.group_name)) = any($2)
		    and exists (select 1 from memberships o where o.workspace_id = r.workspace_id and o.user_id = r.created_by and o.role = 'owner')
		    and exists (select 1 from workspace_roles wr where wr.id = x and wr.workspace_id = r.workspace_id)`,
		workspaceID, groups).Scan(&ids)
	out := idsOf(ids)
	slices.Sort(out)
	return out, err
}

// settleRoles is the part of settle that gives the roles: for somebody
// inside, a member or above, of whom the provider has said which groups
// they are in. A guest holds none.
func settleRoles(ctx context.Context, tx *sql.Tx, workspaceID, userID int64, f directory.Facts, role Role) ([]string, []string, error) {
	if role == "" || !f.Known() {
		return nil, nil, nil
	}
	if role == RoleGuest {
		return syncRoles(ctx, tx, workspaceID, userID, nil, "directory", false)
	}
	wanted, err := ruledRoles(ctx, tx, workspaceID, directory.Matching(f.Rules, f.Groups()))
	if err != nil {
		return nil, nil, err
	}
	return syncRoles(ctx, tx, workspaceID, userID, wanted, "directory", false)
}

// checkRuleRoles reads the roles a rule is to give: the workspace's, by an
// owner. False having already answered.
func checkRuleRoles(w http.ResponseWriter, r *http.Request, m Membership, ids []int64) ([]int64, bool) {
	if len(ids) == 0 {
		return []int64{}, true
	}
	if m.Role != RoleOwner {
		failField(w, http.StatusForbidden, "roles", "only an owner can make a rule that gives roles")
		return nil, false
	}
	wanted := slices.Compact(slices.Sorted(slices.Values(ids)))
	var known int
	if err := db.DB.QueryRowContext(r.Context(),
		`select count(*) from workspace_roles where workspace_id = $1 and id = any($2)`, m.WorkspaceID, wanted).Scan(&known); err != nil {
		fail(w, http.StatusInternalServerError, "could not save the rule")
		return nil, false
	}
	if known != len(wanted) {
		failField(w, http.StatusBadRequest, "roles", "no such role")
		return nil, false
	}
	return wanted, true
}

// ---------------------------------------------------------------------------
// the moderators of a room

func moderatorsOf(ctx context.Context, channelID int64) ([]int64, error) {
	var ids string
	err := db.DB.QueryRowContext(ctx,
		`select coalesce(string_agg(user_id::text, ',' order by user_id), '') from channel_moderators where channel_id = $1`, channelID).Scan(&ids)
	out := idsOf(ids)
	if out == nil {
		out = []int64{}
	}
	return out, err
}

func isModerator(ctx context.Context, channelID, userID int64) (bool, error) {
	var named bool
	err := db.DB.QueryRowContext(ctx,
		`select exists (select 1 from channel_moderators where channel_id = $1 and user_id = $2)`, channelID, userID).Scan(&named)
	return named, err
}

type ModeratorForm struct {
	UserID int64 `json:"userId"`
}

// A moderator is named by an admin or an owner who reads the room, among
// the members and admins who read it too: a private room's moderator is
// one of its people. A moderator names nobody.
//
//borgo:route POST /api/w/{workspace}/channels/{channel}/moderators
func nameModerator(w http.ResponseWriter, r *http.Request) {
	_, m, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if c.Kind == "dm" || !access.MayName(string(m.Role)) {
		fail(w, http.StatusForbidden, "only an admin of the workspace names a room's moderators")
		return
	}
	in, err := borgo.Bind[ModeratorForm](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	const broke = "could not name the moderator"
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer tx.Rollback()
	if lockRoles(r.Context(), tx, m.WorkspaceID) != nil {
		fail(w, http.StatusNotFound, "no such workspace")
		return
	}
	if role, err := roleUnderLock(r.Context(), tx, m.WorkspaceID, m.UserID); err != nil || !access.MayName(string(role)) {
		fail(w, http.StatusForbidden, "only an admin of the workspace names a room's moderators")
		return
	}
	role, err := roleUnderLock(r.Context(), tx, m.WorkspaceID, in.UserID)
	if err != nil {
		failField(w, http.StatusNotFound, "userId", "no such member")
		return
	}
	if !access.MayBeModerator(string(role)) {
		failField(w, http.StatusConflict, "userId", "a guest cannot moderate a room: make them a member first")
		return
	}
	// one of the room's own readers: in a private room, one of its people
	if _, err := readableChannel(r.Context(), c.ID, Membership{WorkspaceID: m.WorkspaceID, UserID: in.UserID, Role: role}); err != nil {
		failField(w, http.StatusConflict, "userId", "a moderator is somebody who reads the room: add them to it first")
		return
	}
	res, err := tx.ExecContext(r.Context(),
		`insert into channel_moderators (channel_id, user_id, named_by) values ($1, $2, $3) on conflict do nothing`, c.ID, in.UserID, m.UserID)
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if n, _ := res.RowsAffected(); n > 0 {
		channelChanged(r.Context(), c, r.PathValue("workspace"))
		userChanged(in.UserID, r.PathValue("workspace"))
		name := nameOf(r.Context(), in.UserID)
		notedIn(r, m.WorkspaceID, "moderator-named", name+" in #"+c.Name, name+" in "+unnamedRoom, c)
		audit(r, Event{Kind: "room.moderator-named", Workspace: m.WorkspaceID, Subject: in.UserID, Target: "#" + c.Name})
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// By an admin or an owner, or by the moderator stepping down.
//
//borgo:route DELETE /api/w/{workspace}/channels/{channel}/moderators/{user}
func removeModerator(w http.ResponseWriter, r *http.Request) {
	me, m, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	target, err := strconv.ParseInt(r.PathValue("user"), 10, 64)
	if err != nil {
		fail(w, http.StatusBadRequest, "user id must be a number")
		return
	}
	if target != me.UserID && !access.MayName(string(m.Role)) {
		fail(w, http.StatusForbidden, "only an admin of the workspace names a room's moderators")
		return
	}
	res, err := db.DB.ExecContext(r.Context(), `delete from channel_moderators where channel_id = $1 and user_id = $2`, c.ID, target)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not remove the moderator")
		return
	}
	if n, _ := res.RowsAffected(); n > 0 {
		channelChanged(r.Context(), c, r.PathValue("workspace"))
		userChanged(target, r.PathValue("workspace"))
		name := nameOf(r.Context(), target)
		notedIn(r, m.WorkspaceID, "moderator-removed", name+" in #"+c.Name, name+" in "+unnamedRoom, c)
		audit(r, Event{Kind: "room.moderator-removed", Workspace: m.WorkspaceID, Subject: target, Target: "#" + c.Name})
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}
