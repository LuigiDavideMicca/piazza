// Package access holds the rules of who may do what in a workspace, as
// functions of what is known about a person and a room: no database, no
// request. api/perm.go reads the facts and asks here; the same rules are
// written once more as SQL, in rooms.go, for the questions asked of many
// rooms at once.
package access

// The four roles, as memberships.role spells them.
const (
	Guest  = "guest"
	Member = "member"
	Admin  = "admin"
	Owner  = "owner"
)

var rank = map[string]int{Guest: 0, Member: 1, Admin: 2, Owner: 3}

// What a workspace decides for itself. Everything else a role may do is
// fixed, and is asked of the role alone.
type Permission string

const (
	OpenPublicRoom  Permission = "open-public-room"
	OpenPrivateRoom Permission = "open-private-room"
	Invite          Permission = "invite"
	// @channel and @here
	CallRoom Permission = "call-room"
	Pin      Permission = "pin"
	AddEmoji Permission = "add-emoji"
)

// Who holds a permission: every member who is not a guest, or the admins
// and owners. A guest holds none of them at either level, and an owner all
// of them at both.
type Level string

const (
	Members Level = "members"
	Admins  Level = "admins"
)

// All is every permission, in the order the settings page lists them.
var All = []Permission{OpenPublicRoom, OpenPrivateRoom, Invite, CallRoom, Pin, AddEmoji}

// What a workspace did before it could choose: the level of a permission
// nobody has set.
var defaults = map[Permission]Level{
	OpenPublicRoom:  Members,
	OpenPrivateRoom: Admins,
	Invite:          Admins,
	CallRoom:        Members,
	Pin:             Members,
	AddEmoji:        Admins,
}

// Default is the level a permission has until an owner moves it; "" for a
// name that is no permission.
func Default(p Permission) Level { return defaults[p] }

func Known(p Permission) bool { _, ok := defaults[p]; return ok }

func ValidLevel(l Level) bool { return l == Members || l == Admins }

// Levels is what one workspace has set. A permission missing from it is at
// its default, and so is one set to something that is no level.
type Levels map[Permission]Level

func (l Levels) Of(p Permission) Level {
	if set, ok := l[p]; ok && ValidLevel(set) {
		return set
	}
	return defaults[p]
}

// RoomCallsAdmins is what channels.calling says in a room that keeps
// @channel and @here for the admins, whatever the workspace allows.
const RoomCallsAdmins = "admins"

// Allowed is the one place a permission is decided. roomCalling is the
// room's own setting where the permission is asked about a room, and ""
// where it is not: it can take CallRoom away from the members, never give
// it. Whatever is not known - a role, a permission - is refused.
func Allowed(role string, p Permission, levels Levels, roomCalling string) bool {
	held, ok := rank[role]
	if !ok || !Known(p) {
		return false
	}
	need := levels.Of(p)
	if p == CallRoom && roomCalling == RoomCallsAdmins {
		need = Admins
	}
	if need == Admins {
		return held >= rank[Admin]
	}
	return held >= rank[Member]
}

// Refusal is what somebody below a permission's level is told. A guest is
// told about their role, which no setting changes; a member, whose is it.
func Refusal(role string, p Permission) string {
	if rank[role] < rank[Member] {
		return "your role in this workspace does not allow that"
	}
	switch p {
	case OpenPublicRoom:
		return "in this workspace rooms are opened by its admins"
	case OpenPrivateRoom:
		return "only an admin can open a private channel"
	case Invite:
		return "in this workspace invites are written by its admins"
	case Pin:
		return "in this workspace messages are pinned by its admins"
	case AddEmoji:
		return "in this workspace emoji are added by its admins"
	case CallRoom:
		return "in this room @channel and @here are for its admins"
	}
	return "your role in this workspace does not allow that"
}

// MayInviteAs is the role somebody may write an invite for, once they may
// write invites at all: an owner for anybody but another owner, everybody
// else for a member or a guest. An admin is named by an owner, and nobody
// is invited above the hand that invites.
func MayInviteAs(role, invited string) bool {
	switch invited {
	case Member, Guest:
		return rank[role] >= rank[Member]
	case Admin:
		return role == Owner
	}
	return false
}

// Decided is the line the workspace's record keeps when an owner moves a
// permission: what is now so, in words.
func Decided(p Permission, l Level) string {
	who := "every member"
	if l == Admins {
		who = "the admins"
	}
	switch p {
	case OpenPublicRoom:
		return "public rooms are opened by " + who
	case OpenPrivateRoom:
		return "private rooms are opened by " + who
	case Invite:
		return "invites are written by " + who
	case CallRoom:
		return "@channel and @here are used by " + who
	case Pin:
		return "messages are pinned by " + who
	case AddEmoji:
		return "emoji are added by " + who
	}
	return ""
}
