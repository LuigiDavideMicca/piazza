package scim

import (
	"encoding/json"
	"slices"
	"testing"
)

// The bodies below are the ones the providers' own documents show, with
// their names and ids: Okta's "SCIM 2.0 protocol reference", Microsoft's
// "Tutorial: Develop and plan provisioning for a SCIM endpoint in Microsoft
// Entra ID", and what Authentik's SCIM provider sends. A body changed here
// is a provider read differently.

func TestFiltersAsTheProvidersWriteThem(t *testing.T) {
	for _, c := range []struct {
		raw  string
		want Filter
	}{
		// Okta, to find somebody before making them
		{`userName eq "isaac.brock@example.com"`, Filter{{"username", "eq", "isaac.brock@example.com"}}},
		// Entra, the same, and by its own id for them
		{`userName eq "Test_User_dfeef4c5-5681-4387-b016-bdf221e82081"`, Filter{{"username", "eq", "Test_User_dfeef4c5-5681-4387-b016-bdf221e82081"}}},
		{`externalId eq "0a21f0f2-8d2a-4f8e-bf98-7363c4aed4ef"`, Filter{{"externalid", "eq", "0a21f0f2-8d2a-4f8e-bf98-7363c4aed4ef"}}},
		{`displayName eq "Group_00f5a44b-e5e3-4185-b5d4-0e19e5b4d3a6"`, Filter{{"displayname", "eq", "Group_00f5a44b-e5e3-4185-b5d4-0e19e5b4d3a6"}}},
		// an address as Entra names it
		{`emails[type eq "work"].value eq "ada@example.com"`, Filter{{"emails.value", "eq", "ada@example.com"}}},
		// the core schema's name written out, an operator in capitals
		{`urn:ietf:params:scim:schemas:core:2.0:User:userName EQ "x"`, Filter{{"username", "eq", "x"}}},
		{`userName eq "a" and active eq true`, Filter{{"username", "eq", "a"}, {"active", "eq", "true"}}},
		{`id eq "abc" and members eq "def"`, Filter{{"id", "eq", "abc"}, {"members", "eq", "def"}}},
		{`title pr`, Filter{{"title", "pr", ""}}},
		{`userName eq "with \"quotes\" and and"`, Filter{{"username", "eq", `with "quotes" and and`}}},
		{``, nil},
	} {
		got, err := ParseFilter(c.raw)
		if err != nil || !slices.Equal(got, c.want) {
			t.Errorf("%s: %v %v, want %v", c.raw, got, err, c.want)
		}
	}
	for _, raw := range []string{`userName eq "a" or userName eq "b"`, `(userName eq "a")`, `userName`, `userName gt "a"`, `userName eq "unclosed`, `userName eq`, `not (x eq "y")`} {
		if _, err := ParseFilter(raw); err == nil {
			t.Errorf("%s is taken", raw)
		} else if e, ok := err.(*Error); !ok || e.Type != "invalidFilter" || e.Status != 400 {
			t.Errorf("%s: %v is not an invalidFilter", raw, err)
		}
	}
}

func TestACondCompares(t *testing.T) {
	c := Cond{"username", "eq", "Ada@Example.com"}
	if !c.Matches("ada@example.com") || c.Matches("ada") {
		t.Error("eq compares the whole value, without case")
	}
	if !(Cond{"username", "sw", "ad"}).Matches("Ada") || !(Cond{"x", "pr", ""}).Matches("y") || (Cond{"x", "pr", ""}).Matches("") {
		t.Error("sw and pr")
	}
}

// Okta's POST /Users, as its reference writes it
const oktaUser = `{
  "schemas": ["urn:ietf:params:scim:schemas:core:2.0:User"],
  "userName": "isaac.brock@example.com",
  "name": {"givenName": "Isaac", "familyName": "Brock"},
  "emails": [{"primary": true, "value": "isaac.brock@example.com", "type": "work"}],
  "displayName": "Isaac Brock",
  "locale": "en-US",
  "externalId": "00ujl29u0le5T6Aj10h7",
  "groups": [],
  "password": "1mz050nq",
  "active": true
}`

// Entra's POST /Users: the enterprise extension, and the address it names work
const entraUser = `{
  "schemas": ["urn:ietf:params:scim:schemas:core:2.0:User", "urn:ietf:params:scim:schemas:extension:enterprise:2.0:User"],
  "externalId": "0a21f0f2-8d2a-4f8e-bf98-7363c4aed4ef",
  "userName": "Test_User_ab6490ee-1e48-479e-a20b-2d77186b5dd1",
  "active": true,
  "emails": [{"primary": true, "type": "work", "value": "Test_User_fd0ea19b-0777-472c-9f96-4f70d2226f2e@testuser.com"}],
  "meta": {"resourceType": "User"},
  "name": {"formatted": "givenName familyName", "familyName": "familyName", "givenName": "givenName"},
  "roles": [],
  "urn:ietf:params:scim:schemas:extension:enterprise:2.0:User": {"department": "Sales"}
}`

func TestAPersonAsTheProvidersMakeOne(t *testing.T) {
	var u User
	if err := json.Unmarshal([]byte(oktaUser), &u); err != nil {
		t.Fatal(err)
	}
	p, err := PersonOf(u)
	if err != nil {
		t.Fatal(err)
	}
	if p.Address() != "isaac.brock@example.com" || p.Shown() != "Isaac Brock" || p.ExternalID != "00ujl29u0le5T6Aj10h7" || !p.Active || p.GivenName != "Isaac" {
		t.Errorf("Okta's person: %+v", p)
	}
	u = User{}
	if err := json.Unmarshal([]byte(entraUser), &u); err != nil {
		t.Fatal(err)
	}
	if p, err = PersonOf(u); err != nil {
		t.Fatal(err)
	}
	if p.Address() != "test_user_fd0ea19b-0777-472c-9f96-4f70d2226f2e@testuser.com" || p.Shown() != "givenName familyName" || !p.Active {
		t.Errorf("Entra's person: %+v", p)
	}
	// the address is the userName where no email is said
	u = User{UserName: "Nora@Example.Test"}
	if p, _ = PersonOf(u); p.Address() != "nora@example.test" || !p.Active {
		t.Errorf("a userName that is an address: %+v", p)
	}
	for what, body := range map[string]string{
		"no userName":          `{"userName": ""}`,
		"a name too long":      `{"userName": "` + string(make([]byte, 300)) + `"}`,
		"a control character":  `{"userName": "a\u0007b"}`,
		"active that is not a": `{"userName": "a", "active": "maybe"}`,
	} {
		var u User
		err := json.Unmarshal([]byte(body), &u)
		if err == nil {
			_, err = PersonOf(u)
		}
		if err == nil {
			t.Errorf("%s is taken", what)
		}
	}
}

func patchOf(t *testing.T, body string) []Op {
	t.Helper()
	var p Patch
	if err := json.Unmarshal([]byte(body), &p); err != nil {
		t.Fatal(err)
	}
	ops, err := p.Ops()
	if err != nil {
		t.Fatal(err)
	}
	return ops
}

func TestPatchesOfAPerson(t *testing.T) {
	was := Person{UserName: "ada@example.com", Email: "ada@example.com", DisplayName: "Ada", Active: true}
	for _, c := range []struct {
		what, body string
		want       func(Person) bool
	}{
		// Okta deactivating somebody: no path, an object
		{"Okta's deactivation", `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[{"op":"replace","value":{"active":false}}]}`,
			func(p Person) bool { return !p.Active }},
		// Entra, capitals and a string for the boolean
		{"Entra's deactivation", `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[{"op":"Replace","path":"active","value":"False"}]}`,
			func(p Person) bool { return !p.Active }},
		{"Entra's change of address", `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[
			{"op":"Add","path":"emails[type eq \"work\"].value","value":"updatedEmail@microsoft.com"},
			{"op":"Replace","path":"emails[type eq \"work\"].value","value":"updatedEmail@microsoft.com"},
			{"op":"Replace","path":"name.familyName","value":"updatedFamilyName"},
			{"op":"Add","path":"externalId","value":"0b4b8ab3"},
			{"op":"Replace","path":"urn:ietf:params:scim:schemas:extension:enterprise:2.0:User:department","value":"Sales"}]}`,
			func(p Person) bool {
				return p.Email == "updatedEmail@microsoft.com" && p.FamilyName == "updatedFamilyName" && p.ExternalID == "0b4b8ab3" && p.Active
			}},
		{"Entra's change of userName", `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[{"op":"Replace","path":"userName","value":"5b50642d-79fc-4410-9e90-4c077cdd1a59@testuser.com"}]}`,
			func(p Person) bool { return p.UserName == "5b50642d-79fc-4410-9e90-4c077cdd1a59@testuser.com" }},
		{"an object with several", `{"Operations":[{"op":"replace","value":{"displayName":"Ada L.","name.givenName":"Ada","active":"true"}}]}`,
			func(p Person) bool { return p.DisplayName == "Ada L." && p.GivenName == "Ada" && p.Active }},
	} {
		got, err := ApplyToPerson(was, patchOf(t, c.body))
		if err != nil || !c.want(got) {
			t.Errorf("%s: %+v %v", c.what, got, err)
		}
	}
	for what, body := range map[string]string{
		"a userName taken away": `{"Operations":[{"op":"remove","path":"userName"}]}`,
		"active taken away":     `{"Operations":[{"op":"remove","path":"active"}]}`,
		"a remove of nothing":   `{"Operations":[{"op":"remove"}]}`,
		"a value of no shape":   `{"Operations":[{"op":"replace","value":"x"}]}`,
	} {
		if _, err := ApplyToPerson(was, patchOf(t, body)); err == nil {
			t.Errorf("%s is taken", what)
		}
	}
	var p Patch
	json.Unmarshal([]byte(`{"Operations":[{"op":"move","path":"x"}]}`), &p)
	if _, err := p.Ops(); err == nil {
		t.Error("an operation the standard has not is taken")
	}
	if _, err := (Patch{}).Ops(); err == nil {
		t.Error("a patch of nothing is taken")
	}
}

func TestPatchesOfAGroup(t *testing.T) {
	// Okta: a name, members added, one taken out
	c, err := ApplyToGroup(patchOf(t, `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[
		{"op":"replace","value":{"id":"abf4dd94-a4c0-4f67-89c9-76b03340cb9b","displayName":"Test SCIMv2"}},
		{"op":"add","path":"members","value":[{"value":"23a35c27-23d3-4c03-b4c5-6443c09e7173","display":"test.user@okta.local"}]},
		{"op":"remove","path":"members[value eq \"89bb1940-b905-4575-9e7f-6f887cfb368e\"]"}]}`))
	if err != nil || c.DisplayName == nil || *c.DisplayName != "Test SCIMv2" || !slices.Equal(c.Add, []string{"23a35c27-23d3-4c03-b4c5-6443c09e7173"}) ||
		!slices.Equal(c.Remove, []string{"89bb1940-b905-4575-9e7f-6f887cfb368e"}) {
		t.Errorf("Okta's patch: %+v %v", c, err)
	}
	// Entra: Add and Remove with capitals, members as a list
	c, err = ApplyToGroup(patchOf(t, `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[
		{"op":"Add","path":"members","value":[{"$ref":null,"value":"f648f8d5ea4e4cd38e9c"}]},
		{"op":"Remove","path":"members","value":[{"$ref":null,"value":"a1b2"}]},
		{"op":"Replace","path":"displayName","value":"1879db59-3bdf-4490-ad68-ab880a269474updatedDisplayName"}]}`))
	if err != nil || !slices.Equal(c.Add, []string{"f648f8d5ea4e4cd38e9c"}) || !slices.Equal(c.Remove, []string{"a1b2"}) ||
		*c.DisplayName != "1879db59-3bdf-4490-ad68-ab880a269474updatedDisplayName" {
		t.Errorf("Entra's patch: %+v %v", c, err)
	}
	c, err = ApplyToGroup(patchOf(t, `{"Operations":[{"op":"replace","path":"members","value":[{"value":"a"},{"value":"b"}]}]}`))
	if err != nil || c.Members == nil || !slices.Equal(*c.Members, []string{"a", "b"}) {
		t.Errorf("members replaced: %+v %v", c, err)
	}
	c, err = ApplyToGroup(patchOf(t, `{"Operations":[{"op":"remove","path":"members"}]}`))
	if err != nil || !c.RemoveAll {
		t.Errorf("every member taken out: %+v %v", c, err)
	}
	for what, body := range map[string]string{
		"a member added by filter": `{"Operations":[{"op":"add","path":"members[value eq \"a\"]","value":[]}]}`,
		"a filter that is not one": `{"Operations":[{"op":"remove","path":"members[display eq \"a\"]"}]}`,
		"a bracket left open":      `{"Operations":[{"op":"remove","path":"members[value eq \"a\""}]}`,
		"the name taken away":      `{"Operations":[{"op":"remove","path":"displayName"}]}`,
	} {
		if _, err := ApplyToGroup(patchOf(t, body)); err == nil {
			t.Errorf("%s is taken", what)
		}
	}
}

func TestPaging(t *testing.T) {
	for _, c := range []struct {
		start, count     string
		wantS, wantCount int
	}{{"", "", 1, 100}, {"0", "5", 1, 5}, {"11", "1000", 11, 200}, {"3", "-1", 3, 0}} {
		s, n, err := Paging(c.start, c.count, 100, 200)
		if err != nil || s != c.wantS || n != c.wantCount {
			t.Errorf("%q %q: %d %d %v", c.start, c.count, s, n, err)
		}
	}
	if _, _, err := Paging("x", "", 100, 200); err == nil {
		t.Error("a startIndex that is no number is taken")
	}
}

func TestAnErrorAsTheStandardWritesIt(t *testing.T) {
	raw, _ := json.Marshal((&Error{Status: 409, Type: "uniqueness", Detail: "taken"}).Body())
	if string(raw) != `{"detail":"taken","schemas":["urn:ietf:params:scim:api:messages:2.0:Error"],"scimType":"uniqueness","status":"409"}` {
		t.Error(string(raw))
	}
}
