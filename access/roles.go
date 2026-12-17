package access

import "slices"

// ---------------------------------------------------------------------------
// roles of a workspace's own, and the moderators of a room
//
// A role a workspace names for itself is a set of capabilities, each from
// the list below and nothing else. A capability adds to what a person's
// level gives, and only that: it never reaches an owner's action, a private
// room the person is not in, or the instance. A guest holds none, whatever
// roles they were given. Everything is decided by Decide, from Facts; the
// api reads the facts and asks.

// The capabilities a role may hold. The first five are permissions a
// workspace already sets a level for (All): held through a role, they are
// held as an admin holds them. The rest were the admins' alone.
const (
	// the integrations of the workspace: bots, incoming and outgoing hooks,
	// in the rooms the holder reads
	ManageIntegrations Permission = "manage-integrations"
	// the groups of people called by one @name (not the provider's: those
	// stay the provider's, attack round A4)
	ManageGroups Permission = "manage-groups"
	// the reports of the workspace, cut as an admin outside a room reads
	// them; a message is taken away only from a room the holder reads
	HandleReports Permission = "handle-reports"
	// a moderator of every room the holder reads
	ModerateRooms Permission = "moderate-rooms"
	// the workspace's statistics, and their export
	SeeStatistics Permission = "see-statistics"
	// the workspace's record of what was done, with the names of the private
	// rooms the holder is not in left out (attack round A13)
	ReadRecord Permission = "read-record"

	// Moderate is keeping one room in order: somebody else's message, its
	// topic and who may write and call in it, who is in it, its reports. It
	// is asked of a room, and is no capability: a role gives it through
	// ModerateRooms, an admin or an owner by their level, a room by naming
	// its moderators.
	Moderate Permission = "moderate"
)

// Capabilities is every capability a role may hold, in the order the roles
// page lists them. Calling a whole room is not one: a room that keeps
// @channel for its admins keeps it from a role too.
var Capabilities = []Permission{
	OpenPublicRoom, OpenPrivateRoom, Invite, Pin, AddEmoji,
	ManageIntegrations, ManageGroups, HandleReports, ModerateRooms, SeeStatistics, ReadRecord,
}

// IsCapability says whether a role may hold p.
func IsCapability(p Permission) bool { return slices.Contains(Capabilities, p) }

// Room is what is known of a room a question is asked about. The api asks
// only of a room the person may read (readableChannel): a room they may not
// read is no room to them, and nothing is decided about it.
type Room struct {
	Kind string
	// channels.calling
	Calling string
	// the person was named a moderator of it
	Moderator bool
}

// Facts is what is known of a person when a question is asked.
type Facts struct {
	// memberships.role
	Role   string
	Levels Levels
	// the capabilities of the roles they hold here
	Holds []Permission
	// the room the question is about, nil when it is not about one
	Room *Room
}

func (f Facts) holds(p Permission) bool {
	// a guest holds nothing a role says; neither does a role nobody knows
	return rank[f.Role] >= rank[Member] && IsCapability(p) && slices.Contains(f.Holds, p)
}

// Decide is the one place a question of who may do what is answered:
// the levels a workspace sets, a room's own setting, the roles of its own,
// a room's moderators. What is not known - a role, a permission - is
// refused.
func Decide(f Facts, p Permission) bool {
	held, ok := rank[f.Role]
	if !ok {
		return false
	}
	calling := ""
	if f.Room != nil {
		calling = f.Room.Calling
	}
	switch {
	case p == Moderate:
		// of a room only, never a conversation of two or a few
		if f.Room == nil || f.Room.Kind == "dm" || held < rank[Member] {
			return false
		}
		return held >= rank[Admin] || f.Room.Moderator || f.holds(ModerateRooms)
	case Known(p):
		if Allowed(f.Role, p, f.Levels, calling) {
			return true
		}
		// pinning is keeping a room: its moderators pin in it
		if p == Pin && f.Room != nil && Decide(f, Moderate) {
			return true
		}
		return p != CallRoom && f.holds(p)
	case IsCapability(p):
		return held >= rank[Admin] || f.holds(p)
	}
	return false
}

// MayName says whether somebody of this level may name the moderators of a
// room they read: its admins and owners. A moderator names nobody, and a
// role gives nobody that.
func MayName(role string) bool { return rank[role] >= rank[Admin] }

// MayBeModerator says whether somebody of this level may be named one: a
// member or above. A guest keeps no room for others.
func MayBeModerator(role string) bool { return rank[role] >= rank[Member] }

// MayModerate says whether a moderator who is not an admin may act on
// somebody of this level in a room: show them out of it. Never an admin or
// an owner, who keep every room; never another moderator either, which the
// api asks apart.
func MayModerate(actor, target string) bool {
	if rank[actor] >= rank[Admin] {
		return true
	}
	_, known := rank[target]
	return known && rank[target] < rank[Admin]
}
