// Package directory says what an identity provider's word means for one
// person in one workspace: whether they are let in, kept, or put away, with
// which role, and in which rooms. No database and no request: api/directory.go
// reads the facts and asks here, at a sign-in through the provider, when the
// provider speaks SCIM, and when the workspace's rules change.
//
// The provider speaks in two ways. At a sign-in its token says which groups
// somebody is in (OIDC_GROUPS_CLAIM). Over SCIM it says who is in the
// workspace at all, whether they are active, and which of its groups they
// are in. A workspace's rules turn groups into a role and rooms.
package directory

import (
	"slices"
	"strings"
)

// The roles, as memberships.role spells them.
const (
	Guest  = "guest"
	Member = "member"
	Admin  = "admin"
	Owner  = "owner"
)

var rank = map[string]int{Guest: 0, Member: 1, Admin: 2, Owner: 3}

// Rule is one of a workspace's: the people of a group hold Role here ("" for
// a rule that only opens rooms to whoever is already in) and are let into
// Rooms.
type Rule struct {
	Group string
	Role  string
	Rooms []int64
	// rooms the rule names and no longer opens: deleted, archived, made
	// private or out of reach of the hand that wrote it since it was saved.
	// Nobody new is let into them, and nobody the rule let in before is
	// taken out of them for it: a room the directory gave stays given until
	// no rule names it at all
	Stale []int64
}

// Facts is what is true of one person and one workspace before the word is
// applied.
type Facts struct {
	// the role held in the workspace now, "" for none
	Role string
	// why they are away from it, "" when they are not: "deactivated" (by an
	// admin), "expired" (a guest's last day), "unclaimed", or "directory"
	Away string
	// the role they held when they were put away, "" when they are not
	AwayRole string
	// an invite to this workspace waits for their address, which they have
	// confirmed: the workspace asked for them, as it does over SCIM
	Invited bool
	// they have signed in through the provider
	Linked bool
	// the groups the provider's last sign-in said, and whether it said any:
	// a provider that sends no groups claim has said nothing
	ProviderGroups []string
	ProviderKnown  bool
	// the provider has them in this workspace over SCIM, and whether active
	SCIM       bool
	SCIMActive bool
	SCIMGroups []string
	// the owner's word that the provider decides who is in
	Decides bool
	Rules   []Rule
	// owners of the workspace other than this person
	OtherOwners int
	// the role a rule last gave them here, "" for none: a role the
	// directory gave it may take back, and only that one
	Granted string
}

// What becomes of the person.
type Move string

const (
	// nothing about whether they are in changes
	Stay Move = "stay"
	// let in, as a new member
	Join Move = "join"
	// brought back from where the directory had put them
	Back Move = "back"
	// put away, as a deactivated member is
	Leave Move = "leave"
)

// Decision is the word, applied.
type Decision struct {
	Move Move
	// the role to hold once in: "" leaves the role as it is (a member, for
	// somebody new)
	Role string
	// the rooms the rules open to them, and whether the rooms are the
	// directory's to settle at all: they are not when nothing is known of
	// the person's groups
	Rooms       []int64
	SettleRooms bool
	// rooms a matching rule still names but no longer opens: what the
	// directory let them into before is kept, and no more
	Kept []int64
	// why, in a few fixed words, for the security log
	Why string
	// the role a rule gives them, to be remembered as the directory's; and
	// whether an admin's role the directory gave is taken back
	Ruled    string
	Reverted bool
}

// Groups is every group the provider says the person is in.
func (f Facts) Groups() []string {
	var out []string
	if f.ProviderKnown {
		out = append(out, f.ProviderGroups...)
	}
	if f.SCIM {
		out = append(out, f.SCIMGroups...)
	}
	return out
}

// Known says whether the provider has said anything of this person that a
// rule may read.
func (f Facts) Known() bool { return f.ProviderKnown || f.SCIM }

// Matching is the rules that name a group the person is in. Groups are
// compared without case: a provider writes a name as its admin typed it,
// and an id the same way every time.
func Matching(rules []Rule, groups []string) []Rule {
	in := map[string]bool{}
	for _, g := range groups {
		in[strings.ToLower(strings.TrimSpace(g))] = true
	}
	var out []Rule
	for _, r := range rules {
		if in[strings.ToLower(strings.TrimSpace(r.Group))] {
			out = append(out, r)
		}
	}
	return out
}

// Highest is the highest role of the rules, "" for none.
func Highest(rules []Rule) string {
	best := ""
	for _, r := range rules {
		if r.Role != "" && (best == "" || rank[r.Role] > rank[best]) {
			best = r.Role
		}
	}
	return best
}

// Decide is what the provider's word means for this person here.
//
// SCIM says who is in: somebody it holds inactive is put away, somebody it
// holds active is in. A rule with a role lets in whoever is in its group.
// Past those, where the owner said the provider decides, somebody it knows
// and no rule lets in is put away. An admin's own decision stands against
// the directory both ways: somebody an admin deactivated is not brought
// back by it, and somebody a guest's last day put away neither. An owner's
// role is never the directory's to change - nor after the directory put
// them away and brought them back -, and the last owner is never put away:
// a workspace keeps one, as everywhere else. An admin an owner named by
// hand is not lowered by a rule either: only a role a rule gave, a rule
// takes back, and a rule an admin writes does not undo an owner's word.
//
// A rule lets in only somebody the workspace already holds or asked for:
// inside, put away by the directory, held over its own SCIM, or invited at
// a confirmed address. On a server where anybody opens a workspace, a
// provider's group is not a way for a stranger's workspace to pull the
// provider's people in (attack round A8).
func Decide(f Facts) Decision {
	matched := Matching(f.Rules, f.Groups())
	role := Highest(matched)
	var rooms, kept []int64
	for _, r := range matched {
		for _, id := range r.Rooms {
			if !slices.Contains(rooms, id) {
				rooms = append(rooms, id)
			}
		}
		for _, id := range r.Stale {
			if !slices.Contains(kept, id) {
				kept = append(kept, id)
			}
		}
	}
	slices.Sort(rooms)
	slices.Sort(kept)

	var d Decision
	switch {
	case f.SCIM && !f.SCIMActive:
		d = Decision{Move: Leave, Why: "inactive in the directory"}
	case role != "":
		d = Decision{Move: Join, Role: role, Why: "in a group of a rule"}
	case f.SCIM:
		d = Decision{Move: Join, Why: "in the directory"}
	case f.Decides && f.Known() && f.Linked:
		d = Decision{Move: Leave, Why: "in no group of a rule"}
	default:
		d = Decision{Move: Stay}
	}

	d.Ruled = role
	// an admin a rule made, in no group of such a rule any more, is a member
	// again. Only that way: a guest a rule made does not become a member by
	// leaving the group that made them a guest
	if role == "" && d.Move != Leave && f.Known() && f.Granted == Admin && (f.Role == Admin || (f.Role == "" && f.Away == "directory")) {
		d.Role, d.Reverted = Member, true
	}

	inside := f.Role != ""
	// the role held now, or held when the directory put them away
	held := f.Role
	if !inside && f.Away == "directory" {
		held = f.AwayRole
	}
	switch d.Move {
	case Join:
		switch {
		case inside:
			d.Move = Stay
		case f.Away == "directory":
			d.Move = Back
		case f.Away != "":
			// an admin's decision, or a guest's day: theirs stands
			return Decision{Move: Stay, Why: "away by an admin's decision"}
		case !f.SCIM && !f.Invited:
			// a stranger to this workspace: its rules are not theirs
			return Decision{Move: Stay, Why: "not of this workspace"}
		}
	case Leave:
		if !inside {
			return Decision{Move: Stay}
		}
		if f.Role == Owner && f.OtherOwners == 0 {
			// the last owner stays, with what they hold
			return Decision{Move: Stay, Why: "the last owner"}
		}
	}
	if held == Owner {
		d.Role = ""
	}
	if held == Admin && f.Granted != Admin && d.Role != "" && rank[d.Role] < rank[Admin] {
		d.Role = ""
	}
	if d.Role == f.Role {
		d.Role = ""
	}
	// the rooms are settled for whoever ends up inside, and only when the
	// provider has said which groups they are in
	if d.Move != Leave && (inside || d.Move == Join || d.Move == Back) && f.Known() {
		d.Rooms, d.Kept, d.SettleRooms = rooms, kept, true
	}
	return d
}
