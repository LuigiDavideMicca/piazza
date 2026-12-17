package api

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/access"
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
	// not w.Write: borgogen counts a w.Write as a 200 even after a
	// WriteHeader, and every route that can refuse would be recorded
	// answering 200 in .borgo/api-routes.json (FRICTION.md F45)
	bytes.NewReader(raw).WriteTo(w)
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
		  where w.slug = $1 and m.user_id = $2 and `+present("m"),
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

// ---------------------------------------------------------------------------
// what a workspace decides for itself
//
// Six things an owner may move between "every member who is not a guest"
// and "the admins": access.All. They are decided in one place, may, from
// the role read for this request, what the workspace has set, and - for
// calling a whole room - what the room itself has set. A handler asks; it
// never looks at a role to answer one of these by itself.

// levelsOf is what a workspace has moved from the defaults.
func levelsOf(ctx context.Context, workspaceID int64) (access.Levels, error) {
	rows, err := db.DB.QueryContext(ctx,
		`select permission, level from workspace_permissions where workspace_id = $1`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := access.Levels{}
	for rows.Next() {
		var p, level string
		if err := rows.Scan(&p, &level); err != nil {
			return nil, err
		}
		out[access.Permission(p)] = access.Level(level)
	}
	return out, rows.Err()
}

// factsOf is what is known of a member when a question is asked of them:
// the role read for this request, what the workspace has set, the
// capabilities of the roles of its own they hold, and - about a room - the
// room's own setting and whether they were named its moderator. Read
// through q: inside a transaction that holds the lock of roles, what is
// read there is what stands.
func factsOf(ctx context.Context, q querier, m Membership, room *Channel) (access.Facts, error) {
	levels, err := levelsOf(ctx, m.WorkspaceID)
	if err != nil {
		return access.Facts{}, err
	}
	f := access.Facts{Role: string(m.Role), Levels: levels}
	var holds string
	var moderator bool
	roomID := int64(0)
	if room != nil {
		roomID = room.ID
	}
	if err := q.QueryRowContext(ctx,
		`select coalesce((select string_agg(distinct cap, ',') from member_roles mr join workspace_roles wr on wr.id = mr.role_id, unnest(wr.capabilities) cap
		                   where mr.workspace_id = $1 and mr.user_id = $2 and wr.workspace_id = $1), ''),
		        exists (select 1 from channel_moderators where channel_id = $3 and user_id = $2)`,
		m.WorkspaceID, m.UserID, roomID).Scan(&holds, &moderator); err != nil {
		return access.Facts{}, err
	}
	for _, h := range strings.Split(holds, ",") {
		f.Holds = append(f.Holds, access.Permission(h))
	}
	if room != nil {
		f.Room = &access.Room{Kind: room.Kind, Calling: room.Calling, Moderator: moderator}
	}
	return f, nil
}

// may answers whether this member may do p, in a room when the question is
// about one: every such question is asked here and decided by
// access.Decide. A room is one they may read (readableChannel), or none.
// What could not be read is not allowed.
func may(ctx context.Context, m Membership, p access.Permission, room *Channel) (bool, error) {
	f, err := factsOf(ctx, db.DB, m, room)
	if err != nil {
		return false, err
	}
	return access.Decide(f, p), nil
}

// mayUnderLock is may asked again inside a transaction that took the lock
// of roles (lockRoles): the role, the roles of its own and the moderators
// read where no demotion or revocation on its way can slip in between. The
// membership returned carries the role read there.
func mayUnderLock(ctx context.Context, tx *sql.Tx, m Membership, p access.Permission, room *Channel) (bool, error) {
	role, err := roleUnderLock(ctx, tx, m.WorkspaceID, m.UserID)
	if err != nil {
		return false, err
	}
	m.Role = role
	f, err := factsOf(ctx, tx, m, room)
	if err != nil {
		return false, err
	}
	return access.Decide(f, p), nil
}

// permit is may for a handler: false having already answered the request,
// with a 403 that says whose the thing is.
func permit(w http.ResponseWriter, r *http.Request, m Membership, p access.Permission, room *Channel) bool {
	ok, err := may(r.Context(), m, p, room)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read what this workspace allows")
		return false
	}
	if !ok {
		fail(w, http.StatusForbidden, access.Refusal(string(m.Role), p))
		return false
	}
	return true
}

// permitUnderLock is permit inside a transaction that took the lock of roles
func permitUnderLock(w http.ResponseWriter, r *http.Request, tx *sql.Tx, m Membership, p access.Permission, room *Channel) bool {
	ok, err := mayUnderLock(r.Context(), tx, m, p, room)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		fail(w, http.StatusInternalServerError, "could not read what this workspace allows")
		return false
	}
	if !ok {
		fail(w, http.StatusForbidden, access.Refusal(string(m.Role), p))
		return false
	}
	return true
}

// requireTo is require for a route a capability opens: signed in, in the
// workspace, and allowed p - by their level or by a role of the
// workspace's own. False having already answered.
func requireTo(w http.ResponseWriter, r *http.Request, p access.Permission) (Me, Membership, bool) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok || !permit(w, r, m, p, nil) {
		return Me{}, Membership{}, false
	}
	return me, m, true
}

// What this person may do here, for the pages: they hide what the api
// would refuse. The api refuses all the same.
type Can struct {
	OpenPublicRoom  bool `json:"openPublicRoom"`
	OpenPrivateRoom bool `json:"openPrivateRoom"`
	Invite          bool `json:"invite"`
	CallRoom        bool `json:"callRoom"`
	Pin             bool `json:"pin"`
	AddEmoji        bool `json:"addEmoji"`
	// what the roles of the workspace's own may add
	ManageIntegrations bool `json:"manageIntegrations"`
	ManageGroups       bool `json:"manageGroups"`
	HandleReports      bool `json:"handleReports"`
	ModerateRooms      bool `json:"moderateRooms"`
	SeeStatistics      bool `json:"seeStatistics"`
	ReadRecord         bool `json:"readRecord"`
}

func canOf(f access.Facts) Can {
	f.Room = nil
	holds := func(p access.Permission) bool { return access.Decide(f, p) }
	return Can{
		OpenPublicRoom:     holds(access.OpenPublicRoom),
		OpenPrivateRoom:    holds(access.OpenPrivateRoom),
		Invite:             holds(access.Invite),
		CallRoom:           holds(access.CallRoom),
		Pin:                holds(access.Pin),
		AddEmoji:           holds(access.AddEmoji),
		ManageIntegrations: holds(access.ManageIntegrations),
		ManageGroups:       holds(access.ManageGroups),
		HandleReports:      holds(access.HandleReports),
		ModerateRooms:      holds(access.ModerateRooms),
		SeeStatistics:      holds(access.SeeStatistics),
		ReadRecord:         holds(access.ReadRecord),
	}
}

type PermissionSetting struct {
	Permission string `json:"permission"`
	// "members": every member who is not a guest. "admins": admins and owners
	Level string `json:"level"`
	// what it is until an owner moves it
	Default string `json:"default"`
}

type PermissionList struct {
	Permissions []PermissionSetting `json:"permissions"`
}

type PermissionChange struct {
	Permission string `json:"permission"`
	Level      string `json:"level"`
}

// read by the admins, who live by these; set by an owner
//
//borgo:route GET /api/w/{workspace}/permissions
func readPermissions(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleAdmin)
	if !ok {
		return
	}
	levels, err := levelsOf(r.Context(), m.WorkspaceID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read what this workspace allows")
		return
	}
	out := PermissionList{Permissions: []PermissionSetting{}}
	for _, p := range access.All {
		out.Permissions = append(out.Permissions, PermissionSetting{Permission: string(p), Level: string(levels.Of(p)), Default: string(access.Default(p))})
	}
	borgo.JSON(w, http.StatusOK, out)
}

// One permission, moved to one level. Kept only while it differs from the
// default, so a workspace that never chose holds no rows. Decided under the
// lock that role changes take, by the role held there: an owner demoted
// while this was on its way decides nothing.
//
//borgo:route PUT /api/w/{workspace}/permissions
func setPermission(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	in, err := borgo.Bind[PermissionChange](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	p, level := access.Permission(in.Permission), access.Level(in.Level)
	if !access.Known(p) {
		failField(w, http.StatusBadRequest, "permission", "no such permission")
		return
	}
	if !access.ValidLevel(level) {
		failField(w, http.StatusBadRequest, "level", `"members" or "admins"`)
		return
	}
	const broke = "could not save that"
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
	if role, err := roleUnderLock(r.Context(), tx, m.WorkspaceID, m.UserID); err != nil || !role.atLeast(RoleOwner) {
		fail(w, http.StatusForbidden, "your role in this workspace does not allow that")
		return
	}
	var was string
	err = tx.QueryRowContext(r.Context(),
		`select level from workspace_permissions where workspace_id = $1 and permission = $2`, m.WorkspaceID, string(p)).Scan(&was)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && !access.ValidLevel(access.Level(was))) {
		was, err = string(access.Default(p)), nil
	}
	if err == nil {
		if level == access.Default(p) {
			_, err = tx.ExecContext(r.Context(),
				`delete from workspace_permissions where workspace_id = $1 and permission = $2`, m.WorkspaceID, string(p))
		} else {
			_, err = tx.ExecContext(r.Context(),
				`insert into workspace_permissions (workspace_id, permission, level) values ($1, $2, $3)
				 on conflict (workspace_id, permission) do update set level = excluded.level`, m.WorkspaceID, string(p), string(level))
		}
	}
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if was != string(level) {
		// every frame of the workspace shows what its person may do
		workspaceChanged(m.WorkspaceID, r.PathValue("workspace"))
		noted(r, m.WorkspaceID, "permission", access.Decided(p, level))
		audit(r, Event{Kind: "settings.changed", Workspace: m.WorkspaceID, Target: access.Decided(p, level)})
	}
	borgo.JSON(w, http.StatusOK, PermissionSetting{Permission: string(p), Level: string(level), Default: string(access.Default(p))})
}

// ---------------------------------------------------------------------------
// reading a room, and being in it: access/rooms.go says what each means

const channelColumns = `c.id, c.workspace_id, c.slug, c.name, c.kind, c.topic, c.archived_at is not null, c.posting, c.calling, c.is_default`

func scanChannel(row interface{ Scan(...any) error }, c *Channel, more ...any) error {
	return row.Scan(append([]any{&c.ID, &c.WorkspaceID, &c.Slug, &c.Name, &c.Kind, &c.Topic, &c.Archived, &c.Posting, &c.Calling, &c.Default}, more...)...)
}

// A channel a member may read: public channels of their workspace, plus the
// private channels and dms they were added to. Guests get nothing they were
// not explicitly added to. The workspace is part of the question: the role
// was read for one workspace and says nothing about a channel in another.
// Left says the rest: whether they read it from outside, having walked out.
func readableChannel(ctx context.Context, channelID int64, m Membership) (Channel, error) {
	return readableChannelWhere(ctx, `c.id = $1`, channelID, m)
}

// readableChannelOfMessage is the same question of the room a message is
// in, in one read rather than two: a bot's stream asks it of every event
// said on a thread
func readableChannelOfMessage(ctx context.Context, messageID int64, m Membership) (Channel, error) {
	return readableChannelWhere(ctx, `c.id = (select channel_id from messages where id = $1)`, messageID, m)
}

func readableChannelWhere(ctx context.Context, which string, id int64, m Membership) (Channel, error) {
	var c Channel
	var row, left bool
	err := scanChannel(db.DB.QueryRowContext(ctx,
		`select `+channelColumns+`,
		        exists (select 1 from channel_members cm where cm.channel_id = c.id and cm.user_id = $3),
		        exists (select 1 from channel_left gone where gone.channel_id = c.id and gone.user_id = $3)
		   from channels c
		  where `+which+` and c.workspace_id = $2`,
		id, m.WorkspaceID, m.UserID,
	), &c, &row, &left)
	if err != nil {
		return Channel{}, err
	}
	if !access.MayRead(c.Kind, string(m.Role), row) {
		return Channel{}, sql.ErrNoRows
	}
	c.Left = !access.In(c.Kind, string(m.Role), row, left)
	return c, nil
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

const leftWords = "you left this room: join it again to take part in it"

// takesPart is what everything that adds to a room opens with, after
// channelScope: writing, reacting, pinning, voting, a file, the line that
// says somebody is typing. Whoever left a public room reads it and adds
// nothing to it until they walk back in. False having already answered.
func takesPart(w http.ResponseWriter, c Channel) bool {
	if c.Left {
		fail(w, http.StatusForbidden, leftWords)
		return false
	}
	return true
}

func peopleOf(ctx context.Context, c Channel, rule string) (map[int64]string, error) {
	rows, err := db.DB.QueryContext(ctx,
		`select u.id, u.username
		   from channels c
		   join memberships mem on mem.workspace_id = c.workspace_id
		   join users u on u.id = mem.user_id
		   left join channel_members cm on cm.channel_id = c.id and cm.user_id = mem.user_id
		  where c.id = $1 and `+present("mem")+` and `+rule, c.ID)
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

// readers is everyone who may read a room right now: who a message can
// name, and who is told when a room they could open is no longer theirs.
func readers(ctx context.Context, c Channel) (map[int64]string, error) {
	return peopleOf(ctx, c, access.ReadableSQL)
}

// inside is everyone who is in a room right now: who hears about its
// activity. In a public room, its readers less whoever left.
func inside(ctx context.Context, c Channel) (map[int64]string, error) {
	return peopleOf(ctx, c, access.InSQL)
}

// readersAndInside is both at once, in one read of the workspace's people:
// what every message asks, twice otherwise. inside is always among readers
func readersAndInside(ctx context.Context, c Channel) (reads, in map[int64]string, err error) {
	rows, err := db.DB.QueryContext(ctx,
		`select u.id, u.username, `+access.InSQL+`
		   from channels c
		   join memberships mem on mem.workspace_id = c.workspace_id
		   join users u on u.id = mem.user_id
		   left join channel_members cm on cm.channel_id = c.id and cm.user_id = mem.user_id
		  where c.id = $1 and `+present("mem")+` and `+access.ReadableSQL, c.ID)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	reads, in = map[int64]string{}, map[int64]string{}
	for rows.Next() {
		var id int64
		var username string
		var isIn bool
		if err := rows.Scan(&id, &username, &isIn); err != nil {
			return nil, nil, err
		}
		reads[id] = username
		if isIn {
			in[id] = username
		}
	}
	return reads, in, rows.Err()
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
