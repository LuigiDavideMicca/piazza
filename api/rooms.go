package api

import (
	"context"
	"database/sql"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/access"
	"piazza/db"
)

// How a room behaves for one person - kept at the top, how loudly it rings -
// who may speak in it, the hours a person is not to be rung at all, and the
// names that call several people at once.

// mayNotWrite is why this person may not write in a room they can read, or
// "" when they may. A room of announcements is written in by its keepers
// and its moderators, and read by everybody; answering with a reaction is
// still everybody's.
// A public room one has left is read from outside: nothing is written in
// it, by any role, until they are back in.
func mayNotWrite(ctx context.Context, c Channel, m Membership) string {
	if c.Left {
		return leftWords
	}
	if c.Posting == "admins" && !moderates(ctx, m, c) {
		return "only the admins of the workspace write in this room"
	}
	return ""
}

type StarToggle struct {
	Starred bool `json:"starred"`
}

type NotifyLevel struct {
	// "all", "mentions" or "nothing"
	Level string `json:"level"`
}

func roomSetting(w http.ResponseWriter, r *http.Request, set string, value any) (Channel, bool) {
	me, _, c, ok := channelScope(w, r)
	if !ok {
		return Channel{}, false
	}
	if !throttleUser(w, me.UserID, "room-setting", 120, time.Minute, "slow down a little") {
		return Channel{}, false
	}
	// a row for somebody who never read the room starts as read now: what a
	// setting should not do is turn a quiet room into a hundred unread
	if _, err := db.DB.ExecContext(r.Context(),
		`insert into channel_members (channel_id, user_id, last_read_at) values ($1, $2, now())
		 on conflict (channel_id, user_id) do nothing`, c.ID, me.UserID); err != nil {
		fail(w, http.StatusInternalServerError, "could not change that")
		return Channel{}, false
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`update channel_members set `+set+` where channel_id = $1 and user_id = $2`, c.ID, me.UserID, value); err != nil {
		fail(w, http.StatusInternalServerError, "could not change that")
		return Channel{}, false
	}
	userChanged(me.UserID, r.PathValue("workspace"))
	return c, true
}

//borgo:route POST /api/w/{workspace}/channels/{channel}/star
func starChannel(w http.ResponseWriter, r *http.Request) {
	in, err := borgo.Bind[StarToggle](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if _, ok := roomSetting(w, r, `starred = $3`, in.Starred); ok {
		borgo.JSON(w, http.StatusOK, StarToggle{Starred: in.Starred})
	}
}

//borgo:route POST /api/w/{workspace}/channels/{channel}/notify
func notifyChannel(w http.ResponseWriter, r *http.Request) {
	in, err := borgo.Bind[NotifyLevel](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if in.Level != "all" && in.Level != "mentions" && in.Level != "nothing" {
		failField(w, http.StatusBadRequest, "level", `one of "all", "mentions" or "nothing"`)
		return
	}
	// muted is kept true to its old meaning for whatever still reads it
	if _, ok := roomSetting(w, r, `notify = $3, muted = ($3 <> 'all')`, in.Level); ok {
		borgo.JSON(w, http.StatusOK, NotifyLevel{Level: in.Level})
	}
}

// quietAmong is who of these people is not to be rung now: until a time
// they set, or inside the hours they set, read on the clock of the zone
// they said they live in.
func quietAmong(ctx context.Context, ids []int64) map[int64]bool {
	out := map[int64]bool{}
	if len(ids) == 0 {
		return out
	}
	rows, err := db.DB.QueryContext(ctx,
		`select id from (
		   select id, dnd_from, dnd_to, dnd_until,
		          (extract(hour from now() at time zone coalesce(nullif(timezone, ''), 'UTC')) * 60
		           + extract(minute from now() at time zone coalesce(nullif(timezone, ''), 'UTC')))::int as minute
		     from users where id = any($1)) u
		  where dnd_until > now()
		     or (dnd_from is not null and dnd_to is not null and dnd_from <> dnd_to and
		         case when dnd_from < dnd_to then minute >= dnd_from and minute < dnd_to
		              else minute >= dnd_from or minute < dnd_to end)`, ids)
	if err != nil {
		borgo.LogContext(ctx).Error("quiet among", "err", err)
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			out[id] = true
		}
	}
	return out
}

type Quiet struct {
	// an IANA name, "Europe/Rome"; "" is UTC
	Timezone string `json:"timezone"`
	// "22:00" and "07:30", both or neither: not rung between them, every day
	From string `json:"from"`
	To   string `json:"to"`
	// not rung until then, whatever the hours say
	Until *time.Time `json:"until"`
}

var clockRe = regexp.MustCompile(`^([01][0-9]|2[0-3]):([0-5][0-9])$`)

func minuteOf(clock string) (*int, bool) {
	if clock == "" {
		return nil, true
	}
	m := clockRe.FindStringSubmatch(clock)
	if m == nil {
		return nil, false
	}
	h, _ := strconv.Atoi(m[1])
	mm, _ := strconv.Atoi(m[2])
	n := h*60 + mm
	return &n, true
}

func clockOf(minute sql.NullInt16) string {
	if !minute.Valid {
		return ""
	}
	return strconv.Itoa(int(minute.Int16)/60 + 100)[1:] + ":" + strconv.Itoa(int(minute.Int16)%60 + 100)[1:]
}

//borgo:route PUT /api/profile/quiet
func setQuiet(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	if !throttleUser(w, me.UserID, "profile", 60, time.Hour, "that is a lot of changes") {
		return
	}
	in, err := borgo.Bind[Quiet](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	from, okFrom := minuteOf(in.From)
	to, okTo := minuteOf(in.To)
	if !okFrom || !okTo || (from == nil) != (to == nil) {
		failField(w, http.StatusBadRequest, "from", "two times of day as 22:00 and 07:30, or neither")
		return
	}
	in.Timezone = strings.TrimSpace(in.Timezone)
	if len(in.Timezone) > 64 {
		failField(w, http.StatusBadRequest, "timezone", "that is not a time zone")
		return
	}
	if in.Timezone != "" {
		// asked of the database, which is who will read the clock by it
		var known bool
		if err := db.DB.QueryRowContext(r.Context(),
			`select exists (select 1 from pg_timezone_names where name = $1)`, in.Timezone).Scan(&known); err != nil || !known {
			failField(w, http.StatusBadRequest, "timezone", "that is not a time zone: one is written like Europe/Rome")
			return
		}
	}
	if in.Until != nil && (in.Until.Before(time.Now()) || in.Until.After(time.Now().Add(laterHorizon))) {
		in.Until = nil
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`update users set timezone = $1, dnd_from = $2, dnd_to = $3, dnd_until = $4 where id = $5`,
		in.Timezone, from, to, in.Until, me.UserID); err != nil {
		fail(w, http.StatusInternalServerError, "could not save that")
		return
	}
	profileChanged(r, me.UserID)
	borgo.JSON(w, http.StatusOK, in)
}

// ---------------------------------------------------------------------------
// a name for several people

type UserGroup struct {
	ID      int64   `json:"id"`
	Handle  string  `json:"handle"`
	Name    string  `json:"name"`
	UserIDs []int64 `json:"userIds"`
}

type GroupForm struct {
	Handle  string  `json:"handle"`
	Name    string  `json:"name"`
	UserIDs []int64 `json:"userIds"`
}

const maxGroups = 100

var handleRe = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{1,30}$`)

func groupsFor(ctx context.Context, workspaceID int64) ([]UserGroup, error) {
	rows, err := db.DB.QueryContext(ctx,
		`select g.id, g.handle, g.name, coalesce(string_agg(gm.user_id::text, ',' order by gm.user_id), '')
		   from user_groups g
		   left join user_group_members gm on gm.group_id = g.id
		    and exists (select 1 from memberships m where m.workspace_id = g.workspace_id and m.user_id = gm.user_id)
		  where g.workspace_id = $1 group by g.id order by g.handle`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []UserGroup{}
	for rows.Next() {
		var g UserGroup
		var raw string
		if err := rows.Scan(&g.ID, &g.Handle, &g.Name, &raw); err != nil {
			return nil, err
		}
		g.UserIDs = []int64{}
		for _, part := range strings.Split(raw, ",") {
			if id, err := strconv.ParseInt(part, 10, 64); err == nil {
				g.UserIDs = append(g.UserIDs, id)
			}
		}
		out = append(out, g)
	}
	return out, rows.Err()
}

// groupsSeenBy is the groups as somebody who sees only these people sees
// them: each with those of its people, and none that has nobody of them
func groupsSeenBy(groups []UserGroup, people []Person) []UserGroup {
	seen := make(map[int64]bool, len(people))
	for _, p := range people {
		seen[p.ID] = true
	}
	out := []UserGroup{}
	for _, g := range groups {
		var ids []int64
		for _, id := range g.UserIDs {
			if seen[id] {
				ids = append(ids, id)
			}
		}
		if len(ids) > 0 {
			g.UserIDs = ids
			out = append(out, g)
		}
	}
	return out
}

// groupMentioned is who a message calls through a group's name, among the
// people in the room: a group is a way to name them, not a way in
func groupMentioned(ctx context.Context, workspaceID int64, body string, readers map[int64]string) map[int64]bool {
	out := map[int64]bool{}
	if !strings.Contains(body, "@") {
		return out
	}
	groups, err := groupsFor(ctx, workspaceID)
	if err != nil || len(groups) == 0 {
		return out
	}
	byHandle := map[string][]int64{}
	for _, g := range groups {
		byHandle[g.Handle] = g.UserIDs
	}
	for _, match := range mentionRe.FindAllStringSubmatch(strings.ToLower(body), -1) {
		name := match[1]
		for name != "" {
			if ids, ok := byHandle[name]; ok {
				for _, id := range ids {
					if _, reads := readers[id]; reads {
						out[id] = true
					}
				}
				break
			}
			trimmed := strings.TrimRight(name, "._-")
			if trimmed == name {
				break
			}
			name = trimmed
		}
	}
	return out
}

func readGroup(w http.ResponseWriter, r *http.Request, m Membership, needHandle bool) (GroupForm, bool) {
	in, err := borgo.Bind[GroupForm](r)
	if err != nil {
		borgo.BindError(w, err)
		return in, false
	}
	in.Handle, in.Name = strings.ToLower(strings.TrimSpace(in.Handle)), strings.TrimSpace(in.Name)
	if needHandle {
		if !handleRe.MatchString(in.Handle) || in.Handle == "channel" || in.Handle == "here" {
			failField(w, http.StatusBadRequest, "handle", "a handle is 2 to 31 of a-z, 0-9, dot, dash and underscore, as it is typed after @")
			return in, false
		}
		// a handle somebody already answers to would call one person by another name
		var taken bool
		if err := db.DB.QueryRowContext(r.Context(),
			`select exists (select 1 from users u join memberships mem on mem.user_id = u.id
			                 where mem.workspace_id = $1 and u.username = $2)`, m.WorkspaceID, in.Handle).Scan(&taken); err != nil || taken {
			failField(w, http.StatusConflict, "handle", "somebody here has that username")
			return in, false
		}
	}
	if in.Name == "" || utf8.RuneCountInString(in.Name) > 60 {
		failField(w, http.StatusBadRequest, "name", "a name is required, up to 60 characters")
		return in, false
	}
	if len(in.UserIDs) > 500 {
		failField(w, http.StatusBadRequest, "userIds", "that is a workspace, not a group")
		return in, false
	}
	sort.Slice(in.UserIDs, func(i, j int) bool { return in.UserIDs[i] < in.UserIDs[j] })
	return in, true
}

// only people of the workspace are put in a group; the rest are left out
// without a word, as an id from elsewhere is nobody here
func setGroupMembers(ctx context.Context, tx *sql.Tx, groupID, workspaceID int64, ids []int64) error {
	if _, err := tx.ExecContext(ctx, `delete from user_group_members where group_id = $1`, groupID); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx,
		`insert into user_group_members (group_id, user_id)
		 select $1, m.user_id from memberships m where m.workspace_id = $2 and m.user_id = any($3)`, groupID, workspaceID, ids)
	return err
}

//borgo:route POST /api/w/{workspace}/groups
func createGroup(w http.ResponseWriter, r *http.Request) {
	me, m, ok := requireTo(w, r, access.ManageGroups)
	if !ok {
		return
	}
	in, ok := readGroup(w, r, m, true)
	if !ok {
		return
	}
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not make the group")
		return
	}
	defer tx.Rollback()
	var id int64
	err = tx.QueryRowContext(r.Context(),
		`insert into user_groups (workspace_id, handle, name, created_by)
		 select $1, $2, $3, $4 where (select count(*) from user_groups where workspace_id = $1) < $5
		 on conflict (workspace_id, handle) do nothing returning id`, m.WorkspaceID, in.Handle, in.Name, me.UserID, maxGroups).Scan(&id)
	if err == sql.ErrNoRows {
		failField(w, http.StatusConflict, "handle", "there is a group by that handle already, or a hundred groups")
		return
	}
	if err == nil {
		err = setGroupMembers(r.Context(), tx, id, m.WorkspaceID, in.UserIDs)
	}
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, "could not make the group")
		return
	}
	workspaceChanged(m.WorkspaceID, r.PathValue("workspace"))
	noted(r, m.WorkspaceID, "group-made", "@"+in.Handle+" of "+strconv.Itoa(len(in.UserIDs)))
	borgo.JSON(w, http.StatusCreated, UserGroup{ID: id, Handle: in.Handle, Name: in.Name, UserIDs: in.UserIDs})
}

// keptBySCIM refuses a change by hand to a group the identity provider
// keeps over SCIM: its members are the provider's word, which rules read
// to name admins and to take them back. An admin who could add somebody to
// it would name an admin by the back door (attack round A4). True having
// answered.
func keptBySCIM(w http.ResponseWriter, r *http.Request, groupID int64) bool {
	var kept bool
	if err := db.DB.QueryRowContext(r.Context(), `select exists (select 1 from scim_groups where group_id = $1)`, groupID).Scan(&kept); err != nil {
		fail(w, http.StatusInternalServerError, "could not change the group")
		return true
	}
	if kept {
		fail(w, http.StatusConflict, "the identity provider keeps this group: change it there")
	}
	return kept
}

//borgo:route PUT /api/w/{workspace}/groups/{id}
func changeGroup(w http.ResponseWriter, r *http.Request) {
	_, m, ok := requireTo(w, r, access.ManageGroups)
	if !ok {
		return
	}
	in, ok := readGroup(w, r, m, false)
	if !ok {
		return
	}
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if keptBySCIM(w, r, id) {
		return
	}
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not change the group")
		return
	}
	defer tx.Rollback()
	var handle string
	err = tx.QueryRowContext(r.Context(),
		`update user_groups set name = $1 where id = $2 and workspace_id = $3 returning handle`, in.Name, id, m.WorkspaceID).Scan(&handle)
	if err == sql.ErrNoRows {
		fail(w, http.StatusNotFound, "no such group")
		return
	}
	if err == nil {
		err = setGroupMembers(r.Context(), tx, id, m.WorkspaceID, in.UserIDs)
	}
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, "could not change the group")
		return
	}
	workspaceChanged(m.WorkspaceID, r.PathValue("workspace"))
	noted(r, m.WorkspaceID, "group-changed", "@"+handle+" of "+strconv.Itoa(len(in.UserIDs)))
	borgo.JSON(w, http.StatusOK, UserGroup{ID: id, Handle: handle, Name: in.Name, UserIDs: in.UserIDs})
}

//borgo:route DELETE /api/w/{workspace}/groups/{id}
func removeGroup(w http.ResponseWriter, r *http.Request) {
	_, m, ok := requireTo(w, r, access.ManageGroups)
	if !ok {
		return
	}
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if keptBySCIM(w, r, id) {
		return
	}
	res, err := db.DB.ExecContext(r.Context(), `delete from user_groups where id = $1 and workspace_id = $2`, id, m.WorkspaceID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not remove the group")
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		fail(w, http.StatusNotFound, "no such group")
		return
	}
	workspaceChanged(m.WorkspaceID, r.PathValue("workspace"))
	noted(r, m.WorkspaceID, "group-removed", "group "+r.PathValue("id"))
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}
