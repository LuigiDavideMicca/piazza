package api

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/access"
	"piazza/db"
)

// Sections of one person's sidebar, in one workspace: named by them, put in
// their order, folded or open, with the rooms and conversations they moved
// into each. Read and written by that person alone; every change is said on
// their own topic, so each of their tabs and devices draws it again.

const (
	maxSections       = 50
	maxSectionNameLen = 40
)

type SidebarSection struct {
	ID        int64  `json:"id"`
	Name      string `json:"name"`
	Collapsed bool   `json:"collapsed"`
	// the rooms in it, in order: only those this person is in now
	Rooms []int64 `json:"rooms"`
}

type SectionList struct {
	Sections []SidebarSection `json:"sections"`
}

type NewSection struct {
	Name string `json:"name"`
}

type SectionPatch struct {
	Name      *string `json:"name"`
	Collapsed *bool   `json:"collapsed"`
}

type SectionOrder struct {
	// every section of this person's, in the order wanted; any left out
	// keeps its place after them
	Order []int64 `json:"order"`
}

type RoomPlacement struct {
	// 0 takes the room out of every section
	Section int64 `json:"section"`
	// the room of the section it goes before; 0 puts it at the end
	Before int64 `json:"before"`
}

// sectionsFor is this person's sections, with the rooms of each kept to
// those in shown: a room they lost, or left, is in no section of theirs
func sectionsFor(ctx context.Context, m Membership, shown []Channel) ([]SidebarSection, error) {
	in := make(map[int64]bool, len(shown))
	for _, c := range shown {
		in[c.ID] = true
	}
	rows, err := db.DB.QueryContext(ctx,
		`select s.id, s.name, s.collapsed, r.channel_id
		   from sidebar_sections s
		   left join sidebar_rooms r on r.section_id = s.id and r.user_id = s.user_id
		  where s.workspace_id = $1 and s.user_id = $2
		  order by s.position, s.id, r.position, r.channel_id`, m.WorkspaceID, m.UserID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SidebarSection{}
	for rows.Next() {
		var s SidebarSection
		var room sql.NullInt64
		if err := rows.Scan(&s.ID, &s.Name, &s.Collapsed, &room); err != nil {
			return nil, err
		}
		if len(out) == 0 || out[len(out)-1].ID != s.ID {
			s.Rooms = []int64{}
			out = append(out, s)
		}
		if room.Valid && in[room.Int64] {
			last := &out[len(out)-1]
			last.Rooms = append(last.Rooms, room.Int64)
		}
	}
	return out, rows.Err()
}

func sectionName(raw string) (string, string) {
	// a NUL never comes here: borgo.Bind refuses it
	name := strings.Join(strings.Fields(raw), " ")
	if name == "" || utf8.RuneCountInString(name) > maxSectionNameLen {
		return "", "a section's name is 1 to 40 characters"
	}
	return name, ""
}

// a section name already taken by this person, in any case
func takenName(err error) bool {
	return err != nil && strings.Contains(err.Error(), "sidebar_sections_name")
}

func sectionsChanged(r *http.Request, me Me) {
	userChanged(me.UserID, r.PathValue("workspace"))
}

//borgo:route GET /api/w/{workspace}/sections
func listSections(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	shown, err := channelsFor(r.Context(), m)
	var out SectionList
	if err == nil {
		out.Sections, err = sectionsFor(r.Context(), m, shown)
	}
	if err != nil {
		borgo.Log(r).Error("sections", "err", err)
		fail(w, http.StatusInternalServerError, "could not read your sections")
		return
	}
	borgo.JSON(w, http.StatusOK, out)
}

//borgo:route POST /api/w/{workspace}/sections
func createSection(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "sections", 120, time.Minute, "slow down a little") {
		return
	}
	in, err := borgo.Bind[NewSection](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	name, why := sectionName(in.Name)
	if why != "" {
		failField(w, http.StatusBadRequest, "name", why)
		return
	}
	// counted where the row is written: the fiftieth is the last
	s := SidebarSection{Name: name, Rooms: []int64{}}
	err = db.DB.QueryRowContext(r.Context(),
		`insert into sidebar_sections (workspace_id, user_id, name, position)
		 select $1, $2, $3, coalesce(max(position), -1) + 1 from sidebar_sections where workspace_id = $1 and user_id = $2
		 having count(*) < $4
		 returning id`, m.WorkspaceID, me.UserID, name, maxSections).Scan(&s.ID)
	if errors.Is(err, sql.ErrNoRows) {
		fail(w, http.StatusConflict, "up to 50 sections in a workspace")
		return
	}
	if takenName(err) {
		failField(w, http.StatusConflict, "name", "you have a section by that name already")
		return
	}
	if err != nil {
		borgo.Log(r).Error("create section", "err", err)
		fail(w, http.StatusInternalServerError, "could not change that")
		return
	}
	sectionsChanged(r, me)
	borgo.JSON(w, http.StatusCreated, s)
}

// the section the url names, if it is this person's in this workspace
func ownSection(w http.ResponseWriter, r *http.Request) (Me, Membership, int64, bool) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return Me{}, Membership{}, 0, false
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	var mine bool
	if err == nil {
		err = db.DB.QueryRowContext(r.Context(),
			`select exists (select 1 from sidebar_sections where id = $1 and workspace_id = $2 and user_id = $3)`,
			id, m.WorkspaceID, me.UserID).Scan(&mine)
	}
	if err != nil || !mine {
		fail(w, http.StatusNotFound, "no such section")
		return Me{}, Membership{}, 0, false
	}
	if !throttleUser(w, me.UserID, "sections", 120, time.Minute, "slow down a little") {
		return Me{}, Membership{}, 0, false
	}
	return me, m, id, true
}

//borgo:route PATCH /api/w/{workspace}/sections/{id}
func patchSection(w http.ResponseWriter, r *http.Request) {
	me, _, id, ok := ownSection(w, r)
	if !ok {
		return
	}
	in, err := borgo.Bind[SectionPatch](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if in.Name != nil {
		name, why := sectionName(*in.Name)
		if why != "" {
			failField(w, http.StatusBadRequest, "name", why)
			return
		}
		_, err = db.DB.ExecContext(r.Context(), `update sidebar_sections set name = $2 where id = $1`, id, name)
		if takenName(err) {
			failField(w, http.StatusConflict, "name", "you have a section by that name already")
			return
		}
	}
	if err == nil && in.Collapsed != nil {
		_, err = db.DB.ExecContext(r.Context(), `update sidebar_sections set collapsed = $2 where id = $1`, id, *in.Collapsed)
	}
	if err != nil {
		borgo.Log(r).Error("patch section", "err", err)
		fail(w, http.StatusInternalServerError, "could not change that")
		return
	}
	sectionsChanged(r, me)
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// the section goes; its rooms go back where they were before it
//
//borgo:route DELETE /api/w/{workspace}/sections/{id}
func deleteSection(w http.ResponseWriter, r *http.Request) {
	me, _, id, ok := ownSection(w, r)
	if !ok {
		return
	}
	if _, err := db.DB.ExecContext(r.Context(), `delete from sidebar_sections where id = $1 and user_id = $2`, id, me.UserID); err != nil {
		fail(w, http.StatusInternalServerError, "could not change that")
		return
	}
	sectionsChanged(r, me)
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

//borgo:route PUT /api/w/{workspace}/sections
func orderSections(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "sections", 120, time.Minute, "slow down a little") {
		return
	}
	in, err := borgo.Bind[SectionOrder](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	// an id named twice keeps its first place
	seen := make(map[int64]bool, len(in.Order))
	in.Order = slices.DeleteFunc(in.Order, func(id int64) bool {
		if seen[id] {
			return true
		}
		seen[id] = true
		return false
	})
	if len(in.Order) > maxSections {
		failField(w, http.StatusBadRequest, "order", "up to 50 sections in a workspace")
		return
	}
	// what was named first comes first; what was not named keeps its order
	// after them. Only this person's sections are touched, whatever ids came
	_, err = db.DB.ExecContext(r.Context(),
		`with wanted as (select id, ord from unnest($3::bigint[]) with ordinality as o(id, ord)),
		      placed as (
		        select s.id, row_number() over (order by w.ord nulls last, s.position, s.id) - 1 as at
		          from sidebar_sections s left join wanted w on w.id = s.id
		         where s.workspace_id = $1 and s.user_id = $2)
		 update sidebar_sections s set position = placed.at from placed where placed.id = s.id`,
		m.WorkspaceID, me.UserID, in.Order)
	if err != nil {
		borgo.Log(r).Error("order sections", "err", err)
		fail(w, http.StatusInternalServerError, "could not change that")
		return
	}
	sectionsChanged(r, me)
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// A room moved into a section of this person's, before one of its rooms or
// at its end; or out of every section. Asked of a room they may read, as
// every room route is.
//
//borgo:route PUT /api/w/{workspace}/channels/{channel}/section
func placeRoom(w http.ResponseWriter, r *http.Request) {
	me, m, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "sections", 120, time.Minute, "slow down a little") {
		return
	}
	in, err := borgo.Bind[RoomPlacement](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if err := place(r.Context(), m, c.ID, in); errors.Is(err, sql.ErrNoRows) {
		failField(w, http.StatusNotFound, "section", "no such section")
		return
	} else if err != nil {
		borgo.Log(r).Error("place room", "err", err)
		fail(w, http.StatusInternalServerError, "could not change that")
		return
	}
	sectionsChanged(r, me)
	borgo.JSON(w, http.StatusOK, in)
}

func place(ctx context.Context, m Membership, channelID int64, in RoomPlacement) error {
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `delete from sidebar_rooms where user_id = $1 and channel_id = $2`, m.UserID, channelID); err != nil {
		return err
	}
	if in.Section != 0 {
		// the section is this person's, in this workspace; taken under a lock,
		// so that two moves into it at once number its rooms one after the other
		var id int64
		if err := tx.QueryRowContext(ctx,
			`select id from sidebar_sections where id = $1 and workspace_id = $2 and user_id = $3 for update`,
			in.Section, m.WorkspaceID, m.UserID).Scan(&id); err != nil {
			return err
		}
		rows, err := tx.QueryContext(ctx,
			`select channel_id from sidebar_rooms where section_id = $1 and user_id = $2 order by position, channel_id`, in.Section, m.UserID)
		if err != nil {
			return err
		}
		var order []int64
		for rows.Next() {
			var room int64
			if err := rows.Scan(&room); err != nil {
				rows.Close()
				return err
			}
			order = append(order, room)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		order = insertBefore(order, channelID, in.Before)
		if _, err := tx.ExecContext(ctx,
			`insert into sidebar_rooms (user_id, channel_id, section_id, position)
			 select $1, o.id, $2, o.ord - 1 from unnest($3::bigint[]) with ordinality as o(id, ord)
			 on conflict (user_id, channel_id) do update set section_id = excluded.section_id, position = excluded.position`,
			m.UserID, in.Section, order); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// insertBefore puts room in order before the room named, or at the end
// when that is 0 or not in it
func insertBefore(order []int64, room, before int64) []int64 {
	out := make([]int64, 0, len(order)+1)
	placed := false
	for _, id := range order {
		if id == room {
			continue
		}
		if id == before && !placed {
			out = append(out, room)
			placed = true
		}
		out = append(out, id)
	}
	if !placed {
		out = append(out, room)
	}
	return out
}

// ---------------------------------------------------------------------------
// what a person keeps of a room, let go of with the room

// lostSQL is whether the person of row x (x.user_id) can no longer read
// the room x.channel_id: not a member of its workspace - present or away
// for now, who comes back to what they had - or not let into the room.
const lostSQL = `not exists (
	select 1 from channels c
	  join (select workspace_id, user_id, role from memberships
	        union all select workspace_id, user_id, role from memberships_away) mem
	    on mem.workspace_id = c.workspace_id and mem.user_id = x.user_id
	  left join channel_members cm on cm.channel_id = c.id and cm.user_id = x.user_id
	 where c.id = x.channel_id and ` + access.ReadableSQL + `)`

// forgetLost lets go of what these people kept of rooms they can no longer
// read - where a room sat in their sidebar, what they had half written in
// it - and of the sections of workspaces they are no longer in. Called
// whenever access is taken from somebody (recheckSockets); with no one
// named, by the hourly sweep, for everybody.
func forgetLost(ctx context.Context, users ...int64) {
	who, all := `x.user_id = any($1)`, len(users) == 0
	if all {
		who = `$1::bigint[] is null`
		users = nil
	}
	for _, q := range []string{
		`delete from sidebar_rooms x where ` + who + ` and ` + lostSQL,
		`delete from drafts x where ` + who + ` and ` + lostSQL,
		`delete from sidebar_sections x where ` + who + ` and not exists (
		   select 1 from memberships m where m.workspace_id = x.workspace_id and m.user_id = x.user_id
		   union all
		   select 1 from memberships_away a where a.workspace_id = x.workspace_id and a.user_id = x.user_id)`,
	} {
		if _, err := db.DB.ExecContext(ctx, q, users); err != nil {
			borgo.LogContext(ctx).Error("forget lost rooms", "err", err)
		}
	}
}
