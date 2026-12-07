package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/lang"
)

// What a workspace weighs and holds, for whoever keeps it in order
type Usage struct {
	StorageBytes int64 `json:"storageBytes"`
	// 0 when this instance sets no limit
	StorageMax int64 `json:"storageMax"`
	Members    int   `json:"members"`
	MaxMembers int   `json:"maxMembers"`
	Rooms      int   `json:"rooms"`
	Messages   int   `json:"messages"`
	Files      int   `json:"files"`
}

//borgo:route GET /api/w/{workspace}/usage
func workspaceUsage(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleAdmin)
	if !ok {
		return
	}
	u := Usage{StorageMax: instance.maxStorageBytes, MaxMembers: instance.maxMembers}
	err := db.DB.QueryRowContext(r.Context(),
		`select (select count(*) from memberships where workspace_id = $1),
		        (select count(*) from channels where workspace_id = $1 and kind <> 'dm'),
		        (select count(*) from messages msg join channels c on c.id = msg.channel_id
		          where c.workspace_id = $1 and msg.deleted_at is null),
		        (select count(*) from attachments a join channels c on c.id = a.channel_id where c.workspace_id = $1),
		        (select coalesce(sum(a.bytes), 0) from attachments a join channels c on c.id = a.channel_id where c.workspace_id = $1)`,
		m.WorkspaceID).Scan(&u.Members, &u.Rooms, &u.Messages, &u.Files, &u.StorageBytes)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the workspace")
		return
	}
	borgo.JSON(w, http.StatusOK, u)
}

// The rows go in one statement, by the schema's own cascades; the bytes go
// after, because a file with no row is litter and a row with no file is a
// broken message. Everyone inside is told, and their page walks them out.
func deleteWorkspace(ctx context.Context, workspaceID int64) error {
	swept, err := dropWorkspace(ctx, db.DB, workspaceID)
	if err != nil {
		return err
	}
	swept()
	// whoever was in it is still holding its topics
	recheckTopic(topicOf("workspace:", workspaceID))
	return nil
}

type querier interface {
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

// dropWorkspace deletes the rows through q, and hands back what is left to
// do once they are really gone: inside a transaction, after its commit.
func dropWorkspace(ctx context.Context, q querier, workspaceID int64) (func(), error) {
	var files []string
	rows, err := q.QueryContext(ctx,
		`select a.id from attachments a join channels c on c.id = a.channel_id where c.workspace_id = $1`, workspaceID)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			files = append(files, id)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	var people []int64
	members, err := q.QueryContext(ctx, `select user_id from memberships where workspace_id = $1`, workspaceID)
	if err != nil {
		return nil, err
	}
	for members.Next() {
		var id int64
		if members.Scan(&id) == nil {
			people = append(people, id)
		}
	}
	members.Close()

	var slug string
	if err := q.QueryRowContext(ctx, `delete from workspaces where id = $1 returning slug`, workspaceID).Scan(&slug); err != nil {
		return nil, err
	}
	return func() {
		for _, id := range files {
			if err := uploads.Remove(id); err != nil {
				log.Printf("remove attachment %s: %v", id, err)
			}
		}
		for _, id := range people {
			presence.leave(workspaceID, id)
			userChanged(id, slug)
		}
		revalidateStats()
	}, nil
}

type WorkspaceDeletion struct {
	// the workspace's address, typed out: a click is not enough to close a
	// place other people talk in
	Confirm string `json:"confirm"`
}

//borgo:route DELETE /api/w/{workspace}
func removeWorkspace(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	in, err := borgo.Bind[WorkspaceDeletion](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if strings.ToLower(strings.TrimSpace(in.Confirm)) != r.PathValue("workspace") {
		failField(w, http.StatusBadRequest, "confirm", lang.Say("type the workspace's address to confirm: {address}", "address", r.PathValue("workspace")))
		return
	}
	const broke = "could not delete the workspace"
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer tx.Rollback()
	// closing a workspace is the last thing an owner does with it: decided
	// under the lock that role changes take, by the role held there. An owner
	// demoted while this request was on its way closes nothing, and a
	// workspace somebody else just closed is not there to close
	if lockRoles(r.Context(), tx, m.WorkspaceID) != nil {
		fail(w, http.StatusNotFound, "no such workspace")
		return
	}
	if role, err := roleUnderLock(r.Context(), tx, m.WorkspaceID, m.UserID); err != nil || !role.atLeast(RoleOwner) {
		fail(w, http.StatusForbidden, "your role in this workspace does not allow that")
		return
	}
	swept, err := dropWorkspace(r.Context(), tx, m.WorkspaceID)
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		log.Printf("delete workspace: %v", err)
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	swept()
	audit(r, Event{Kind: "workspace.closed", Workspace: m.WorkspaceID, Target: "/w/" + r.PathValue("workspace")})
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

type exportedRoomMessage struct {
	ID        int64      `json:"id"`
	Author    string     `json:"author"`
	Username  string     `json:"username"`
	Body      string     `json:"body"`
	CreatedAt time.Time  `json:"createdAt"`
	EditedAt  *time.Time `json:"editedAt,omitempty"`
	ReplyTo   *int64     `json:"replyTo,omitempty"`
	// on an answer: the message its thread hangs under, and whether it was
	// said in the room as well
	ThreadRoot  *int64   `json:"threadRoot,omitempty"`
	AlsoInRoom  bool     `json:"alsoInRoom,omitempty"`
	Pinned      bool     `json:"pinned,omitempty"`
	Attachments []string `json:"attachments,omitempty"`
}

type exportedRoom struct {
	Name     string                `json:"name"`
	Address  string                `json:"address"`
	Kind     string                `json:"kind"`
	Topic    string                `json:"topic"`
	Archived bool                  `json:"archived"`
	Messages []exportedRoomMessage `json:"messages"`
}

type workspaceExport struct {
	ExportedAt time.Time      `json:"exportedAt"`
	Name       string         `json:"name"`
	Address    string         `json:"address"`
	Members    []Person       `json:"members"`
	Rooms      []exportedRoom `json:"rooms"`
}

// A workspace's rooms as one file: the public ones, and the private ones the
// owner asking is in. Conversations face to face belong to the two people in
// them and are in each one's own export, never in the owner's.
//
//borgo:route GET /api/w/{workspace}/export
func exportWorkspace(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "export", 6, time.Hour, "that is a lot of exports") {
		return
	}
	const broke = "could not gather the workspace"
	audit(r, Event{Kind: "export.workspace", Workspace: m.WorkspaceID})
	out := workspaceExport{ExportedAt: time.Now().UTC(), Address: r.PathValue("workspace"), Rooms: []exportedRoom{}}
	if err := db.DB.QueryRowContext(r.Context(), `select name from workspaces where id = $1`, m.WorkspaceID).Scan(&out.Name); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	var err error
	if out.Members, err = peopleFor(r.Context(), m); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	rooms, err := db.DB.QueryContext(r.Context(),
		`select c.id, c.name, c.slug, c.kind, c.topic, c.archived_at is not null from channels c
		  where c.workspace_id = $1
		    and (c.kind = 'public' or (c.kind = 'private' and exists (
		          select 1 from channel_members cm where cm.channel_id = c.id and cm.user_id = $2)))
		  order by c.name`, m.WorkspaceID, me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	var ids []int64
	at := map[int64]int{}
	for rooms.Next() {
		var id int64
		room := exportedRoom{Messages: []exportedRoomMessage{}}
		if err := rooms.Scan(&id, &room.Name, &room.Address, &room.Kind, &room.Topic, &room.Archived); err != nil {
			rooms.Close()
			fail(w, http.StatusInternalServerError, broke)
			return
		}
		at[id] = len(out.Rooms)
		ids = append(ids, id)
		out.Rooms = append(out.Rooms, room)
	}
	rooms.Close()
	// Written as it is read, a room at a time and a message at a time: held
	// whole in memory first, a workspace of a few years was a few hundred
	// megabytes of this process for as long as the download took.
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="piazza-`+out.Address+`.json"`)
	w.Header().Set("Cache-Control", "no-store")
	head, err := json.Marshal(struct {
		ExportedAt time.Time `json:"exportedAt"`
		Name       string    `json:"name"`
		Address    string    `json:"address"`
		Members    []Person  `json:"members"`
	}{out.ExportedAt, out.Name, out.Address, out.Members})
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	// from here the answer has begun: what fails is logged, and the file
	// ends where it broke - not valid json, which is how its reader knows
	w.Write(head[:len(head)-1])
	io.WriteString(w, `,"rooms":[`)
	for i, room := range out.Rooms {
		if i > 0 {
			io.WriteString(w, ",")
		}
		meta, _ := json.Marshal(struct {
			Name     string `json:"name"`
			Address  string `json:"address"`
			Kind     string `json:"kind"`
			Topic    string `json:"topic"`
			Archived bool   `json:"archived"`
		}{room.Name, room.Address, room.Kind, room.Topic, room.Archived})
		w.Write(meta[:len(meta)-1])
		io.WriteString(w, `,"messages":[`)
		said, err := db.DB.QueryContext(r.Context(),
			`select m.id, coalesce(u.display_name, 'deleted user'), coalesce(u.username, 'deleted'), m.body,
			        m.created_at, m.edited_at, m.reply_to, m.thread_root, m.also_in_room, m.pinned_at is not null,
			        coalesce((select string_agg(a.filename, chr(10) order by a.created_at) from attachments a where a.message_id = m.id), '')
			   from messages m left join users u on u.id = m.user_id
			  where m.channel_id = $1 and m.deleted_at is null order by m.id`, ids[i])
		if err != nil {
			log.Printf("export workspace: %v", err)
			return
		}
		first := true
		for said.Next() {
			var msg exportedRoomMessage
			var files string
			if err := said.Scan(&msg.ID, &msg.Author, &msg.Username, &msg.Body, &msg.CreatedAt, &msg.EditedAt,
				&msg.ReplyTo, &msg.ThreadRoot, &msg.AlsoInRoom, &msg.Pinned, &files); err != nil {
				said.Close()
				log.Printf("export workspace: %v", err)
				return
			}
			if files != "" {
				msg.Attachments = strings.Split(files, "\n")
			}
			line, err := json.Marshal(msg)
			if err != nil {
				said.Close()
				return
			}
			if !first {
				io.WriteString(w, ",")
			}
			first = false
			if _, err := w.Write(line); err != nil {
				// whoever was downloading has gone
				said.Close()
				return
			}
		}
		if err := said.Err(); err != nil {
			said.Close()
			log.Printf("export workspace: %v", err)
			return
		}
		said.Close()
		io.WriteString(w, "]}")
		if f, ok := w.(http.Flusher); ok {
			f.Flush()
		}
	}
	io.WriteString(w, "]}\n")
}

type MuteToggle struct {
	Muted bool `json:"muted"`
}

// a muted room keeps counting and stops ringing. The row is the same one
// that remembers what was read: a member of a public room may have none yet
//
//borgo:route POST /api/w/{workspace}/channels/{channel}/mute
func muteChannel(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	in, err := borgo.Bind[MuteToggle](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`insert into channel_members (channel_id, user_id, last_read_at, muted, notify)
		 values ($1, $2, now(), $3, case when $3 then 'mentions' else 'all' end)
		 on conflict (channel_id, user_id) do update set muted = $3, notify = case when $3 then 'mentions' else 'all' end`, c.ID, me.UserID, in.Muted); err != nil {
		fail(w, http.StatusInternalServerError, "could not change that")
		return
	}
	userChanged(me.UserID, r.PathValue("workspace"))
	c.Muted = in.Muted
	borgo.JSON(w, http.StatusOK, c)
}
