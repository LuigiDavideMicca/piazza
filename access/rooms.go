package access

import (
	"regexp"
	"strings"
)

// Two questions are asked of a person and a room, and they are not the
// same one.
//
// May they read it? A public room is read by every member who is not a
// guest; a private room, a conversation, and any room for a guest, by
// whoever has a row in channel_members.
//
// Are they in it? In a private room and a conversation, and for a guest
// anywhere, that is the same row. In a public room a member is in it until
// they leave: it is on their list, it counts what they have not read, it
// rings for them. Whoever left can still read it, find it, and walk back in.
//
// Every list of messages - search, files, what was kept, a thread, an
// export - asks the first. Whatever tells a person something happened in a
// room asks the second.

// MayRead: row is whether the person has a row in channel_members there.
func MayRead(kind, role string, row bool) bool {
	if _, known := rank[role]; !known {
		return false
	}
	return (kind == "public" && role != Guest) || row
}

// In: left is whether the person has a row in channel_left there, which
// means something only where a public room is read without a key.
func In(kind, role string, row, left bool) bool {
	if !MayRead(kind, role, row) {
		return false
	}
	if kind == "public" && role != Guest {
		return !left
	}
	return row
}

// The same two rules as SQL, for a query over "channels c" joined to the
// person's "memberships mem" and left-joined to their "channel_members cm".
const (
	ReadableSQL = `((c.kind = 'public' and mem.role <> 'guest') or cm.user_id is not null)`

	InSQL = `(case when c.kind = 'public' and mem.role <> 'guest'
	               then not exists (select 1 from channel_left gone
	                                 where gone.channel_id = c.id and gone.user_id = mem.user_id)
	               else cm.user_id is not null end)`
)

// InviteStandsSQL is MayInviteAs and the Invite permission together, asked
// of an invite already written: for "invites i" and its writer's
// "memberships o". A member's invite stands only while the workspace lets
// members invite, or while they hold a role of the workspace's own that
// invites (Decide).
const InviteStandsSQL = `(o.role = 'owner'
	or (o.role = 'admin' and i.role <> 'admin')
	or (o.role = 'member' and i.role in ('member', 'guest') and (exists (
	      select 1 from workspace_permissions wp
	       where wp.workspace_id = i.workspace_id and wp.permission = 'invite' and wp.level = 'members')
	   or exists (
	      select 1 from member_roles mr join workspace_roles wr on wr.id = mr.role_id
	       where mr.workspace_id = i.workspace_id and mr.user_id = o.user_id and 'invite' = any(wr.capabilities)))))`

// The one room nobody is outside of: it is not left, not closed, and a
// newcomer is always in it.
const Commons = "general"

// MentionRe finds what a message names with an @.
var MentionRe = regexp.MustCompile(`(?:^|[^a-z0-9._@-])@([a-z0-9][a-z0-9._-]{1,30})`)

// Calls reports whether a message calls the whole room: @channel for
// everybody in it, @here for whoever of them is around. A person who
// carries one of the two words as a username keeps it: the name is theirs
// before it is a call.
func Calls(body string, taken map[string]bool) (everyone, here bool) {
	for _, match := range MentionRe.FindAllStringSubmatch(strings.ToLower(body), -1) {
		switch name := strings.TrimRight(match[1], "._-"); {
		case name == "channel" && !taken[name]:
			everyone = true
		case name == "here" && !taken[name]:
			here = true
		}
	}
	return everyone, here
}
