package access

import (
	"regexp"
	"strings"
	"testing"
)

var roles = []string{Guest, Member, Admin, Owner}

// what each role may do when a permission is at each level, said once and
// outside the function it checks
var held = map[Level]map[string]bool{
	Members: {Guest: false, Member: true, Admin: true, Owner: true},
	Admins:  {Guest: false, Member: false, Admin: true, Owner: true},
}

func TestEveryRoleAtEveryLevelOfEveryPermission(t *testing.T) {
	for _, p := range All {
		// nothing set, set to each level, and set to nonsense, which is nothing set
		settings := map[string]struct {
			levels Levels
			level  Level
		}{
			"unset":    {Levels{}, Default(p)},
			"nil":      {nil, Default(p)},
			"members":  {Levels{p: Members}, Members},
			"admins":   {Levels{p: Admins}, Admins},
			"nonsense": {Levels{p: "everyone"}, Default(p)},
		}
		for name, s := range settings {
			for _, room := range []string{"", "everyone", RoomCallsAdmins, "nonsense"} {
				want := s.level
				// a room's own setting reaches one permission, and only to tighten it
				if p == CallRoom && room == RoomCallsAdmins {
					want = Admins
				}
				for _, role := range roles {
					if got := Allowed(role, p, s.levels, room); got != held[want][role] {
						t.Errorf("%s as %s, workspace %s, room %q: got %v, want %v", p, role, name, room, got, held[want][role])
					}
				}
			}
		}
	}
}

func TestAnotherPermissionsLevelIsNotThisOnes(t *testing.T) {
	for _, p := range All {
		for _, other := range All {
			if other == p {
				continue
			}
			for _, level := range []Level{Members, Admins} {
				for _, role := range roles {
					if got, want := Allowed(role, p, Levels{other: level}, ""), held[Default(p)][role]; got != want {
						t.Errorf("%s as %s with %s set to %s: got %v, want %v", p, role, other, level, got, want)
					}
				}
			}
		}
	}
}

func TestTheDefaultsAreWhatAWorkspaceDidBefore(t *testing.T) {
	want := map[Permission]Level{
		OpenPublicRoom:  Members,
		OpenPrivateRoom: Admins,
		Invite:          Admins,
		CallRoom:        Members,
		Pin:             Members,
		AddEmoji:        Admins,
	}
	if len(All) != len(want) {
		t.Fatalf("%d permissions listed, %d with a default here", len(All), len(want))
	}
	for _, p := range All {
		if Default(p) != want[p] || !Known(p) {
			t.Errorf("%s ships as %q, was %q", p, Default(p), want[p])
		}
	}
}

func TestWhatIsNotKnownIsRefused(t *testing.T) {
	for _, role := range []string{"", "OWNER", "root", "bot", " admin"} {
		for _, p := range All {
			if Allowed(role, p, Levels{p: Members}, "") {
				t.Errorf("a role of %q was allowed %s", role, p)
			}
		}
	}
	for _, p := range []Permission{"", "delete-workspace", "Invite", "pin "} {
		if Known(p) || Allowed(Owner, p, Levels{p: Members}, "") {
			t.Errorf("an owner was allowed %q, which is no permission", p)
		}
	}
	for _, l := range []Level{"", "everyone", "guests", "owner", "Members"} {
		if ValidLevel(l) {
			t.Errorf("%q passed for a level", l)
		}
	}
}

func TestARoomTightensTheCallAndNothingElse(t *testing.T) {
	// the workspace lets members call; the room does not
	if Allowed(Member, CallRoom, Levels{CallRoom: Members}, RoomCallsAdmins) {
		t.Error("a member called a room that keeps the call for its admins")
	}
	if !Allowed(Admin, CallRoom, Levels{CallRoom: Members}, RoomCallsAdmins) {
		t.Error("an admin could not call a room that keeps the call for its admins")
	}
	// the workspace keeps it for admins; a room cannot hand it back
	if Allowed(Member, CallRoom, Levels{CallRoom: Admins}, "everyone") {
		t.Error("a room gave back a call the workspace had taken")
	}
	for _, p := range All {
		if p == CallRoom {
			continue
		}
		if Allowed(Member, p, Levels{p: Members}, RoomCallsAdmins) != true {
			t.Errorf("a room's setting for calls reached %s", p)
		}
	}
}

func TestARefusalSaysWhoseItIs(t *testing.T) {
	for _, p := range All {
		if got := Refusal(Guest, p); got != "your role in this workspace does not allow that" {
			t.Errorf("a guest refused %s is told %q", p, got)
		}
		if got := Refusal(Member, p); !strings.Contains(got, "admin") {
			t.Errorf("a member refused %s is not told whose it is: %q", p, got)
		}
	}
}

func TestWhoIsInvitedAsWhat(t *testing.T) {
	may := map[string][]string{
		Owner:  {Admin, Member, Guest},
		Admin:  {Member, Guest},
		Member: {Member, Guest},
		Guest:  {},
	}
	for _, role := range roles {
		for _, invited := range append(roles, "", "root") {
			want := false
			for _, ok := range may[role] {
				want = want || ok == invited
			}
			if got := MayInviteAs(role, invited); got != want {
				t.Errorf("%s inviting a %q: got %v, want %v", role, invited, got, want)
			}
		}
	}
}

func TestReadingARoomAndBeingInIt(t *testing.T) {
	type fact struct {
		kind, role string
		row, left  bool
	}
	want := map[fact][2]bool{} // may read, is in
	for _, kind := range []string{"public", "private", "dm"} {
		for _, role := range roles {
			for _, row := range []bool{false, true} {
				for _, left := range []bool{false, true} {
					f := fact{kind, role, row, left}
					switch {
					case kind == "public" && role != Guest:
						// read by every member; in it until they leave. The row
						// only remembers what they read
						want[f] = [2]bool{true, !left}
					default:
						// a key, and the key is everything: a row left behind in
						// channel_left opens nothing and closes nothing
						want[f] = [2]bool{row, row}
					}
				}
			}
		}
	}
	if len(want) != 48 {
		t.Fatalf("%d cases", len(want))
	}
	for f, w := range want {
		if got := MayRead(f.kind, f.role, f.row); got != w[0] {
			t.Errorf("may read %+v: got %v, want %v", f, got, w[0])
		}
		if got := In(f.kind, f.role, f.row, f.left); got != w[1] {
			t.Errorf("is in %+v: got %v, want %v", f, got, w[1])
		}
		// nobody is in a room they may not read
		if In(f.kind, f.role, f.row, f.left) && !MayRead(f.kind, f.role, f.row) {
			t.Errorf("%+v: in a room they may not read", f)
		}
	}
}

func TestLeavingTakesNoReadingAway(t *testing.T) {
	for _, role := range []string{Member, Admin, Owner} {
		for _, row := range []bool{false, true} {
			if !MayRead("public", role, row) || In("public", role, row, true) {
				t.Errorf("a %s who left a public room (row %v): reads %v, in %v", role, row, MayRead("public", role, row), In("public", role, row, true))
			}
		}
	}
}

func TestAGuestGainsNothingFromAnyOfIt(t *testing.T) {
	for _, kind := range []string{"public", "private", "dm"} {
		for _, left := range []bool{false, true} {
			if MayRead(kind, Guest, false) || In(kind, Guest, false, left) {
				t.Errorf("a guest with no row reads or is in a %s room (left %v)", kind, left)
			}
			if !In(kind, Guest, true, left) {
				t.Errorf("a guest let into a %s room is not in it (left %v)", kind, left)
			}
		}
	}
	for _, role := range []string{"", "stranger"} {
		if MayRead("public", role, true) || In("public", role, true, false) {
			t.Errorf("a role of %q reads a room", role)
		}
	}
}

func TestWhatCallsARoom(t *testing.T) {
	nobody := map[string]bool{}
	for body, want := range map[string][2]bool{
		"@channel lunch":                 {true, false},
		"@here lunch":                    {false, true},
		"lunch, @channel.":               {true, false},
		"(@here)":                        {false, true},
		"@Channel and @HERE":             {true, true},
		"@channel @here":                 {true, true},
		"@channels":                      {false, false},
		"@hereafter":                     {false, false},
		"mail me at ada@channel.example": {false, false},
		"a@here":                         {false, false},
		"@@channel":                      {false, false},
		"channel here":                   {false, false},
		"@ channel":                      {false, false},
		"":                               {false, false},
		"line one\n@channel line two":    {true, false},
		"`@channel`":                     {true, false},
	} {
		everyone, here := Calls(body, nobody)
		if everyone != want[0] || here != want[1] {
			t.Errorf("%q: @channel %v, @here %v; want %v", body, everyone, here, want)
		}
	}
	// somebody called "here" is a person before the word is a call
	if _, here := Calls("@here and @channel", map[string]bool{"here": true}); here {
		t.Error("@here called the room where somebody answers to that name")
	}
	if everyone, _ := Calls("@here and @channel", map[string]bool{"here": true}); !everyone {
		t.Error("and @channel beside it did not")
	}
}

func TestTheRulesInSQLNameWhatTheGoRulesName(t *testing.T) {
	// The two are checked against each other by the probes, on a database.
	// Here: that each names the tables its rule is about, and that the wider
	// one is inside the narrower - whoever is in a room may read it.
	spaces := regexp.MustCompile(`\s+`)
	flat := func(s string) string { return spaces.ReplaceAllString(s, " ") }
	read, in := flat(ReadableSQL), flat(InSQL)
	for _, part := range []string{"c.kind = 'public' and mem.role <> 'guest'", "cm.user_id is not null"} {
		if !strings.Contains(read, part) || !strings.Contains(in, part) {
			t.Errorf("%q is missing from one of the two rules", part)
		}
	}
	if strings.Contains(read, "channel_left") {
		t.Error("leaving a room changed who may read it")
	}
	if !strings.Contains(in, "channel_left") {
		t.Error("being in a room does not ask who left it")
	}
	stands := flat(InviteStandsSQL)
	for _, part := range []string{"o.role = 'owner'", "o.role = 'admin' and i.role <> 'admin'", "o.role = 'member' and i.role in ('member', 'guest')", "wp.permission = 'invite' and wp.level = 'members'"} {
		if !strings.Contains(stands, part) {
			t.Errorf("an invite's standing does not ask %q", part)
		}
	}
	if string(Invite) != "invite" || string(Members) != "members" {
		t.Error("the names in InviteStandsSQL are no longer the permission's")
	}
}

func TestTheRecordSaysWhatWasDecided(t *testing.T) {
	seen := map[string]bool{}
	for _, p := range All {
		for _, l := range []Level{Members, Admins} {
			line := Decided(p, l)
			if line == "" || seen[line] {
				t.Errorf("%s at %s is recorded as %q", p, l, line)
			}
			seen[line] = true
			if (l == Admins) != strings.HasSuffix(line, "the admins") {
				t.Errorf("%s at %s is recorded as %q", p, l, line)
			}
		}
	}
	if Decided("nothing", Members) != "" {
		t.Error("something that is no permission was put on record")
	}
}
