package api

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/LuigiDavideMicca/borgo"
	"io"
	"regexp"
	"strconv"
	"strings"
	"time"

	"piazza/archive"
	"piazza/db"
	"piazza/sealed"
	"piazza/storage"
)

// What an owner's export holds, and what it does not.
//
// Every room of the workspace, public and private, open and archived, with
// everybody who was let into it; every message still there, with its
// answers, its reactions, what it said before each edit, its poll and its
// files, the files themselves included; the people, those who are away and
// those who left included, each with the address their account has, which
// is how an import finds them again; the groups, the workspace's emoji, and
// what its owner decided. A private room the owner is not in is in it: the
// export is the workspace, for whoever is answerable for it, and taking one
// is written in the security log. What the identity provider decided is in
// it too (exportDirectory), and never a SCIM token.
//
// Conversations face to face, and between a few people, are not in it, nor
// their files: they belong to the people in them, who each take their own
// in their account's export. The owner of a workspace is not one of them.

// an upload's key: what names a file on disk, and nothing else does
var uploadKeyRe = regexp.MustCompile(`^[a-f0-9]{32}$`)

func personRef(id int64) string { return "u" + strconv.FormatInt(id, 10) }
func roomRef(id int64) string   { return "r" + strconv.FormatInt(id, 10) }

// writeWorkspaceArchive writes the export to w as it reads it, telling
// progress how far it is when it is given one.
func writeWorkspaceArchive(ctx context.Context, w io.Writer, workspaceID int64, progress func(TransferProgress)) error {
	out := archive.NewWriter(w)
	m := archive.Manifest{ExportedAt: time.Now().UTC(), Permissions: map[string]string{},
		People: []archive.Person{}, Groups: []archive.Group{}, Emoji: []archive.Emoji{}, Rooms: []archive.Room{}}
	var retention, dmDays, fileDays, voiceDays sql.NullInt64
	if err := db.DB.QueryRowContext(ctx,
		`select name, slug, retention_days, retention_dm_days, retention_file_days, retention_voice_days from workspaces where id = $1`, workspaceID).
		Scan(&m.Name, &m.Address, &retention, &dmDays, &fileDays, &voiceDays); err != nil {
		return err
	}
	m.RetentionDays = int(retention.Int64)
	m.RetentionDMDays, m.RetentionFileDays, m.RetentionVoiceDays = intOrNil(dmDays), intOrNil(fileDays), intOrNil(voiceDays)
	if err := eachRow(ctx, `select permission, level from workspace_permissions where workspace_id = $1`, []any{workspaceID}, func(rows *sql.Rows) error {
		var p, l string
		if err := rows.Scan(&p, &l); err != nil {
			return err
		}
		m.Permissions[p] = l
		return nil
	}); err != nil {
		return err
	}

	// the people: who is in, who is away, and who wrote, reacted or voted
	// in a room and is in it no longer
	known := map[int64]bool{}
	const who = `u.id, case when u.placeholder then u.claim_email when u.bot_of is not null then '' else u.email end,
	             u.username, u.display_name, u.bio, u.timezone, u.bot_of is not null`
	person := func(rows *sql.Rows, extra ...any) (archive.Person, error) {
		var p archive.Person
		var id int64
		err := rows.Scan(append([]any{&id, &p.Email, &p.Username, &p.DisplayName, &p.Bio, &p.Timezone, &p.Bot}, extra...)...)
		p.Ref = personRef(id)
		known[id] = true
		return p, err
	}
	if err := eachRow(ctx, `select `+who+`, m.role, m.until from memberships m join users u on u.id = m.user_id
	                        where m.workspace_id = $1 order by u.id`, []any{workspaceID}, func(rows *sql.Rows) error {
		var role string
		var until *time.Time
		p, err := person(rows, &role, &until)
		p.Role, p.Until = role, until
		if until != nil && !until.After(time.Now()) {
			p.Away = "expired"
		}
		m.People = append(m.People, p)
		return err
	}); err != nil {
		return err
	}
	if err := eachRow(ctx, `select `+who+`, a.role, a.until, a.why from memberships_away a join users u on u.id = a.user_id
	                        where a.workspace_id = $1 order by u.id`, []any{workspaceID}, func(rows *sql.Rows) error {
		var role, why string
		var until *time.Time
		p, err := person(rows, &role, &until, &why)
		p.Role, p.Until, p.Away = role, until, why
		m.People = append(m.People, p)
		return err
	}); err != nil {
		return err
	}
	if err := eachRow(ctx, `select `+who+` from users u where u.id in (
	        select msg.user_id from messages msg join channels c on c.id = msg.channel_id
	         where c.workspace_id = $1 and c.kind <> 'dm' and msg.deleted_at is null
	        union select r.user_id from reactions r join messages msg on msg.id = r.message_id join channels c on c.id = msg.channel_id
	         where c.workspace_id = $1 and c.kind <> 'dm' and msg.deleted_at is null
	        union select v.user_id from poll_votes v join poll_options o on o.id = v.option_id join messages msg on msg.id = o.message_id
	          join channels c on c.id = msg.channel_id where c.workspace_id = $1 and c.kind <> 'dm')
	      and not exists (select 1 from memberships x where x.workspace_id = $1 and x.user_id = u.id)
	      and not exists (select 1 from memberships_away x where x.workspace_id = $1 and x.user_id = u.id)
	    order by u.id`, []any{workspaceID}, func(rows *sql.Rows) error {
		p, err := person(rows)
		p.Role, p.Away = "member", "left"
		m.People = append(m.People, p)
		return err
	}); err != nil {
		return err
	}
	ref := func(id sql.NullInt64) string {
		if id.Valid && known[id.Int64] {
			return personRef(id.Int64)
		}
		return ""
	}

	groupAt := map[int64]int{}
	if err := eachRow(ctx, `select id, handle, name from user_groups where workspace_id = $1 order by id`, []any{workspaceID}, func(rows *sql.Rows) error {
		var id int64
		g := archive.Group{Members: []string{}}
		if err := rows.Scan(&id, &g.Handle, &g.Name); err != nil {
			return err
		}
		groupAt[id] = len(m.Groups)
		m.Groups = append(m.Groups, g)
		return nil
	}); err != nil {
		return err
	}
	if err := eachRow(ctx, `select gm.group_id, gm.user_id from user_group_members gm join user_groups g on g.id = gm.group_id
	                        where g.workspace_id = $1 order by gm.user_id`, []any{workspaceID}, func(rows *sql.Rows) error {
		var group int64
		var user sql.NullInt64
		if err := rows.Scan(&group, &user); err != nil {
			return err
		}
		if r := ref(user); r != "" {
			m.Groups[groupAt[group]].Members = append(m.Groups[groupAt[group]].Members, r)
		}
		return nil
	}); err != nil {
		return err
	}

	emojiKeys := map[string]string{}
	if err := eachRow(ctx, `select name, key from custom_emoji where workspace_id = $1 order by name`, []any{workspaceID}, func(rows *sql.Rows) error {
		var name, key string
		if err := rows.Scan(&name, &key); err != nil {
			return err
		}
		emojiKeys[name] = key
		m.Emoji = append(m.Emoji, archive.Emoji{Name: name, File: "emoji/" + name})
		return nil
	}); err != nil {
		return err
	}

	var err error
	var roomIDs []int64
	if err := eachRow(ctx, `select c.id, c.name, c.slug, c.kind, c.topic, c.archived_at is not null, c.posting, c.calling,
	                               c.is_default, c.created_by, c.created_at, c.retention_days
	                          from channels c where c.workspace_id = $1 and c.kind <> 'dm' order by c.id`, []any{workspaceID}, func(rows *sql.Rows) error {
		var id int64
		var by, keep sql.NullInt64
		r := archive.Room{}
		if err := rows.Scan(&id, &r.Name, &r.Address, &r.Kind, &r.Topic, &r.Archived, &r.Posting, &r.Calling, &r.Default, &by, &r.CreatedAt, &keep); err != nil {
			return err
		}
		r.RetentionDays = intOrNil(keep)
		r.Ref, r.CreatedBy = roomRef(id), ref(by)
		r.Messages = archive.RoomEntry(r.Ref)
		roomIDs = append(roomIDs, id)
		m.Rooms = append(m.Rooms, r)
		return nil
	}); err != nil {
		return err
	}
	for i, id := range roomIDs {
		if err := eachRow(ctx, `select user_id from channel_members where channel_id = $1 order by user_id`, []any{id}, func(rows *sql.Rows) error {
			var user sql.NullInt64
			if err := rows.Scan(&user); err != nil {
				return err
			}
			if r := ref(user); r != "" {
				m.Rooms[i].Members = append(m.Rooms[i].Members, r)
			}
			return nil
		}); err != nil {
			return err
		}
	}
	for i, id := range roomIDs {
		// the links at its top: a message's by its ref, which is its id here
		if err := eachRow(ctx, `select l.title, l.url, coalesce(l.message_id, 0) from room_links l
		                        left join messages msg on msg.id = l.message_id
		                        where l.channel_id = $1 and (l.message_id is null or msg.deleted_at is null) order by l.position`, []any{id}, func(rows *sql.Rows) error {
			var l archive.RoomLink
			if err := rows.Scan(&l.Title, &l.URL, &l.Message); err != nil {
				return err
			}
			m.Rooms[i].Links = append(m.Rooms[i].Links, l)
			return nil
		}); err != nil {
			return err
		}
		if err := eachRow(ctx, `select user_id from channel_moderators where channel_id = $1 order by user_id`, []any{id}, func(rows *sql.Rows) error {
			var user sql.NullInt64
			if err := rows.Scan(&user); err != nil {
				return err
			}
			if r := ref(user); r != "" {
				m.Rooms[i].Moderators = append(m.Rooms[i].Moderators, r)
			}
			return nil
		}); err != nil {
			return err
		}
	}
	if m.Directory, err = exportDirectory(ctx, workspaceID, ref); err != nil {
		return err
	}
	if m.Roles, err = exportRoles(ctx, workspaceID, ref); err != nil {
		return err
	}
	if err := out.Manifest(&m); err != nil {
		return err
	}

	// the rooms, a message at a time
	var p TransferProgress
	p.Rooms = len(roomIDs)
	tell := func() {
		if progress != nil {
			progress(p)
		}
	}
	tell()
	for i, id := range roomIDs {
		if err := out.Room(&m.Rooms[i]); err != nil {
			return err
		}
		if err := eachRow(ctx, exportMessages, []any{id}, func(rows *sql.Rows) error {
			var msg archive.Message
			var author, pinnedBy sql.NullInt64
			var replyTo, root sql.NullInt64
			var fwdAuthor, fwdBody, fwdRoom string
			var files, reactions, edits []byte
			var poll sql.NullString
			if err := rows.Scan(&msg.Ref, &author, &msg.Body, &msg.At, &msg.EditedAt, &replyTo, &root, &msg.AlsoInRoom,
				&msg.Pinned, &pinnedBy, &fwdAuthor, &fwdBody, &fwdRoom, &files, &reactions, &edits, &poll); err != nil {
				return err
			}
			msg.Author, msg.PinnedBy = ref(author), ref(pinnedBy)
			msg.ReplyTo, msg.ThreadRoot = replyTo.Int64, root.Int64
			if fwdAuthor != "" || fwdBody != "" {
				msg.Forward = &archive.Forward{Author: fwdAuthor, Body: fwdBody, Room: fwdRoom}
			}
			if err := json.Unmarshal(files, &msg.Files); err != nil {
				return err
			}
			var said []struct {
				Emoji string `json:"emoji"`
				User  int64  `json:"user"`
			}
			if err := json.Unmarshal(reactions, &said); err != nil {
				return err
			}
			for _, s := range said {
				r := ref(sql.NullInt64{Int64: s.User, Valid: true})
				if r == "" {
					continue
				}
				if n := len(msg.Reactions); n > 0 && msg.Reactions[n-1].Emoji == s.Emoji {
					msg.Reactions[n-1].People = append(msg.Reactions[n-1].People, r)
				} else {
					msg.Reactions = append(msg.Reactions, archive.Reaction{Emoji: s.Emoji, People: []string{r}})
				}
			}
			if err := json.Unmarshal(edits, &msg.Edits); err != nil {
				return err
			}
			if poll.Valid {
				var raw struct {
					Multiple bool `json:"multiple"`
					Closed   bool `json:"closed"`
					Options  []struct {
						Label string  `json:"label"`
						Votes []int64 `json:"votes"`
					} `json:"options"`
				}
				if err := json.Unmarshal([]byte(poll.String), &raw); err != nil {
					return err
				}
				msg.Poll = &archive.Poll{Multiple: raw.Multiple, Closed: raw.Closed, Options: []archive.Option{}}
				for _, o := range raw.Options {
					opt := archive.Option{Label: o.Label}
					for _, v := range o.Votes {
						if r := ref(sql.NullInt64{Int64: v, Valid: true}); r != "" {
							opt.Votes = append(opt.Votes, r)
						}
					}
					msg.Poll.Options = append(msg.Poll.Options, opt)
				}
			}
			if err := out.Message(&msg); err != nil {
				return err
			}
			if p.Messages++; p.Messages%2000 == 0 {
				tell()
			}
			return nil
		}); err != nil {
			return err
		}
		p.RoomsDone = i + 1
		tell()
	}

	// the files, as they are on disk: one that is missing there is missing
	// from the archive too, and its message still names it
	if err := eachRow(ctx, `select a.id from attachments a join messages msg on msg.id = a.message_id
	                         join channels c on c.id = msg.channel_id
	                        where c.workspace_id = $1 and c.kind <> 'dm' and msg.deleted_at is null order by a.id`, []any{workspaceID}, func(rows *sql.Rows) error {
		var key string
		if err := rows.Scan(&key); err != nil {
			return err
		}
		if !uploadKeyRe.MatchString(key) {
			return nil
		}
		f, err := openFile(ctx, uploads, key)
		if errors.Is(err, storage.ErrNotFound) {
			return nil
		}
		if unreadable(err) {
			// one file nobody can read does not stop the archive: it is
			// left out, counted for the owner and named in the log (I8 of
			// the attack round: a member's upload stopped every export)
			p.Unreadable++
			borgo.LogContext(ctx).Error(fmt.Sprintf("export of workspace %d: file %s left out", workspaceID, key), "err", err)
			return nil
		}
		if err != nil {
			return fmt.Errorf("file %s: %w", key, err)
		}
		defer f.Close()
		if err := out.Entry(archive.FileEntry(key), f); err != nil {
			return fmt.Errorf("file %s: %w", key, err)
		}
		if p.Files++; p.Files%200 == 0 {
			tell()
		}
		return nil
	}); err != nil {
		return err
	}
	for name, key := range emojiKeys {
		if !uploadKeyRe.MatchString(key) {
			continue
		}
		f, err := openFile(ctx, emojiFiles, key)
		if errors.Is(err, storage.ErrNotFound) {
			continue
		}
		if unreadable(err) {
			p.Unreadable++
			borgo.LogContext(ctx).Error(fmt.Sprintf("export of workspace %d: emoji %s left out", workspaceID, name), "err", err)
			continue
		}
		if err != nil {
			return fmt.Errorf("emoji %s: %w", name, err)
		}
		err = out.Entry("emoji/"+name, f)
		f.Close()
		if err != nil {
			return err
		}
	}
	if err := writeHolds(ctx, out, workspaceID, ref); err != nil {
		return err
	}
	tell()
	return out.Close()
}

// exportDirectory is what the identity provider decided in a workspace, for
// its export: nil where it decided nothing. People are named by their refs
// in the archive, rooms by theirs, groups by their handles; a rule's room
// that is gone, or a person the export does not name, is left out. The
// SCIM tokens are counted, never written: neither a token nor its hash
// leaves the server it opens.
func exportDirectory(ctx context.Context, workspaceID int64, ref func(sql.NullInt64) string) (*archive.Directory, error) {
	d := archive.Directory{Rules: []archive.DirectoryRule{}, Granted: []archive.DirectoryGrant{}, Rooms: []archive.DirectoryRoom{},
		People: []archive.SCIMPerson{}, Groups: []archive.SCIMGroup{}}
	if err := db.DB.QueryRowContext(ctx,
		`select directory_decides, (select count(*) from scim_tokens where workspace_id = w.id) from workspaces w where id = $1`, workspaceID).
		Scan(&d.Decides, &d.Tokens); err != nil {
		return nil, err
	}
	if err := eachRow(ctx,
		`select r.group_name, coalesce(r.role, ''), r.created_by,
		        coalesce((select array_to_string(array_agg(c.id order by c.id), ',') from channels c
		                   where c.id = any(r.rooms) and c.workspace_id = r.workspace_id and c.kind <> 'dm'), ''),
		        coalesce((select json_agg(wr.name order by wr.id) from workspace_roles wr
		                   where wr.id = any(r.custom_roles) and wr.workspace_id = r.workspace_id), '[]')::text
		   from directory_rules r where r.workspace_id = $1 order by r.id`, []any{workspaceID}, func(rows *sql.Rows) error {
			var rule archive.DirectoryRule
			var by sql.NullInt64
			var rooms, roles string
			if err := rows.Scan(&rule.Group, &rule.Role, &by, &rooms, &roles); err != nil {
				return err
			}
			if err := json.Unmarshal([]byte(roles), &rule.Roles); err != nil {
				return err
			}
			rule.CreatedBy, rule.Rooms = ref(by), []string{}
			for _, id := range idsOf(rooms) {
				rule.Rooms = append(rule.Rooms, roomRef(id))
			}
			d.Rules = append(d.Rules, rule)
			return nil
		}); err != nil {
		return nil, err
	}
	if err := eachRow(ctx, `select user_id, role from directory_roles where workspace_id = $1 order by user_id`, []any{workspaceID}, func(rows *sql.Rows) error {
		var g archive.DirectoryGrant
		var user sql.NullInt64
		if err := rows.Scan(&user, &g.Role); err != nil {
			return err
		}
		if g.Person = ref(user); g.Person != "" {
			d.Granted = append(d.Granted, g)
		}
		return nil
	}); err != nil {
		return nil, err
	}
	if err := eachRow(ctx,
		`select d.channel_id, d.user_id from directory_rooms d join channels c on c.id = d.channel_id
		  where c.workspace_id = $1 and c.kind <> 'dm' order by d.channel_id, d.user_id`, []any{workspaceID}, func(rows *sql.Rows) error {
			var room int64
			var user sql.NullInt64
			if err := rows.Scan(&room, &user); err != nil {
				return err
			}
			if p := ref(user); p != "" {
				d.Rooms = append(d.Rooms, archive.DirectoryRoom{Room: roomRef(room), Person: p})
			}
			return nil
		}); err != nil {
		return nil, err
	}
	if err := eachRow(ctx,
		`select id, user_id, external_id, user_name, email, given_name, family_name, display_name, active, made
		   from scim_users where workspace_id = $1 order by id`, []any{workspaceID}, func(rows *sql.Rows) error {
			var p archive.SCIMPerson
			var user sql.NullInt64
			if err := rows.Scan(&p.ID, &user, &p.ExternalID, &p.UserName, &p.Email, &p.GivenName, &p.FamilyName, &p.DisplayName, &p.Active, &p.Made); err != nil {
				return err
			}
			if p.Person = ref(user); p.Person != "" {
				d.People = append(d.People, p)
			}
			return nil
		}); err != nil {
		return nil, err
	}
	if err := eachRow(ctx,
		`select s.id, g.handle, s.external_id, s.display_name from scim_groups s join user_groups g on g.id = s.group_id
		  where s.workspace_id = $1 order by s.id`, []any{workspaceID}, func(rows *sql.Rows) error {
			var g archive.SCIMGroup
			if err := rows.Scan(&g.ID, &g.Group, &g.ExternalID, &g.DisplayName); err != nil {
				return err
			}
			d.Groups = append(d.Groups, g)
			return nil
		}); err != nil {
		return nil, err
	}
	if !d.Decides && d.Tokens == 0 && len(d.Rules) == 0 && len(d.Granted) == 0 && len(d.Rooms) == 0 && len(d.People) == 0 && len(d.Groups) == 0 {
		return nil, nil
	}
	return &d, nil
}

// writeHolds adds what the legal holds of a workspace are and were, and
// what was deleted by hand while one stood: the words in holds.json, the
// files under held/. Conversations between people are in no export, and
// what was kept of one is not in this one either.
func writeHolds(ctx context.Context, out *archive.Writer, workspaceID int64, ref func(sql.NullInt64) string) error {
	h := archive.Holds{Holds: []archive.Hold{}, Kept: []archive.HeldMessage{}}
	if err := eachRow(ctx,
		`select kind, channel_id, user_id, name, reason, set_by_name, set_at, released_at, released_by_name
		   from legal_holds where workspace_id = $1 order by id`, []any{workspaceID}, func(rows *sql.Rows) error {
			var hold archive.Hold
			var room, person sql.NullInt64
			if err := rows.Scan(&hold.Kind, &room, &person, &hold.Name, &hold.Reason, &hold.SetBy, &hold.SetAt, &hold.ReleasedAt, &hold.ReleasedBy); err != nil {
				return err
			}
			if room.Valid {
				hold.Ref = roomRef(room.Int64)
			} else {
				hold.Ref = ref(person)
			}
			h.Holds = append(h.Holds, hold)
			return nil
		}); err != nil {
		return err
	}
	if len(h.Holds) == 0 {
		return nil
	}
	var keys []string
	if err := eachRow(ctx,
		`select k.message_id, k.channel_id, k.user_id, k.body, k.said_at, k.deleted_at, k.deleted_by_name,
		        coalesce((select json_agg(json_strip_nulls(json_build_object('ref', f.id, 'name', f.filename, 'mime', f.mime, 'bytes', f.bytes, 'voiceMs', f.voice_ms)) order by f.id)
		                    from held_files f where f.message_id = k.message_id), '[]')
		   from held_messages k join channels c on c.id = k.channel_id
		  where k.workspace_id = $1 and c.kind <> 'dm' order by k.message_id`, []any{workspaceID}, func(rows *sql.Rows) error {
			var k archive.HeldMessage
			var room int64
			var author sql.NullInt64
			var files []byte
			if err := rows.Scan(&k.Ref, &room, &author, &k.Body, &k.At, &k.DeletedAt, &k.DeletedBy, &files); err != nil {
				return err
			}
			k.Room, k.Author = roomRef(room), ref(author)
			if err := json.Unmarshal(files, &k.Files); err != nil {
				return err
			}
			for _, f := range k.Files {
				keys = append(keys, f.Ref)
			}
			h.Kept = append(h.Kept, k)
			return nil
		}); err != nil {
		return err
	}
	raw, err := json.MarshalIndent(h, "", "  ")
	if err != nil {
		return err
	}
	if err := out.Entry(archive.HoldsName, bytes.NewReader(raw)); err != nil {
		return err
	}
	for _, key := range keys {
		if !uploadKeyRe.MatchString(key) {
			continue
		}
		f, err := openFile(ctx, uploads, key)
		if errors.Is(err, storage.ErrNotFound) {
			continue
		}
		if unreadable(err) {
			borgo.LogContext(ctx).Error(fmt.Sprintf("export of workspace %d: held file %s left out", workspaceID, key), "err", err)
			continue
		}
		if err != nil {
			return fmt.Errorf("held file %s: %w", key, err)
		}
		err = out.Entry(archive.HeldEntry(key), f)
		f.Close()
		if err != nil {
			return fmt.Errorf("held file %s: %w", key, err)
		}
	}
	return nil
}

// a room's messages, each with what hangs from it, as json the writer reads
const exportMessages = `
select m.id, m.user_id, m.body, m.created_at, m.edited_at, m.reply_to, m.thread_root, m.also_in_room,
       m.pinned_at is not null, m.pinned_by, m.fwd_author, m.fwd_body, m.fwd_room,
       coalesce((select json_agg(json_strip_nulls(json_build_object('ref', a.id, 'name', a.filename, 'mime', a.mime, 'bytes', a.bytes, 'voiceMs', a.voice_ms, 'wave', a.wave)) order by a.created_at, a.id)
                   from attachments a where a.message_id = m.id), '[]'),
       coalesce((select json_agg(json_build_object('emoji', r.emoji, 'user', r.user_id) order by r.emoji, r.created_at)
                   from reactions r where r.message_id = m.id), '[]'),
       coalesce((select json_agg(json_build_object('body', e.body, 'at', e.replaced_at) order by e.id)
                   from message_edits e where e.message_id = m.id), '[]'),
       (select json_build_object('multiple', p.multiple, 'closed', p.closed_at is not null,
               'options', coalesce((select json_agg(json_build_object('label', o.label,
                           'votes', coalesce((select json_agg(v.user_id order by v.user_id) from poll_votes v where v.option_id = o.id), '[]'))
                           order by o.position) from poll_options o where o.message_id = p.message_id), '[]'))
          from polls p where p.message_id = m.id)::text
  from messages m
 where m.channel_id = $1 and m.deleted_at is null
 order by m.id`

// eachRow runs a query and hands each of its rows to fn
func eachRow(ctx context.Context, query string, args []any, fn func(*sql.Rows) error) error {
	rows, err := db.DB.QueryContext(ctx, query, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		if err := fn(rows); err != nil {
			return err
		}
	}
	return rows.Err()
}

// unreadable is a file that is there and cannot be read here: sealed under a
// key this server does not have, refused by the key it names, cut short - or
// uploaded before 0.9 with first bytes that look sealed (storage.ErrLooksSealed)
func unreadable(err error) bool {
	return errors.Is(err, sealed.ErrUnknownKey) || errors.Is(err, sealed.ErrRefused) || errors.Is(err, sealed.ErrFileCut)
}

// exportRoles is the roles a workspace named for itself, each with whoever
// holds it among the people the export names
func exportRoles(ctx context.Context, workspaceID int64, ref func(sql.NullInt64) string) ([]archive.CustomRole, error) {
	var out []archive.CustomRole
	at := map[int64]int{}
	if err := eachRow(ctx, `select id, name, array_to_string(capabilities, ',') from workspace_roles where workspace_id = $1 order by id`,
		[]any{workspaceID}, func(rows *sql.Rows) error {
			var id int64
			var role archive.CustomRole
			var caps string
			if err := rows.Scan(&id, &role.Name, &caps); err != nil {
				return err
			}
			role.Capabilities = orderedCapabilities(strings.Split(caps, ","))
			at[id] = len(out)
			out = append(out, role)
			return nil
		}); err != nil {
		return nil, err
	}
	err := eachRow(ctx, `select role_id, user_id, source from member_roles where workspace_id = $1 order by role_id, user_id`,
		[]any{workspaceID}, func(rows *sql.Rows) error {
			var role int64
			var user sql.NullInt64
			var source string
			if err := rows.Scan(&role, &user, &source); err != nil {
				return err
			}
			i, ok := at[role]
			if r := ref(user); ok && r != "" {
				h := archive.RoleHolder{Person: r}
				if source == "directory" {
					h.Source = source
				}
				out[i].People = append(out[i].People, h)
			}
			return nil
		})
	return out, err
}
