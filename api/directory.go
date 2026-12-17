package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/directory"
	"piazza/env"
	"piazza/lang"
	"piazza/policy"
)

// ---------------------------------------------------------------------------
// The identity provider decides who is in.
//
// A workspace's admins write rules: the people of a group the provider
// names are let in with a role, and into rooms. The provider says which
// groups somebody is in two ways: in its token at each sign-in, the claim
// OIDC_GROUPS_CLAIM names, and over SCIM (api/scim.go), where it also says
// who is in the workspace at all. An owner may say the provider decides who
// is in: then somebody it knows and no rule lets in is put away, the way an
// admin deactivates a member - their rooms and what they wrote kept for the
// day they come back, every socket of theirs asked again, their tokens of
// their own withdrawn. What each word means is piazza/directory's to say;
// this reads the facts, applies the word and tells whom it concerns.
//
// OIDC_RECHECK is the other half: how long the provider's word that an
// account may come in holds. Past it the account is signed out everywhere
// until the provider vouches for it again - and a provider that no longer
// knows them never will.

type directoryConfig struct {
	// the claim the groups are read from, "" for none
	groupsClaim string
	// how long a sign-in through the provider vouches for an account, 0 for
	// as long as its sessions last
	recheck time.Duration
	// a workspace's owner may connect the provider over SCIM
	scim bool
}

var directoryConf = func() directoryConfig {
	e := env.Must()
	c := directoryConfig{groupsClaim: deref(e.OIDC_GROUPS_CLAIM)}
	var err error
	if c.recheck, err = policy.ParseLength("OIDC_RECHECK", e.OIDC_RECHECK, true); err != nil {
		log.Fatalf("piazza: %v", err)
	}
	if c.recheck > 0 && c.recheck < time.Hour {
		log.Fatalf("piazza: OIDC_RECHECK: at least 1h, or off: a sign-in every few minutes is a door nobody can use, got %q", e.OIDC_RECHECK)
	}
	switch strings.ToLower(strings.TrimSpace(e.SCIM)) {
	case "on":
		c.scim = true
	case "off":
	default:
		log.Fatalf("piazza: SCIM: expected on or off, got %q", e.SCIM)
	}
	return c
}()

func init() {
	// read after the provider was: package variables are set before any init
	if sso == nil && directoryConf.groupsClaim != "" {
		log.Fatalf("piazza: OIDC_GROUPS_CLAIM is set and no OIDC provider is: OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET")
	}
	if !anyProvider() && directoryConf.recheck > 0 {
		log.Fatalf("piazza: OIDC_RECHECK is set and no identity provider is: OIDC, SAML (SAML_IDP_METADATA_URL or _FILE) or LDAP (LDAP_URL)")
	}
}

// the most rules a workspace keeps
const maxRules = 100

// the most groups read from one token, and the longest a group's name may be
const (
	maxClaimedGroups = 1000
	maxGroupName     = 256
)

// groupsOf reads the groups a token says somebody is in, from the claim
// named - "groups", or a path into an object, "realm_access.roles". false
// when the token says nothing of groups: no claim, a null one, or Entra's
// note that there were too many to send (_claim_names), which piazza does
// not follow.
func groupsOf(raw map[string]json.RawMessage, claim string) ([]string, bool) {
	if claim == "" {
		return nil, false
	}
	parts := strings.Split(claim, ".")
	cur, ok := raw[parts[0]]
	for _, p := range parts[1:] {
		if !ok {
			break
		}
		var obj map[string]json.RawMessage
		if json.Unmarshal(cur, &obj) != nil {
			return nil, false
		}
		cur, ok = obj[p]
	}
	if !ok || strings.TrimSpace(string(cur)) == "null" {
		return nil, false
	}
	var list []string
	if json.Unmarshal(cur, &list) != nil {
		var one string
		if json.Unmarshal(cur, &one) != nil {
			return nil, false
		}
		list = []string{one}
	}
	out := []string{}
	for _, g := range list {
		g = strings.TrimSpace(g)
		if g == "" || len(g) > maxGroupName || strings.ContainsFunc(g, unicode.IsControl) {
			continue
		}
		if len(out) == maxClaimedGroups {
			break
		}
		out = append(out, g)
	}
	return out, true
}

// ---------------------------------------------------------------------------
// at a sign-in through the provider

// directoryAtSignIn notes that the provider vouched for somebody now, and
// the groups it said they are in, and applies the workspaces' rules to
// them. What it changes is the workspaces' business: the sign-in goes on
// whatever it found.
func directoryAtSignIn(ctx context.Context, userID int64, p providerPerson) {
	groups, known := p.Groups, p.GroupsKnown
	if groups == nil {
		groups = []string{}
	}
	if p.Issuer == directoryIssuer() && directoryConf.groupsClaim != "" && !known {
		borgo.LogContext(ctx).Warn(fmt.Sprintf("directory: a token of the provider had no %q claim: the groups it said before are kept", directoryConf.groupsClaim))
	}
	if _, err := db.DB.ExecContext(ctx,
		`update user_identities set vouched_at = now(), groups = case when $4 then $3::text[] else groups end
		  where issuer = $1 and subject = $2`, p.Issuer, p.Subject, groups, known); err != nil {
		borgo.LogContext(ctx).Error("directory", "err", err)
		return
	}
	settlePerson(ctx, userID)
}

// settlePerson applies the rules of every workspace that has any, or that
// the provider decides for, or that holds the person over SCIM
func settlePerson(ctx context.Context, userID int64) {
	rows, err := db.DB.QueryContext(ctx,
		`select w.id from workspaces w
		  where w.directory_decides
		     or exists (select 1 from directory_rules r where r.workspace_id = w.id)
		     or exists (select 1 from scim_users s where s.workspace_id = w.id and s.user_id = $1)
		  order by w.id`, userID)
	if err != nil {
		borgo.LogContext(ctx).Error("directory", "err", err)
		return
	}
	var spaces []int64
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			spaces = append(spaces, id)
		}
	}
	rows.Close()
	for _, ws := range spaces {
		if _, err := settle(ctx, ws, userID, false); err != nil {
			borgo.LogContext(ctx).Error(fmt.Sprintf("directory: workspace %d", ws), "err", err)
		}
	}
}

// ---------------------------------------------------------------------------
// one person, one workspace

// the OIDC provider's issuer: none where it is not set
func directoryIssuer() string {
	if sso == nil {
		return ""
	}
	return sso.Issuer
}

// facts reads what is true of a person in a workspace. The groups the
// provider's sign-ins said count only while the server reads them
// (OIDC_GROUPS_CLAIM); a SCIM group counts by its name and by its external
// id, so that a rule may name a group of Entra's by the id its tokens carry.
func facts(ctx context.Context, q querier, workspaceID, userID int64) (directory.Facts, string, error) {
	var f directory.Facts
	var slug, providerGroups, scimGroups string
	var scimActive sql.NullBool
	var hasProviderGroups bool
	err := q.QueryRowContext(ctx,
		`select w.slug, w.directory_decides,
		        coalesce((select role from memberships where workspace_id = w.id and user_id = $2), ''),
		        coalesce((select why from memberships_away where workspace_id = w.id and user_id = $2), ''),
		        exists (select 1 from user_identities where user_id = $2 and issuer = any($3)),
		        coalesce((select array_to_json(groups)::text from user_identities
		                   where user_id = $2 and issuer = any($4) and groups is not null order by vouched_at desc limit 1), ''),
		        (select active from scim_users where workspace_id = w.id and user_id = $2),
		        (select coalesce(json_agg(n), '[]')::text from (
		            select g.display_name as n from scim_groups g join user_group_members m on m.group_id = g.group_id
		             where g.workspace_id = w.id and m.user_id = $2
		            union
		            select g.external_id from scim_groups g join user_group_members m on m.group_id = g.group_id
		             where g.workspace_id = w.id and m.user_id = $2 and g.external_id <> '') names),
		        (select count(*) from memberships where workspace_id = w.id and role = 'owner' and user_id <> $2),
		        coalesce((select role from directory_roles where workspace_id = w.id and user_id = $2), ''),
		        coalesce((select role from memberships_away where workspace_id = w.id and user_id = $2), ''),
		        exists (select 1 from invites i join users u on u.id = $2
		                 where i.workspace_id = w.id and lower(i.email) = u.email and u.email_verified_at is not null and `+inviteAlive+`)
		   from workspaces w where w.id = $1`, workspaceID, userID, directoryIssuers(), groupIssuers()).Scan(
		&slug, &f.Decides, &f.Role, &f.Away, &f.Linked, &providerGroups, &scimActive, &scimGroups, &f.OtherOwners, &f.Granted, &f.AwayRole, &f.Invited)
	if err != nil {
		return f, "", err
	}
	hasProviderGroups = providerGroups != ""
	// the groups count only from a provider whose groups are read now: the
	// last of them to vouch for the person said them
	if hasProviderGroups {
		f.ProviderKnown = json.Unmarshal([]byte(providerGroups), &f.ProviderGroups) == nil
	}
	f.SCIM, f.SCIMActive = scimActive.Valid, scimActive.Bool
	if err := json.Unmarshal([]byte(scimGroups), &f.SCIMGroups); err != nil {
		return f, "", err
	}
	f.Rules, err = rulesOf(ctx, q, workspaceID)
	return f, slug, err
}

// ruleRoomsOpen is the rooms of a rule (r) that it still opens when it is
// applied, as a list of ids. The rooms were checked when the rule was saved,
// by the hand that wrote it, as an invite's are (checkInviteRooms); here
// they are checked again for what may have changed since. A room deleted
// is gone from channels, and one archived opens nothing. A public room
// opens as it did. A private room opens only while the rule's writer is
// still an admin here and still in it: a room made private since, or one
// its writer has left or may no longer open to others, is skipped, and so
// is every private room of a rule whose writer's account is gone.
const ruleRoomsOpen = `
	coalesce((select array_to_string(array_agg(c.id order by c.id), ',') from channels c
	  where c.workspace_id = r.workspace_id and c.id = any(r.rooms) and c.kind in ('public', 'private') and c.archived_at is null
	    and (c.kind = 'public' or exists (
	         select 1 from memberships o join channel_members cm on cm.user_id = o.user_id and cm.channel_id = c.id
	          where o.workspace_id = c.workspace_id and o.user_id = r.created_by and o.role in ('admin', 'owner')))), '')`

// rulesOf is a workspace's rules as they apply now: each with the rooms it
// still opens, and apart from them the rooms it names and no longer opens,
// which are said once in the server's log and skipped
func rulesOf(ctx context.Context, q querier, workspaceID int64) ([]directory.Rule, error) {
	rows, err := q.QueryContext(ctx,
		`select r.id, r.group_name, coalesce(r.role, ''), array_to_string(r.rooms, ','), `+ruleRoomsOpen+`
		   from directory_rules r where r.workspace_id = $1 order by r.id`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []directory.Rule
	for rows.Next() {
		var r directory.Rule
		var id int64
		var named, open string
		if err := rows.Scan(&id, &r.Group, &r.Role, &named, &open); err != nil {
			return nil, err
		}
		r.Rooms = idsOf(open)
		for _, room := range idsOf(named) {
			if !slices.Contains(r.Rooms, room) {
				r.Stale = append(r.Stale, room)
			}
		}
		if len(r.Stale) > 0 {
			saySkipped(workspaceID, id, r.Group, r.Stale)
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// what was said of the rooms a rule skips, and when: once a day for each
// rule and its rooms, not once for every person it is applied to
var skippedSaid sync.Map

func saySkipped(workspaceID, ruleID int64, group string, rooms []int64) {
	key := fmt.Sprint(ruleID, rooms)
	if at, ok := skippedSaid.Load(key); ok && time.Since(at.(time.Time)) < 24*time.Hour {
		return
	}
	skippedSaid.Store(key, time.Now())
	log.Printf("piazza: directory: workspace %d: the rule for the group %q names rooms %v it no longer opens - deleted, archived, made private, or out of reach of whoever wrote it - and nobody new is let into them. Save the rule again with the rooms it should open",
		workspaceID, group, rooms)
}

// Settled is what applying the word changed, for whoever asked.
type Settled struct {
	Move     directory.Move
	From, To Role
	// rooms the rules let them into now, and took them out of
	Joined, Left int
	// the workspace had no place for them
	Full bool
}

var errFull = errors.New("the workspace is full")

// settle applies the provider's word to one person in one workspace, under
// the lock every change to who holds a workspace takes. dry reads and
// decides, and changes nothing.
func settle(ctx context.Context, workspaceID, userID int64, dry bool) (Settled, error) {
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		return Settled{}, err
	}
	defer tx.Rollback()
	if !dry {
		if err := lockRoles(ctx, tx, workspaceID); err != nil {
			return Settled{}, err
		}
	}
	f, slug, err := facts(ctx, tx, workspaceID, userID)
	if err != nil {
		return Settled{}, err
	}
	d := directory.Decide(f)
	out := Settled{Move: d.Move, From: Role(f.Role), To: Role(f.Role)}
	if d.Role != "" {
		out.To = Role(d.Role)
	}
	if dry {
		return out, nil
	}
	switch d.Move {
	case directory.Join:
		if out.To == "" {
			out.To = RoleMember
		}
		if room, err := roomFor(ctx, workspaceID); err != nil {
			return out, err
		} else if room == 0 {
			out.Full = true
			return out, errFull
		}
		if _, err := tx.ExecContext(ctx,
			`insert into memberships (workspace_id, user_id, role) values ($1, $2, $3)`, workspaceID, userID, string(out.To)); err != nil {
			return out, err
		}
		if out.To != RoleGuest {
			if err := land(ctx, tx, workspaceID, userID); err != nil {
				return out, err
			}
		}
	case directory.Back:
		if room, err := roomFor(ctx, workspaceID); err != nil {
			return out, err
		} else if room == 0 {
			out.Full = true
			return out, errFull
		}
		// as they went, but for a role a rule gives them now; a guest's last
		// day comes back only while it is ahead
		if err := tx.QueryRowContext(ctx,
			`with back as (delete from memberships_away where workspace_id = $1 and user_id = $2 and why = 'directory'
			                returning workspace_id, user_id, role, created_at, until)
			 insert into memberships (workspace_id, user_id, role, created_at, until)
			 select workspace_id, user_id, coalesce(nullif($3, ''), role),
			        created_at, case when coalesce(nullif($3, ''), role) = 'guest' and until > now() then until end from back
			 returning role`, workspaceID, userID, d.Role).Scan(&out.To); err != nil {
			return out, err
		}
	case directory.Leave:
		if err := putAway(ctx, tx, workspaceID, userID, "directory", 0); err != nil {
			return out, err
		}
	case directory.Stay:
		if d.Role != "" && f.Role != "" {
			if _, err := tx.ExecContext(ctx,
				`update memberships set role = $3, until = case when $3 = 'guest' then until end
				  where workspace_id = $1 and user_id = $2 and role <> 'owner'`, workspaceID, userID, d.Role); err != nil {
				return out, err
			}
		}
	}
	// what a rule gave is remembered as the directory's, and what it took
	// back forgotten
	if d.Move != directory.Leave {
		switch {
		case d.Ruled != "" && out.To == Role(d.Ruled):
			_, err = tx.ExecContext(ctx,
				`insert into directory_roles (workspace_id, user_id, role) values ($1, $2, $3)
				 on conflict (workspace_id, user_id) do update set role = excluded.role`, workspaceID, userID, d.Ruled)
		case d.Reverted:
			_, err = tx.ExecContext(ctx, `delete from directory_roles where workspace_id = $1 and user_id = $2`, workspaceID, userID)
		}
		if err != nil {
			return out, err
		}
	}
	if d.SettleRooms && d.Move != directory.Leave {
		if out.Joined, out.Left, err = settleRooms(ctx, tx, workspaceID, userID, d.Rooms, d.Kept); err != nil {
			return out, err
		}
	}
	// the roles of the workspace's own an owner's rule gives
	var granted, revoked []string
	if d.Move != directory.Leave {
		if out.To == RoleGuest && out.From != RoleGuest {
			if err := dropRolesOf(ctx, tx, workspaceID, userID); err != nil {
				return out, err
			}
		}
		if granted, revoked, err = settleRoles(ctx, tx, workspaceID, userID, f, out.To); err != nil {
			return out, err
		}
	}
	if err := tx.Commit(); err != nil {
		return out, err
	}
	settled(ctx, workspaceID, userID, slug, out, d.Why)
	rolesMoved(ctx, workspaceID, slug, userID, granted, revoked, nil)
	return out, nil
}

// settleRooms lets the person into the rooms the rules name that still
// stand, and out of the ones the rules once let them into and name no
// more. A room they were already in by themselves is not written down as
// the directory's, and so is never taken from them; one a rule still names
// and no longer opens (kept) lets nobody new in and takes nobody out.
func settleRooms(ctx context.Context, tx *sql.Tx, workspaceID, userID int64, rooms, kept []int64) (int, int, error) {
	if rooms == nil {
		rooms = []int64{}
	}
	if kept == nil {
		kept = []int64{}
	}
	var joined, left int
	err := tx.QueryRowContext(ctx,
		`with standing as (
		     select id from channels
		      where workspace_id = $1 and id = any($3) and kind in ('public', 'private') and archived_at is null),
		  joined as (
		     insert into channel_members (channel_id, user_id, last_read_at)
		     select id, $2, now() from standing on conflict do nothing returning channel_id),
		  noted as (
		     insert into directory_rooms (channel_id, user_id) select channel_id, $2 from joined on conflict do nothing),
		  unleft as (
		     delete from channel_left where user_id = $2 and channel_id in (select id from standing)),
		  stale as (
		     delete from directory_rooms d using channels c
		      where d.user_id = $2 and c.id = d.channel_id and c.workspace_id = $1 and not (d.channel_id = any($3)) and not (d.channel_id = any($4))
		      returning d.channel_id),
		  gone as (
		     delete from channel_members cm where cm.user_id = $2 and cm.channel_id in (select channel_id from stale)
		      returning cm.channel_id)
		 select (select count(*) from joined), (select count(*) from gone)`, workspaceID, userID, rooms, kept).Scan(&joined, &left)
	return joined, left, err
}

// settled tells whom it concerns what changed: the workspace, the person,
// their sockets, the security log and the workspace's record. The actor is
// nobody: the provider's word did it.
func settled(ctx context.Context, workspaceID, userID int64, slug string, s Settled, why string) {
	name := nameOf(ctx, userID)
	line := func(kind, target string) {
		auditFrom(ctx, Event{Kind: kind, Workspace: workspaceID, Subject: userID, Target: target, Reason: why})
	}
	switch {
	case s.Move == directory.Join || s.Move == directory.Back:
		workspaceChanged(workspaceID, slug)
		userChanged(userID, slug)
		kind := map[directory.Move]string{directory.Join: "directory.in", directory.Back: "directory.back"}[s.Move]
		line(kind, "as "+string(s.To))
		recordFrom(ctx, workspaceID, "directory-"+strings.TrimPrefix(kind, "directory."), name+" as "+string(s.To))
	case s.Move == directory.Leave:
		wentAway(workspaceID, userID, slug)
		line("directory.out", "")
		recordFrom(ctx, workspaceID, "directory-out", name)
		dropTokensFrom(ctx, workspaceID, userID)
	case s.From != s.To:
		workspaceChanged(workspaceID, slug)
		userChanged(userID, slug)
		recheckSockets(userID)
		line("directory.role", string(s.From)+" to "+string(s.To))
		recordFrom(ctx, workspaceID, "directory-role", name+": "+string(s.From)+" to "+string(s.To))
		if s.To == RoleGuest {
			dropTokensFrom(ctx, workspaceID, userID)
		}
	}
	if s.Move != directory.Leave && (s.Joined > 0 || s.Left > 0) {
		userChanged(userID, slug)
		if s.Left > 0 {
			recheckSockets(userID)
		}
	}
}

// the workspace record, for a change nobody made by hand
func recordFrom(ctx context.Context, workspaceID int64, action, target string) {
	if _, err := db.DB.ExecContext(ctx,
		`insert into workspace_actions (workspace_id, actor_id, actor_name, action, target) values ($1, null, '', $2, $3)`,
		workspaceID, action, cutTo(target, 300)); err != nil {
		borgo.LogContext(ctx).Error(fmt.Sprintf("workspace record: %s was not written", action), "err", err)
	}
}

// dropPersonalTokens, for a change nobody made by hand
func dropTokensFrom(ctx context.Context, workspaceID, userID int64) {
	res, err := db.DB.ExecContext(ctx, `delete from api_tokens where workspace_id = $1 and user_id = $2 and personal`, workspaceID, userID)
	if err != nil {
		return
	}
	if n, _ := res.RowsAffected(); n > 0 {
		auditFrom(ctx, Event{Kind: "token.personal-revoked", Workspace: workspaceID, Subject: userID, Target: strconv.FormatInt(n, 10) + " personal tokens"})
	}
	stopOrphanHooks(ctx, db.DB, workspaceID, 0)
}

// ---------------------------------------------------------------------------
// a whole workspace, when its rules change

// whoever a workspace's rules may concern: its people inside, the ones the
// directory put away, the ones SCIM holds, and whoever signed in through the
// provider in a group a rule names
func concerned(ctx context.Context, workspaceID int64) ([]int64, error) {
	rows, err := db.DB.QueryContext(ctx,
		`select user_id from memberships where workspace_id = $1
		 union select user_id from memberships_away where workspace_id = $1 and why = 'directory'
		 union select user_id from scim_users where workspace_id = $1
		 union select i.user_id from user_identities i
		        where i.issuer = any($2) and i.groups is not null
		          and exists (select 1 from directory_rules r, unnest(i.groups) g
		                       where r.workspace_id = $1 and r.role is not null and lower(r.group_name) = lower(g))
		 order by 1 limit 100000`, workspaceID, groupIssuers())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

// settleWorkspace applies the rules to everybody they may concern
func settleWorkspace(ctx context.Context, workspaceID int64) {
	people, err := concerned(ctx, workspaceID)
	if err != nil {
		borgo.LogContext(ctx).Error(fmt.Sprintf("directory: workspace %d", workspaceID), "err", err)
		return
	}
	for _, id := range people {
		if ctx.Err() != nil {
			return
		}
		if _, err := settle(ctx, workspaceID, id, false); err != nil && !errors.Is(err, errFull) {
			borgo.LogContext(ctx).Error(fmt.Sprintf("directory: workspace %d", workspaceID), "err", err)
		}
	}
}

// One settling of a workspace at a time in this process, and one more
// after it when the rules changed while it ran: a rule saved twice in a
// second settles twice, not two at once.
var settling = struct {
	sync.Mutex
	running map[int64]bool
	again   map[int64]bool
}{running: map[int64]bool{}, again: map[int64]bool{}}

// settleSoon settles a workspace after the answer has gone: a workspace of
// thousands is not settled while a browser waits
func settleSoon(workspaceID int64) {
	settling.Lock()
	if settling.running[workspaceID] {
		settling.again[workspaceID] = true
		settling.Unlock()
		return
	}
	settling.running[workspaceID] = true
	settling.Unlock()
	go func() {
		for {
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
			settleWorkspace(ctx, workspaceID)
			cancel()
			settling.Lock()
			if !settling.again[workspaceID] {
				delete(settling.running, workspaceID)
				settling.Unlock()
				return
			}
			delete(settling.again, workspaceID)
			settling.Unlock()
		}
	}()
}

// ---------------------------------------------------------------------------
// OIDC_RECHECK

// lapsed is a clause true of an account, read as alias, that came through
// an identity provider - OIDC, SAML or LDAP - and that none of them has
// vouched for within OIDC_RECHECK; "false" where there is no limit
func lapsed(alias string) string {
	if directoryConf.recheck == 0 || !anyProvider() {
		return "false"
	}
	quoted := []string{}
	for _, issuer := range directoryIssuers() {
		quoted = append(quoted, sqlString(issuer))
	}
	in := strings.Join(quoted, ", ")
	return `(exists (select 1 from user_identities li where li.user_id = ` + alias + `.id and li.issuer in (` + in + `))
	   and not exists (select 1 from user_identities li where li.user_id = ` + alias + `.id and li.issuer in (` + in + `)
	                    and li.vouched_at >= now() - interval '` + strconv.FormatInt(int64(directoryConf.recheck/time.Second), 10) + ` seconds'))`
}

// a string as a SQL literal: the issuer is the operator's, read once at
// boot, and quoted all the same
func sqlString(s string) string { return "'" + strings.ReplaceAll(s, "'", "''") + "'" }

// sweepUnvouched signs out, from every browser and socket, the accounts the
// provider has not vouched for within OIDC_RECHECK. Every request already
// finds them nobody's (api/security.go); this ends what lingers.
func sweepUnvouched(ctx context.Context) {
	if directoryConf.recheck == 0 || !anyProvider() {
		return
	}
	rows, err := db.DB.QueryContext(ctx,
		`update sessions s set revoked_at = now() from users u
		  where u.id = s.user_id and s.revoked_at is null and `+lapsed("u")+`
		 returning s.id, s.user_id`)
	if err != nil {
		borgo.LogContext(ctx).Error("directory", "err", err)
		return
	}
	ended := map[string]bool{}
	people := map[int64]bool{}
	for rows.Next() {
		var id string
		var user int64
		if rows.Scan(&id, &user) == nil {
			ended[id], people[user] = true, true
		}
	}
	rows.Close()
	if len(ended) == 0 {
		return
	}
	for user := range people {
		auditFrom(ctx, Event{Kind: "directory.lapsed", Subject: user, Nobody: true})
	}
	borgo.Disconnect(func(me Me, _ []string) bool { return people[me.UserID] })
}

// ---------------------------------------------------------------------------
// the page: a workspace's rules, the owner's word, and the SCIM tokens

type DirectoryRoom struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
	Kind string `json:"kind"`
	// the rule still opens it. False for a room archived, made private or
	// out of reach of whoever wrote the rule since it was saved: the page
	// says so, and nobody new is let in
	Opens bool `json:"opens"`
}

type DirectoryRule struct {
	ID    int64  `json:"id"`
	Group string `json:"group"`
	// the role its people hold, "" for a rule that only opens rooms
	Role  string          `json:"role"`
	Rooms []DirectoryRoom `json:"rooms"`
	// the roles of the workspace's own it gives, by their ids
	Roles []int64 `json:"roles"`
}

type SCIMToken struct {
	ID        int64      `json:"id"`
	CreatedAt time.Time  `json:"createdAt"`
	CreatedBy string     `json:"createdBy"`
	LastUsed  *time.Time `json:"lastUsed"`
}

type DirectoryView struct {
	// the server signs people in through an identity provider, and its name
	Provider     bool   `json:"provider"`
	ProviderName string `json:"providerName"`
	// where the groups are read from - the OIDC claim, the LDAP attribute
	// or search, the SAML attribute - "" for none: rules then act through
	// SCIM alone
	GroupsClaim string `json:"groupsClaim"`
	// hours a sign-in through the provider vouches for an account, 0 for no limit
	RecheckHours int             `json:"recheckHours"`
	Decides      bool            `json:"decides"`
	Rules        []DirectoryRule `json:"rules"`
	// the server lets a workspace connect over SCIM, and where
	SCIM    bool   `json:"scim"`
	SCIMURL string `json:"scimUrl"`
	// the owners' alone: empty for an admin
	Tokens []SCIMToken `json:"tokens"`
	// how many people and groups the provider holds here over SCIM
	People int `json:"people"`
	Groups int `json:"groups"`
}

//borgo:route GET /api/w/{workspace}/directory
func readDirectory(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleAdmin)
	if !ok {
		return
	}
	out := DirectoryView{
		Provider: anyProvider(), GroupsClaim: groupsSource(), RecheckHours: int(directoryConf.recheck / time.Hour),
		SCIM: directoryConf.scim, SCIMURL: link("/api/scim/v2"), Rules: []DirectoryRule{}, Tokens: []SCIMToken{},
	}
	out.ProviderName = providerNames()
	const broke = "could not read the directory"
	if err := db.DB.QueryRowContext(r.Context(),
		`select w.directory_decides, (select count(*) from scim_users where workspace_id = w.id), (select count(*) from scim_groups where workspace_id = w.id)
		   from workspaces w where w.id = $1`, m.WorkspaceID).Scan(&out.Decides, &out.People, &out.Groups); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select r.id, r.group_name, coalesce(r.role, ''), array_to_string(r.custom_roles, ','),
		        coalesce((select json_agg(json_build_object('id', c.id, 'name', c.name, 'kind', c.kind,
		                                                    'opens', c.id::text = any(string_to_array(`+ruleRoomsOpen+`, ','))) order by c.name)
		                    from channels c where c.id = any(r.rooms) and c.workspace_id = r.workspace_id), '[]')::text
		   from directory_rules r where r.workspace_id = $1 order by lower(r.group_name)`, m.WorkspaceID)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer rows.Close()
	for rows.Next() {
		var rule DirectoryRule
		var rooms, roles string
		if err := rows.Scan(&rule.ID, &rule.Group, &rule.Role, &roles, &rooms); err != nil || json.Unmarshal([]byte(rooms), &rule.Rooms) != nil {
			fail(w, http.StatusInternalServerError, broke)
			return
		}
		if rule.Roles = idsOf(roles); rule.Roles == nil {
			rule.Roles = []int64{}
		}
		out.Rules = append(out.Rules, rule)
	}
	if m.Role == RoleOwner {
		tokens, err := db.DB.QueryContext(r.Context(),
			`select t.id, t.created_at, coalesce(u.display_name, ''), t.last_used_at
			   from scim_tokens t left join users u on u.id = t.created_by where t.workspace_id = $1 order by t.id`, m.WorkspaceID)
		if err != nil {
			fail(w, http.StatusInternalServerError, broke)
			return
		}
		defer tokens.Close()
		for tokens.Next() {
			var t SCIMToken
			if err := tokens.Scan(&t.ID, &t.CreatedAt, &t.CreatedBy, &t.LastUsed); err != nil {
				fail(w, http.StatusInternalServerError, broke)
				return
			}
			out.Tokens = append(out.Tokens, t)
		}
	}
	borgo.JSON(w, http.StatusOK, out)
}

type NewDirectoryRule struct {
	Group string `json:"group"`
	// "admin", "member", "guest", or "" for a rule that only opens rooms
	Role  string  `json:"role"`
	Rooms []int64 `json:"rooms"`
	// roles of the workspace's own it gives: an owner's rule only
	Roles []int64 `json:"roles"`
}

// A rule is written by the admins, as an invite is: a rule for admins only
// by an owner, and the rooms it names are the ones this hand may let
// somebody into (checkInviteRooms). A rule for a group that has one
// already takes its place.
//
//borgo:route PUT /api/w/{workspace}/directory/rules
func saveDirectoryRule(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleAdmin)
	if !ok {
		return
	}
	in, err := borgo.Bind[NewDirectoryRule](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	group := strings.TrimSpace(in.Group)
	if group == "" || len(group) > maxGroupName || strings.ContainsFunc(group, unicode.IsControl) {
		failField(w, http.StatusBadRequest, "group", lang.Say("a group is named in 1 to {n} characters, as the provider writes it", "n", maxGroupName))
		return
	}
	role := Role(in.Role)
	switch role {
	case "", RoleMember, RoleGuest:
	case RoleAdmin:
		if m.Role != RoleOwner {
			failField(w, http.StatusForbidden, "role", "only an owner can make a rule that makes admins")
			return
		}
	default:
		failField(w, http.StatusBadRequest, "role", "a rule makes admins, members or guests, or only opens rooms")
		return
	}
	// whose hand the rooms are checked by: a rule that only opens rooms
	// opens them to members as well as guests, and is checked as for a guest
	asked := role
	if asked == "" {
		asked = RoleGuest
	}
	rooms, ok := checkInviteRooms(w, r, m, asked, in.Rooms)
	if !ok {
		return
	}
	roles, ok := checkRuleRoles(w, r, m, in.Roles)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "directory-rule", 60, time.Hour, "that is a lot of rules for one hour") {
		return
	}
	const broke = "could not save the rule"
	var n int
	if err := db.DB.QueryRowContext(r.Context(),
		`select count(*) from directory_rules where workspace_id = $1 and lower(group_name) <> lower($2)`, m.WorkspaceID, group).Scan(&n); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if n >= maxRules {
		fail(w, http.StatusConflict, lang.Say("a workspace keeps {n} rules at most", "n", maxRules))
		return
	}
	// an admin does not replace an owner's rule for admins, nor one that
	// gives roles of the workspace's own
	var was string
	var gave bool
	err = db.DB.QueryRowContext(r.Context(),
		`select coalesce(role, ''), cardinality(custom_roles) > 0 from directory_rules where workspace_id = $1 and lower(group_name) = lower($2)`, m.WorkspaceID, group).Scan(&was, &gave)
	if err == nil && (Role(was) == RoleAdmin || gave) && m.Role != RoleOwner {
		failField(w, http.StatusForbidden, "role", "only an owner can change a rule that makes admins")
		return
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`insert into directory_rules (workspace_id, group_name, role, rooms, created_by, custom_roles) values ($1, $2, nullif($3, ''), $4, $5, $6)
		 on conflict (workspace_id, lower(group_name)) do update set group_name = excluded.group_name, role = excluded.role, rooms = excluded.rooms,
		    created_by = excluded.created_by, custom_roles = excluded.custom_roles`,
		m.WorkspaceID, group, string(role), rooms, me.UserID, roles); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	what := group + " → " + string(role)
	if role == "" {
		what = group + " → rooms"
	}
	noted(r, m.WorkspaceID, "directory-rule", what)
	audit(r, Event{Kind: "directory.rule-saved", Workspace: m.WorkspaceID, Target: what})
	settleSoon(m.WorkspaceID)
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

//borgo:route DELETE /api/w/{workspace}/directory/rules/{id}
func removeDirectoryRule(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleAdmin)
	if !ok {
		return
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		fail(w, http.StatusBadRequest, "a rule is named by its number")
		return
	}
	var group, role string
	var gave bool
	if err := db.DB.QueryRowContext(r.Context(),
		`select group_name, coalesce(role, ''), cardinality(custom_roles) > 0 from directory_rules where id = $1 and workspace_id = $2`, id, m.WorkspaceID).Scan(&group, &role, &gave); err != nil {
		fail(w, http.StatusNotFound, "no such rule")
		return
	}
	if (Role(role) == RoleAdmin || gave) && m.Role != RoleOwner {
		fail(w, http.StatusForbidden, "only an owner can change a rule that makes admins")
		return
	}
	if _, err := db.DB.ExecContext(r.Context(), `delete from directory_rules where id = $1 and workspace_id = $2`, id, m.WorkspaceID); err != nil {
		fail(w, http.StatusInternalServerError, "could not remove the rule")
		return
	}
	noted(r, m.WorkspaceID, "directory-rule-removed", group)
	audit(r, Event{Kind: "directory.rule-removed", Workspace: m.WorkspaceID, Target: group})
	settleSoon(m.WorkspaceID)
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

type DirectoryDecides struct {
	Decides bool `json:"decides"`
}

// The owner's word that the provider decides who is in at all. Put away is
// whoever the provider knows - signed in through it with its groups, or
// held over SCIM - and no rule lets in; the preview says who, first.
//
//borgo:route PUT /api/w/{workspace}/directory/decides
func setDirectoryDecides(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	in, err := borgo.Bind[DirectoryDecides](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	res, err := db.DB.ExecContext(r.Context(),
		`update workspaces set directory_decides = $2 where id = $1 and directory_decides <> $2`, m.WorkspaceID, in.Decides)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not save that")
		return
	}
	if n, _ := res.RowsAffected(); n > 0 {
		what := "the identity provider decides who is in"
		if !in.Decides {
			what = "the identity provider no longer decides who is in"
		}
		noted(r, m.WorkspaceID, "directory-decides", what)
		audit(r, Event{Kind: "directory.decides", Workspace: m.WorkspaceID, Target: strconv.FormatBool(in.Decides)})
		settleSoon(m.WorkspaceID)
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

type DirectoryPreview struct {
	// who would be put away, by name, the first fifty; and how many in all
	Leaving []string `json:"leaving"`
	Count   int      `json:"count"`
}

// Who would be put away if the provider decided who is in, as the rules
// stand: asked before the owner switches it on.
//
//borgo:route GET /api/w/{workspace}/directory/preview
func previewDirectory(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	// it reads everybody the rules may concern: not a thing to ask in a loop
	if !throttleUser(w, me.UserID, "directory-preview", 60, time.Hour, "that is a lot of looking for one hour") {
		return
	}
	people, err := concerned(r.Context(), m.WorkspaceID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read who is in")
		return
	}
	out := DirectoryPreview{Leaving: []string{}}
	for _, id := range people {
		f, _, err := facts(r.Context(), db.DB, m.WorkspaceID, id)
		if err != nil {
			fail(w, http.StatusInternalServerError, "could not read who is in")
			return
		}
		f.Decides = true
		if directory.Decide(f).Move == directory.Leave {
			out.Count++
			if len(out.Leaving) < 50 {
				out.Leaving = append(out.Leaving, nameOf(r.Context(), id))
			}
		}
	}
	borgo.JSON(w, http.StatusOK, out)
}

type SCIMTokenMade struct {
	Token SCIMToken `json:"token"`
	// shown once: only its hash is kept
	Secret string `json:"secret"`
	URL    string `json:"url"`
}

// the prefix of a SCIM token: not a bot's (pz_), so the token middleware
// passes it by, and a leaked one is told apart from a bot's at a glance
const scimPrefix = "pzscim_"

// the most SCIM tokens a workspace holds at once: two, to turn one without
// a moment in which the provider has none
const maxSCIMTokens = 3

//borgo:route POST /api/w/{workspace}/directory/tokens
func cutSCIMToken(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	if !directoryConf.scim {
		fail(w, http.StatusForbidden, "SCIM is switched off on this server")
		return
	}
	if !throttleUser(w, me.UserID, "scim-token", 10, time.Hour, "that is a lot of tokens for one hour") {
		return
	}
	var n int
	if err := db.DB.QueryRowContext(r.Context(), `select count(*) from scim_tokens where workspace_id = $1`, m.WorkspaceID).Scan(&n); err != nil {
		fail(w, http.StatusInternalServerError, "could not make the token")
		return
	}
	if n >= maxSCIMTokens {
		fail(w, http.StatusConflict, lang.Say("a workspace holds {n} SCIM tokens at most: withdraw one first", "n", maxSCIMTokens))
		return
	}
	secret := scimPrefix + randomHex(32)
	out := SCIMTokenMade{Secret: secret, URL: link("/api/scim/v2"), Token: SCIMToken{CreatedBy: me.DisplayName}}
	if err := db.DB.QueryRowContext(r.Context(),
		`insert into scim_tokens (workspace_id, token_hash, created_by) values ($1, $2, $3) returning id, created_at`,
		m.WorkspaceID, tokenHash(secret), me.UserID).Scan(&out.Token.ID, &out.Token.CreatedAt); err != nil {
		fail(w, http.StatusInternalServerError, "could not make the token")
		return
	}
	noted(r, m.WorkspaceID, "scim-token", "")
	audit(r, Event{Kind: "directory.token-created", Workspace: m.WorkspaceID, Target: "SCIM token " + strconv.FormatInt(out.Token.ID, 10)})
	w.Header().Set("Cache-Control", "no-store")
	borgo.JSON(w, http.StatusCreated, out)
}

//borgo:route DELETE /api/w/{workspace}/directory/tokens/{id}
func withdrawSCIMToken(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		fail(w, http.StatusBadRequest, "a token is named by its number")
		return
	}
	res, err := db.DB.ExecContext(r.Context(), `delete from scim_tokens where id = $1 and workspace_id = $2`, id, m.WorkspaceID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not withdraw the token")
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		fail(w, http.StatusNotFound, "no such token")
		return
	}
	noted(r, m.WorkspaceID, "scim-token-withdrawn", "")
	audit(r, Event{Kind: "directory.token-revoked", Workspace: m.WorkspaceID, Target: "SCIM token " + strconv.FormatInt(id, 10)})
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// ---------------------------------------------------------------------------
// what a person's own export holds of it

type exportedDirectory struct {
	// the groups the provider said at their last sign-in, null where it said none
	ProviderGroups []string       `json:"providerGroups"`
	SCIM           []exportedSCIM `json:"scim"`
}

type exportedSCIM struct {
	Workspace   string `json:"workspace"`
	UserName    string `json:"userName"`
	Email       string `json:"email"`
	GivenName   string `json:"givenName"`
	FamilyName  string `json:"familyName"`
	DisplayName string `json:"displayName"`
	ExternalID  string `json:"externalId"`
	Active      bool   `json:"active"`
}

func exportOwnDirectory(ctx context.Context, userID int64) (exportedDirectory, error) {
	out := exportedDirectory{SCIM: []exportedSCIM{}}
	var groups sql.NullString
	err := db.DB.QueryRowContext(ctx,
		`select array_to_json(groups)::text from user_identities where user_id = $1 and groups is not null order by vouched_at desc limit 1`, userID).Scan(&groups)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return out, err
	}
	if groups.Valid {
		if err := json.Unmarshal([]byte(groups.String), &out.ProviderGroups); err != nil {
			return out, err
		}
	}
	rows, err := db.DB.QueryContext(ctx,
		`select w.name, s.user_name, s.email, s.given_name, s.family_name, s.display_name, s.external_id, s.active
		   from scim_users s join workspaces w on w.id = s.workspace_id where s.user_id = $1 order by w.name`, userID)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var e exportedSCIM
		if err := rows.Scan(&e.Workspace, &e.UserName, &e.Email, &e.GivenName, &e.FamilyName, &e.DisplayName, &e.ExternalID, &e.Active); err != nil {
			return out, err
		}
		out.SCIM = append(out.SCIM, e)
	}
	return out, rows.Err()
}
