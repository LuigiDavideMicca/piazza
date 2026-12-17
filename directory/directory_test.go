package directory

import (
	"slices"
	"testing"
)

var rules = []Rule{
	{Group: "Engineering", Role: Member, Rooms: []int64{7}},
	{Group: "eng-leads", Role: Admin},
	{Group: "contractors", Role: Guest, Rooms: []int64{9}},
	{Group: "Design", Rooms: []int64{11, 7}},
}

func TestRulesMatchByGroupWithoutCase(t *testing.T) {
	got := Matching(rules, []string{"engineering", " ENG-LEADS ", "sales"})
	if len(got) != 2 || Highest(got) != Admin {
		t.Errorf("%v, highest %q", got, Highest(got))
	}
	if Highest(Matching(rules, []string{"design"})) != "" {
		t.Error("a rule that opens rooms gives no role")
	}
}

func TestWhatTheProviderDecides(t *testing.T) {
	// somebody the workspace invited, signed in through the provider
	signedIn := func(groups ...string) Facts {
		return Facts{Linked: true, ProviderKnown: true, ProviderGroups: groups, Rules: rules, Invited: true}
	}
	for _, c := range []struct {
		what  string
		f     Facts
		move  Move
		role  string
		rooms []int64
	}{
		{"somebody new in a group of a rule is let in with its role and rooms",
			signedIn("Engineering", "Design"), Join, Member, []int64{7, 11}},
		{"the highest role of the groups is theirs",
			signedIn("engineering", "eng-leads"), Join, Admin, []int64{7}},
		{"a member whom a rule makes an admin stays, as an admin",
			with(signedIn("eng-leads"), func(f *Facts) { f.Role = Member }), Stay, Admin, []int64{}},
		{"an admin a rule made, whom a lower rule now names, is lowered",
			with(signedIn("engineering"), func(f *Facts) { f.Role = Admin; f.Granted = Admin }), Stay, Member, []int64{7}},
		{"an admin an owner named by hand is not lowered by a rule",
			with(signedIn("engineering"), func(f *Facts) { f.Role = Admin }), Stay, "", []int64{7}},
		{"nor made a guest by one",
			with(signedIn("contractors"), func(f *Facts) { f.Role = Admin }), Stay, "", []int64{9}},
		{"a stranger to the workspace is not let in by its rules",
			with(signedIn("Engineering"), func(f *Facts) { f.Invited = false }), Stay, "", nil},
		{"an owner put away by the directory comes back an owner",
			with(signedIn("engineering"), func(f *Facts) { f.Away = "directory"; f.AwayRole = Owner }), Back, "", []int64{7}},
		{"an admin named by hand, put away and back, comes back an admin",
			with(signedIn("engineering"), func(f *Facts) { f.Away = "directory"; f.AwayRole = Admin }), Back, "", []int64{7}},
		{"an owner's role is not the directory's",
			with(signedIn("contractors"), func(f *Facts) { f.Role = Owner }), Stay, "", []int64{9}},
		{"in no group, and nobody said the provider decides: nothing moves",
			with(signedIn("sales"), func(f *Facts) { f.Role = Member }), Stay, "", []int64{}},
		{"in no group where the provider decides: put away",
			with(signedIn("sales"), func(f *Facts) { f.Role = Member; f.Decides = true }), Leave, "", nil},
		{"a provider that sends no groups puts nobody away",
			Facts{Linked: true, Role: Member, Decides: true, Rules: rules}, Stay, "", nil},
		{"nor somebody who never came through it",
			Facts{Role: Member, Decides: true, Rules: rules}, Stay, "", nil},
		{"the last owner stays",
			with(signedIn(), func(f *Facts) { f.Role = Owner; f.Decides = true }), Stay, "", nil},
		{"an owner beside another is put away like anybody",
			with(signedIn(), func(f *Facts) { f.Role = Owner; f.Decides = true; f.OtherOwners = 1 }), Leave, "", nil},
		{"whom the directory put away it brings back",
			with(signedIn("engineering"), func(f *Facts) { f.Away = "directory" }), Back, Member, []int64{7}},
		{"whom an admin deactivated it does not",
			with(signedIn("engineering"), func(f *Facts) { f.Away = "deactivated" }), Stay, "", nil},
		{"nor a guest whose last day came",
			with(signedIn("contractors"), func(f *Facts) { f.Away = "expired" }), Stay, "", nil},
		{"somebody away whom it would put away stays away, untouched",
			with(signedIn(), func(f *Facts) { f.Away = "directory"; f.Decides = true }), Stay, "", nil},
		{"SCIM active is in, as a member, with no rule",
			Facts{SCIM: true, SCIMActive: true}, Join, "", []int64{}},
		{"SCIM inactive is out, whatever the groups",
			Facts{SCIM: true, Role: Admin, SCIMGroups: []string{"eng-leads"}, Rules: rules}, Leave, "", nil},
		{"a SCIM group is a group a rule names",
			Facts{SCIM: true, SCIMActive: true, SCIMGroups: []string{"Contractors"}, Rules: rules}, Join, Guest, []int64{9}},
		{"SCIM and the sign-in add up",
			Facts{SCIM: true, SCIMActive: true, SCIMGroups: []string{"design"}, Linked: true, ProviderKnown: true, ProviderGroups: []string{"eng-leads"}, Rules: rules}, Join, Admin, []int64{7, 11}},
		{"an admin a rule made, out of its group, is a member again",
			Facts{SCIM: true, SCIMActive: true, Role: Admin, Granted: Admin, Rules: rules}, Stay, Member, []int64{}},
		{"an admin made by hand is not the directory's to take back",
			Facts{SCIM: true, SCIMActive: true, Role: Admin, Rules: rules}, Stay, "", []int64{}},
		{"a guest a rule made does not become a member by leaving its group",
			Facts{SCIM: true, SCIMActive: true, Role: Guest, Granted: Guest, Rules: rules}, Stay, "", []int64{}},
		{"an admin is not taken back on what is not known",
			Facts{Linked: true, Role: Admin, Granted: Admin, Rules: rules}, Stay, "", nil},
	} {
		d := Decide(c.f)
		if d.Move != c.move || d.Role != c.role || (c.rooms != nil && !slices.Equal(d.Rooms, c.rooms) && !(len(c.rooms) == 0 && len(d.Rooms) == 0)) {
			t.Errorf("%s: %+v", c.what, d)
		}
		if c.rooms == nil && d.SettleRooms {
			t.Errorf("%s: the rooms are settled: %+v", c.what, d)
		}
	}
}

func with(f Facts, change func(*Facts)) Facts {
	change(&f)
	return f
}

// A room a rule names and no longer opens - deleted, archived, made private
// since - lets nobody new in, and what the rule let in before is kept: the
// decision carries it apart from the rooms to open.
func TestARoomARuleNoLongerOpensIsKeptNotOpened(t *testing.T) {
	stale := []Rule{{Group: "Engineering", Role: Member, Rooms: []int64{7}, Stale: []int64{13}}, {Group: "Design", Stale: []int64{13, 21}}}
	d := Decide(Facts{Linked: true, ProviderKnown: true, ProviderGroups: []string{"engineering", "design"}, Rules: stale, Invited: true})
	if d.Move != Join || !slices.Equal(d.Rooms, []int64{7}) || !slices.Equal(d.Kept, []int64{13, 21}) {
		t.Errorf("%+v", d)
	}
	// in no group of those rules, nothing is kept for them
	d = Decide(Facts{Role: Member, Linked: true, ProviderKnown: true, ProviderGroups: []string{"sales"}, Rules: stale})
	if len(d.Kept) != 0 || !d.SettleRooms {
		t.Errorf("%+v", d)
	}
}
