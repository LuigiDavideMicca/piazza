package access

import "testing"

// the list a role draws from, said once more outside the code it checks:
// a capability added to it is a decision, made here too
func TestTheCapabilitiesAreTheListDocumented(t *testing.T) {
	want := []Permission{"open-public-room", "open-private-room", "invite", "pin", "add-emoji",
		"manage-integrations", "manage-groups", "handle-reports", "moderate-rooms", "see-statistics", "read-record"}
	if len(Capabilities) != len(want) {
		t.Fatalf("%d capabilities, %d documented", len(Capabilities), len(want))
	}
	for i, p := range want {
		if Capabilities[i] != p || !IsCapability(p) {
			t.Errorf("capability %d is %q, documented %q", i, Capabilities[i], p)
		}
	}
	for _, p := range []Permission{CallRoom, Moderate, "", "owner", "name-admins", "export", "delete-workspace", "security-log", "instance"} {
		if IsCapability(p) {
			t.Errorf("%q is a capability a role may hold", p)
		}
	}
}

var adminOnly = []Permission{ManageIntegrations, ManageGroups, HandleReports, ModerateRooms, SeeStatistics, ReadRecord}

func TestARoleAddsWhatItHoldsAndNothingElse(t *testing.T) {
	// every permission a workspace sets kept for the admins
	levels := Levels{}
	for _, p := range All {
		levels[p] = Admins
	}
	for _, p := range Capabilities {
		without := Facts{Role: Member, Levels: levels}
		with := Facts{Role: Member, Levels: levels, Holds: []Permission{p}}
		if Decide(without, p) {
			t.Errorf("a member holds %s without a role", p)
		}
		if !Decide(with, p) {
			t.Errorf("a member with a role that holds %s does not", p)
		}
		for _, other := range append(Capabilities, CallRoom) {
			if other != p && Decide(with, other) {
				t.Errorf("a role that holds %s gave %s", p, other)
			}
		}
	}
}

func TestAGuestHoldsNothingARoleSays(t *testing.T) {
	f := Facts{Role: Guest, Levels: Levels{}, Holds: Capabilities, Room: &Room{Kind: "public", Moderator: true}}
	for _, p := range append(append([]Permission{}, Capabilities...), Moderate, CallRoom) {
		if Decide(f, p) {
			t.Errorf("a guest with every role and named a moderator holds %s", p)
		}
	}
	if MayBeModerator(Guest) {
		t.Error("a guest may be named a moderator")
	}
}

func TestWhatIsNotKnownIsRefusedByDecide(t *testing.T) {
	for _, role := range []string{"", "OWNER", "root", "moderator"} {
		for _, p := range append(append([]Permission{}, Capabilities...), Moderate) {
			if Decide(Facts{Role: role, Holds: Capabilities, Room: &Room{Kind: "public", Moderator: true}}, p) {
				t.Errorf("a role of %q was allowed %s", role, p)
			}
		}
	}
	// a capability the list does not have, carried by a role, is nothing
	for _, p := range []Permission{"export", "name-admins", "owner", "delete-workspace"} {
		if Decide(Facts{Role: Member, Holds: []Permission{p}}, p) {
			t.Errorf("a member holding %q in a role was allowed it", p)
		}
	}
}

func TestAdminsHoldWhatWasTheirs(t *testing.T) {
	for _, p := range adminOnly {
		for _, role := range []string{Admin, Owner} {
			if !Decide(Facts{Role: role}, p) {
				t.Errorf("%s does not hold %s", role, p)
			}
		}
		if Decide(Facts{Role: Member, Levels: Levels{}}, p) {
			t.Errorf("a member holds %s with no role", p)
		}
	}
}

func TestARoleNeverCallsARoomThatKeepsItsCall(t *testing.T) {
	f := Facts{Role: Member, Levels: Levels{CallRoom: Admins}, Holds: Capabilities, Room: &Room{Kind: "public", Calling: RoomCallsAdmins, Moderator: true}}
	if Decide(f, CallRoom) {
		t.Error("a role and a moderator's name called a room that keeps @channel for its admins")
	}
}

func TestWhoModeratesARoom(t *testing.T) {
	for _, c := range []struct {
		name string
		f    Facts
		want bool
	}{
		{"no room", Facts{Role: Admin}, false},
		{"a conversation, an admin", Facts{Role: Admin, Room: &Room{Kind: "dm"}}, false},
		{"a conversation, a moderator", Facts{Role: Member, Room: &Room{Kind: "dm", Moderator: true}}, false},
		{"an admin", Facts{Role: Admin, Room: &Room{Kind: "public"}}, true},
		{"an owner", Facts{Role: Owner, Room: &Room{Kind: "private"}}, true},
		{"a member", Facts{Role: Member, Room: &Room{Kind: "public"}}, false},
		{"a member named its moderator", Facts{Role: Member, Room: &Room{Kind: "private", Moderator: true}}, true},
		{"a member with a role that moderates rooms", Facts{Role: Member, Holds: []Permission{ModerateRooms}, Room: &Room{Kind: "public"}}, true},
		{"a member with every other role", Facts{Role: Member, Holds: []Permission{HandleReports, ManageGroups, Pin}, Room: &Room{Kind: "public"}}, false},
	} {
		if got := Decide(c.f, Moderate); got != c.want {
			t.Errorf("%s: moderates %v, want %v", c.name, got, c.want)
		}
	}
	// a moderator pins in their room, whatever the workspace keeps pinning for
	if !Decide(Facts{Role: Member, Levels: Levels{Pin: Admins}, Room: &Room{Kind: "public", Moderator: true}}, Pin) {
		t.Error("a moderator cannot pin in their room")
	}
	if Decide(Facts{Role: Member, Levels: Levels{Pin: Admins}, Room: &Room{Kind: "public"}}, Pin) {
		t.Error("a member pins where the workspace keeps pinning for its admins")
	}
	// and nowhere else: the moderator's name is of one room
	if Decide(Facts{Role: Member, Levels: Levels{Pin: Admins}}, Pin) {
		t.Error("a moderator's name pinned outside a room")
	}
}

func TestWhoNamesModeratorsAndWhomAModeratorShowsOut(t *testing.T) {
	for role, want := range map[string]bool{Owner: true, Admin: true, Member: false, Guest: false, "": false} {
		if MayName(role) != want {
			t.Errorf("%q names moderators: %v", role, !want)
		}
	}
	for _, c := range []struct {
		actor, target string
		want          bool
	}{
		{Member, Member, true}, {Member, Guest, true}, {Member, Admin, false}, {Member, Owner, false}, {Member, "", false},
		{Admin, Owner, true}, {Owner, Admin, true},
	} {
		if MayModerate(c.actor, c.target) != c.want {
			t.Errorf("a %s shows out a %q: %v", c.actor, c.target, !c.want)
		}
	}
}
