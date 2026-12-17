package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/LuigiDavideMicca/borgo"
	"github.com/LuigiDavideMicca/borgo/oidc"

	"piazza/db"
)

// Against a database, as the transfers' tests are:
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run 'Directory|SCIM' -v

func TestTheGroupsATokenSays(t *testing.T) {
	raw := func(s string) map[string]json.RawMessage {
		var m map[string]json.RawMessage
		if err := json.Unmarshal([]byte(s), &m); err != nil {
			t.Fatal(err)
		}
		return m
	}
	for _, c := range []struct {
		claim, token string
		want         []string
		known        bool
	}{
		{"groups", `{"groups": ["Engineering", " eng-leads ", ""]}`, []string{"Engineering", "eng-leads"}, true},
		{"groups", `{"groups": []}`, []string{}, true},
		{"groups", `{"groups": "Sales"}`, []string{"Sales"}, true},
		{"realm_access.roles", `{"realm_access": {"roles": ["admin-ish"]}}`, []string{"admin-ish"}, true},
		// a provider that sends none has said nothing, and so has Entra's
		// note that there were too many to send
		{"groups", `{"sub": "x"}`, nil, false},
		{"groups", `{"groups": null}`, nil, false},
		{"groups", `{"_claim_names": {"groups": "src1"}, "_claim_sources": {"src1": {"endpoint": "https://graph"}}}`, nil, false},
		{"realm_access.roles", `{"realm_access": "x"}`, nil, false},
		{"groups", `{"groups": [1, 2]}`, nil, false},
		{"", `{"groups": ["a"]}`, nil, false},
	} {
		got, known := groupsOf(raw(c.token), c.claim)
		if known != c.known || !slices.Equal(got, c.want) {
			t.Errorf("%s in %s: %v %v", c.claim, c.token, got, known)
		}
	}
}

// the provider, as the tests stand it in, and the claim it is read by
func withProvider(t *testing.T) {
	t.Helper()
	was, wasConf := sso, directoryConf
	sso = &oidc.Provider{Issuer: "https://idp.example.test", ClientID: "piazza", RedirectURL: "https://piazza.test/api/sso/callback"}
	directoryConf.groupsClaim = "groups"
	directoryConf.scim = true
	t.Cleanup(func() { sso, directoryConf = was, wasConf })
}

type directoryWorld struct {
	*world
	ws                  int64
	owner               int64
	general, vault, eng int64
	slug                string
}

func newDirectoryWorld(t *testing.T) *directoryWorld {
	openForLog(t)
	withProvider(t)
	ctx := context.Background()
	w := &world{t: t, ctx: ctx}
	t.Cleanup(w.cleanup)
	d := &directoryWorld{world: w, slug: "dir-" + randomHex(4)}
	d.owner = w.user("Olga", false)
	d.ws = w.id(`insert into workspaces (slug, name) values ($1, 'Directory') returning id`, d.slug)
	w.wss = append(w.wss, d.ws)
	w.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner')`, d.ws, d.owner)
	d.general = w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'general', 'general', 'public') returning id`, d.ws)
	d.vault = w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'vault', 'vault', 'private') returning id`, d.ws)
	d.eng = w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'eng', 'eng', 'public') returning id`, d.ws)
	return d
}

func (d *directoryWorld) role(user int64) string {
	var role string
	db.DB.QueryRow(`select coalesce((select role from memberships where workspace_id = $1 and user_id = $2),
	                                (select 'away:' || why from memberships_away where workspace_id = $1 and user_id = $2), '')`, d.ws, user).Scan(&role)
	return role
}

func (d *directoryWorld) in(room, user int64) bool {
	var in bool
	db.DB.QueryRow(`select exists (select 1 from channel_members where channel_id = $1 and user_id = $2)`, room, user).Scan(&in)
	return in
}

// an invite by the owner, waiting for somebody's address, which they have
// confirmed: a rule lets in nobody the workspace did not ask for
func (d *directoryWorld) invite(user int64) {
	d.exec(`update users set email_verified_at = now() where id = $1`, user)
	d.exec(`insert into invites (token, workspace_id, role, email, created_by, expires_at, hashed)
	        select $1, $2, 'member', email, $3, now() + interval '1 day', true from users where id = $4`,
		tokenHash(randomHex(16)), d.ws, d.owner, user)
}

// somebody who signs in through the provider, in these groups
func (d *directoryWorld) signIn(user int64, subject string, groups ...string) {
	d.exec(`insert into user_identities (issuer, subject, user_id) values ($1, $2, $3) on conflict do nothing`, sso.Issuer, subject, user)
	if groups == nil {
		groups = []string{}
	}
	raw, _ := json.Marshal(map[string]any{"groups": groups})
	var claims map[string]json.RawMessage
	json.Unmarshal(raw, &claims)
	directoryAtSignIn(d.ctx, user, personOfClaims(oidc.Claims{Subject: subject, Issuer: sso.Issuer, Raw: claims}))
}

func TestDirectoryRulesLetInAndPutAway(t *testing.T) {
	d := newDirectoryWorld(t)
	// written by the owner, who is in the vault: a private room a rule
	// opens is one its writer is in
	d.exec(`insert into channel_members (channel_id, user_id) values ($1, $2)`, d.vault, d.owner)
	d.exec(`insert into directory_rules (workspace_id, group_name, role, rooms, created_by) values
	          ($1, 'Engineering', 'member', $2, $4), ($1, 'eng-leads', 'admin', '{}', $4), ($1, 'Vault keepers', null, $3, $4)`,
		d.ws, []int64{d.eng}, []int64{d.vault, 999999}, d.owner)
	ada, bob, cyd := d.user("Ada", false), d.user("Bob", false), d.user("Cyd", false)
	d.invite(ada)
	d.invite(cyd)
	// Bob joined the vault by himself before any rule named it
	d.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, d.ws, bob)
	d.exec(`insert into channel_members (channel_id, user_id) values ($1, $2)`, d.vault, bob)

	d.signIn(ada, "ada", "engineering", "Vault keepers")
	if d.role(ada) != "member" || !d.in(d.eng, ada) || !d.in(d.vault, ada) {
		t.Fatalf("Ada, in Engineering and the vault keepers: %q eng %v vault %v", d.role(ada), d.in(d.eng, ada), d.in(d.vault, ada))
	}
	d.signIn(ada, "ada", "Engineering", "eng-leads")
	if d.role(ada) != "admin" || d.in(d.vault, ada) || !d.in(d.eng, ada) {
		t.Errorf("Ada, made a lead and no longer a keeper: %q vault %v", d.role(ada), d.in(d.vault, ada))
	}
	d.signIn(ada, "ada", "Engineering")
	if d.role(ada) != "member" {
		t.Errorf("Ada, a lead no more, is a member again: %q", d.role(ada))
	}
	// a rule that only opens rooms lets nobody in
	d.signIn(cyd, "cyd", "Vault keepers")
	if d.role(cyd) != "" || d.in(d.vault, cyd) {
		t.Errorf("Cyd, only a keeper, is let in: %q", d.role(cyd))
	}
	// Bob, in no group, stays while nobody said the provider decides, and
	// keeps the room he joined by himself
	d.signIn(bob, "bob")
	if d.role(bob) != "member" || !d.in(d.vault, bob) {
		t.Errorf("Bob, before the provider decides: %q vault %v", d.role(bob), d.in(d.vault, bob))
	}
	// the owner says the provider decides: whom it knows and no rule lets in
	// is put away; the owner, the last one, stays
	d.exec(`update workspaces set directory_decides = true where id = $1`, d.ws)
	d.exec(`insert into user_identities (issuer, subject, user_id, groups) values ($1, 'olga', $2, '{}')`, sso.Issuer, d.owner)
	settleWorkspace(d.ctx, d.ws)
	if d.role(bob) != "away:directory" || d.role(d.owner) != "owner" || d.role(ada) != "member" {
		t.Errorf("after the owner's word: Bob %q, Olga %q, Ada %q", d.role(bob), d.role(d.owner), d.role(ada))
	}
	// whom the directory put away it brings back, with the rooms he had
	d.signIn(bob, "bob", "ENGINEERING")
	if d.role(bob) != "member" || !d.in(d.vault, bob) || !d.in(d.eng, bob) {
		t.Errorf("Bob, back in Engineering: %q vault %v eng %v", d.role(bob), d.in(d.vault, bob), d.in(d.eng, bob))
	}
	// and whom an admin deactivated it leaves where the admin put them
	d.exec(`with gone as (delete from memberships where workspace_id = $1 and user_id = $2 returning workspace_id, user_id, role, created_at)
	        insert into memberships_away (workspace_id, user_id, role, created_at, why) select workspace_id, user_id, role, created_at, 'deactivated' from gone`, d.ws, bob)
	d.signIn(bob, "bob", "Engineering")
	if d.role(bob) != "away:deactivated" {
		t.Errorf("Bob, deactivated by an admin: %q", d.role(bob))
	}
	// each change is a line of the security log, said by nobody
	var lines string
	db.DB.QueryRow(`select string_agg(kind, ' ' order by id) from security_events where workspace_id = $1 and kind like 'directory.%' and actor_id is null`, d.ws).Scan(&lines)
	if lines != "directory.in directory.role directory.role directory.out directory.back" {
		t.Errorf("the security log says %q", lines)
	}
}

func TestAProviderThatSaysNothingPutsNobodyAway(t *testing.T) {
	d := newDirectoryWorld(t)
	d.exec(`update workspaces set directory_decides = true where id = $1`, d.ws)
	d.exec(`insert into directory_rules (workspace_id, group_name, role) values ($1, 'Engineering', 'member')`, d.ws)
	eve := d.user("Eve", false)
	d.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, d.ws, eve)
	d.exec(`insert into user_identities (issuer, subject, user_id) values ($1, 'eve', $2)`, sso.Issuer, eve)
	// a token with no groups claim at all
	directoryAtSignIn(d.ctx, eve, personOfClaims(oidc.Claims{Subject: "eve", Issuer: sso.Issuer, Raw: map[string]json.RawMessage{}}))
	if d.role(eve) != "member" {
		t.Errorf("Eve, of whose groups nothing was said: %q", d.role(eve))
	}
	// and the server that reads no groups claim reads none it kept
	d.exec(`update user_identities set groups = '{}' where user_id = $1`, eve)
	directoryConf.groupsClaim = ""
	settleWorkspace(d.ctx, d.ws)
	if d.role(eve) != "member" {
		t.Errorf("Eve, on a server that reads no groups: %q", d.role(eve))
	}
}

func TestAnAccountTheProviderHasNotVouchedForLately(t *testing.T) {
	d := newDirectoryWorld(t)
	directoryConf.recheck = 24 * time.Hour
	fay, gil := d.user("Fay", false), d.user("Gil", false)
	d.exec(`insert into user_identities (issuer, subject, user_id, vouched_at) values ($1, 'fay', $2, now() - interval '25 hours'), ($1, 'gil', $3, now())`,
		sso.Issuer, fay, gil)
	sid1, sid2 := randomHex(8), randomHex(8)
	d.exec(`insert into sessions (id, user_id) values ($1, $2), ($3, $4)`, sid1, fay, sid2, gil)
	var lapsedFay, lapsedGil bool
	db.DB.QueryRow(`select `+lapsed("u")+` from users u where u.id = $1`, fay).Scan(&lapsedFay)
	db.DB.QueryRow(`select `+lapsed("u")+` from users u where u.id = $1`, gil).Scan(&lapsedGil)
	if !lapsedFay || lapsedGil {
		t.Errorf("lapsed: Fay %v, Gil %v", lapsedFay, lapsedGil)
	}
	sweepUnvouched(d.ctx)
	var ended, kept bool
	db.DB.QueryRow(`select revoked_at is not null from sessions where id = $1`, sid1).Scan(&ended)
	db.DB.QueryRow(`select revoked_at is null from sessions where id = $1`, sid2).Scan(&kept)
	if !ended || !kept {
		t.Errorf("Fay's browser ended %v, Gil's kept %v", ended, kept)
	}
	// vouched for again at a sign-in
	d.signIn(fay, "fay")
	db.DB.QueryRow(`select `+lapsed("u")+` from users u where u.id = $1`, fay).Scan(&lapsedFay)
	if lapsedFay {
		t.Error("Fay, just through the provider, is still lapsed")
	}
	directoryConf.recheck = 0
	if lapsed("u") != "false" {
		t.Error("with no OIDC_RECHECK every account is lapsed")
	}
}

// ---------------------------------------------------------------------------
// SCIM, as the providers' documents show it

type scimClient struct {
	t     *testing.T
	mux   *http.ServeMux
	token string
}

func newSCIM(t *testing.T, d *directoryWorld) *scimClient {
	mux := http.NewServeMux()
	for pattern, h := range map[string]http.HandlerFunc{
		"GET /api/scim/v2/ServiceProviderConfig": scimConfig, "GET /api/scim/v2/ResourceTypes": scimResourceTypes, "GET /api/scim/v2/Schemas": scimSchemas,
		"GET /api/scim/v2/Users": scimListUsers, "POST /api/scim/v2/Users": scimCreateUser, "GET /api/scim/v2/Users/{id}": scimReadUser,
		"PUT /api/scim/v2/Users/{id}": scimReplaceUser, "PATCH /api/scim/v2/Users/{id}": scimPatchUser, "DELETE /api/scim/v2/Users/{id}": scimDeleteUser,
		"GET /api/scim/v2/Groups": scimListGroups, "POST /api/scim/v2/Groups": scimCreateGroup, "GET /api/scim/v2/Groups/{id}": scimReadGroup,
		"PUT /api/scim/v2/Groups/{id}": scimReplaceGroup, "PATCH /api/scim/v2/Groups/{id}": scimPatchGroup, "DELETE /api/scim/v2/Groups/{id}": scimDeleteGroup,
	} {
		mux.HandleFunc(pattern, h)
	}
	token := scimPrefix + randomHex(32)
	d.exec(`insert into scim_tokens (workspace_id, token_hash) values ($1, $2)`, d.ws, tokenHash(token))
	return &scimClient{t: t, mux: mux, token: token}
}

func (c *scimClient) do(method, path, body string) (int, map[string]any) {
	c.t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+c.token)
	if body != "" {
		req.Header.Set("Content-Type", "application/scim+json; charset=utf-8")
	}
	rec := httptest.NewRecorder()
	c.mux.ServeHTTP(rec, req)
	out := map[string]any{}
	json.Unmarshal(rec.Body.Bytes(), &out)
	if ct := rec.Header().Get("Content-Type"); rec.Body.Len() > 0 && ct != "application/scim+json" {
		c.t.Errorf("%s %s answered %q", method, path, ct)
	}
	return rec.Code, out
}

func listed(out map[string]any) []map[string]any {
	var list []map[string]any
	for _, r := range out["Resources"].([]any) {
		list = append(list, r.(map[string]any))
	}
	return list
}

func TestSCIMAsOktaSpeaksIt(t *testing.T) {
	d := newDirectoryWorld(t)
	c := newSCIM(t, d)
	address := "isaac." + randomHex(3) + "@example.test"

	// Okta looks for the person before it makes them
	status, out := c.do("GET", `/api/scim/v2/Users?filter=userName%20eq%20%22`+address+`%22&startIndex=1&count=100`, "")
	if status != 200 || out["totalResults"].(float64) != 0 || len(out["Resources"].([]any)) != 0 {
		t.Fatalf("nobody yet: %d %v", status, out)
	}
	status, out = c.do("POST", "/api/scim/v2/Users", strings.ReplaceAll(`{
	  "schemas": ["urn:ietf:params:scim:schemas:core:2.0:User"],
	  "userName": "ADDR",
	  "name": {"givenName": "Isaac", "familyName": "Brock"},
	  "emails": [{"primary": true, "value": "ADDR", "type": "work"}],
	  "displayName": "Isaac Brock", "locale": "en-US", "externalId": "00ujl29u0le5T6Aj10h7",
	  "groups": [], "password": "1mz050nq", "active": true}`, "ADDR", address))
	if status != 201 || out["id"] == nil || out["active"] != true || out["userName"] != address {
		t.Fatalf("made: %d %v", status, out)
	}
	id := out["id"].(string)
	var isaac int64
	var hash string
	if err := db.DB.QueryRow(`select id, hash from users where email = $1`, address).Scan(&isaac, &hash); err != nil {
		t.Fatal(err)
	}
	d.users = append(d.users, isaac)
	if d.role(isaac) != "member" || hash != "!" {
		t.Errorf("Isaac is a member %q with no password %q", d.role(isaac), hash)
	}
	// found the way Okta finds him
	status, out = c.do("GET", `/api/scim/v2/Users?filter=userName%20eq%20%22`+strings.ToUpper(address)+`%22`, "")
	if status != 200 || len(listed(out)) != 1 || listed(out)[0]["id"] != id {
		t.Errorf("found: %d %v", status, out)
	}
	// a second with the same userName is refused as the standard says
	status, out = c.do("POST", "/api/scim/v2/Users", `{"userName": "`+address+`"}`)
	if status != 409 || out["scimType"] != "uniqueness" {
		t.Errorf("twice: %d %v", status, out)
	}
	// deactivated: no path, an object
	status, out = c.do("PATCH", "/api/scim/v2/Users/"+id, `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[{"op":"replace","value":{"active":false}}]}`)
	if status != 200 || out["active"] != false || d.role(isaac) != "away:directory" {
		t.Errorf("deactivated: %d %v %q", status, out["active"], d.role(isaac))
	}
	// and back, by a PUT of the whole of him
	status, out = c.do("PUT", "/api/scim/v2/Users/"+id, `{"schemas":["urn:ietf:params:scim:schemas:core:2.0:User"],"userName":"`+address+`",
	  "name":{"givenName":"Isaac","familyName":"Brock"},"displayName":"Isaac B.","emails":[{"primary":true,"value":"`+address+`","type":"work"}],"active":true}`)
	if status != 200 || out["active"] != true || d.role(isaac) != "member" || shownName(isaac) != "Isaac B." {
		t.Errorf("back: %d %v %q %q", status, out["active"], d.role(isaac), shownName(isaac))
	}

	// a group, a rule that names it, and a member added and taken out
	d.exec(`insert into channel_members (channel_id, user_id) values ($1, $2) on conflict do nothing`, d.vault, d.owner)
	d.exec(`insert into directory_rules (workspace_id, group_name, role, rooms, created_by) values ($1, 'Test SCIMv2', 'admin', $2, $3)`, d.ws, []int64{d.vault}, d.owner)
	status, out = c.do("POST", "/api/scim/v2/Groups", `{"schemas":["urn:ietf:params:scim:schemas:core:2.0:Group"],"displayName":"Test SCIMv2","members":[]}`)
	if status != 201 || out["id"] == nil {
		t.Fatalf("a group: %d %v", status, out)
	}
	group := out["id"].(string)
	status, out = c.do("PATCH", "/api/scim/v2/Groups/"+group, `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[
	  {"op":"add","path":"members","value":[{"value":"`+id+`","display":"`+address+`"}]}]}`)
	if status != 200 || len(out["members"].([]any)) != 1 {
		t.Errorf("a member added: %d %v", status, out)
	}
	if !eventually(func() bool { return d.role(isaac) == "admin" && d.in(d.vault, isaac) }) {
		t.Errorf("Isaac, in the group a rule names: %q vault %v", d.role(isaac), d.in(d.vault, isaac))
	}
	var handle string
	db.DB.QueryRow(`select u.handle from user_groups u join scim_groups g on g.group_id = u.id where g.id = $1`, group).Scan(&handle)
	if handle != "test-scimv2" {
		t.Errorf("the group is called @%s", handle)
	}
	status, _ = c.do("PATCH", "/api/scim/v2/Groups/"+group, `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[
	  {"op":"remove","path":"members[value eq \"`+id+`\"]"}]}`)
	if status != 200 || !eventually(func() bool { return d.role(isaac) == "member" && !d.in(d.vault, isaac) }) {
		t.Errorf("Isaac, out of the group: %d %q vault %v", status, d.role(isaac), d.in(d.vault, isaac))
	}
	status, out = c.do("GET", `/api/scim/v2/Groups?filter=displayName%20eq%20%22test%20scimv2%22`, "")
	if status != 200 || len(listed(out)) != 1 {
		t.Errorf("the group found by name: %d %v", status, out)
	}
	if status, _ = c.do("DELETE", "/api/scim/v2/Groups/"+group, ""); status != 204 {
		t.Errorf("the group deleted: %d", status)
	}
	if status, _ = c.do("GET", "/api/scim/v2/Groups/"+group, ""); status != 404 {
		t.Errorf("the group read after: %d", status)
	}
	// Okta never deletes; others do: put away, and gone from the list
	if status, _ = c.do("DELETE", "/api/scim/v2/Users/"+id, ""); status != 204 || d.role(isaac) != "away:directory" {
		t.Errorf("deleted: %d %q", status, d.role(isaac))
	}
	if status, _ = c.do("GET", "/api/scim/v2/Users/"+id, ""); status != 404 {
		t.Errorf("read after: %d", status)
	}
}

func TestSCIMAsEntraSpeaksIt(t *testing.T) {
	d := newDirectoryWorld(t)
	c := newSCIM(t, d)
	// somebody already in the workspace, found by the address Entra knows
	member := d.user("Mia", false)
	d.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, d.ws, member)
	var mia string
	db.DB.QueryRow(`select email from users where id = $1`, member).Scan(&mia)
	// not while the address is one nobody confirmed: whoever typed it may
	// not be its owner
	status, out := c.do("GET", `/api/scim/v2/Users?filter=userName+eq+%22`+mia+`%22`, "")
	if status != 200 || len(listed(out)) != 0 {
		t.Fatalf("Mia, adopted at an address she never confirmed: %d %v", status, out)
	}
	d.exec(`update users set email_verified_at = now() where id = $1`, member)
	status, out = c.do("GET", `/api/scim/v2/Users?filter=userName+eq+%22`+mia+`%22`, "")
	if status != 200 || len(listed(out)) != 1 || listed(out)[0]["active"] != true {
		t.Fatalf("Mia, adopted: %d %v", status, out)
	}
	id := listed(out)[0]["id"].(string)
	// Entra's capitals and its boolean in a string
	status, out = c.do("PATCH", "/api/scim/v2/Users/"+id, `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[
	  {"op":"Replace","path":"active","value":"False"},
	  {"op":"Replace","path":"emails[type eq \"work\"].value","value":"someone.else@example.test"},
	  {"op":"Add","path":"urn:ietf:params:scim:schemas:extension:enterprise:2.0:User:department","value":"Sales"}]}`)
	if status != 200 || d.role(member) != "away:directory" {
		t.Errorf("Mia, made inactive: %d %v %q", status, out, d.role(member))
	}
	// the address the provider sent is kept as it sent it; the account's is
	// never the directory's to change
	var still string
	db.DB.QueryRow(`select email from users where id = $1`, member).Scan(&still)
	if still != mia || out["emails"].([]any)[0].(map[string]any)["value"] != "someone.else@example.test" {
		t.Errorf("the account's address is %q, the directory's %v", still, out["emails"])
	}
	// somebody of this server who is not in the workspace is not pulled in
	outsider := d.user("Oto", false)
	var oto string
	db.DB.QueryRow(`select email from users where id = $1`, outsider).Scan(&oto)
	status, out = c.do("POST", "/api/scim/v2/Users", `{"schemas":["urn:ietf:params:scim:schemas:core:2.0:User","urn:ietf:params:scim:schemas:extension:enterprise:2.0:User"],
	  "externalId":"0a21f0f2-8d2a-4f8e-bf98-7363c4aed4ef","userName":"`+oto+`","active":true,
	  "emails":[{"primary":true,"type":"work","value":"`+oto+`"}],"name":{"formatted":"givenName familyName","familyName":"familyName","givenName":"givenName"}}`)
	if status != 409 || out["scimType"] != "uniqueness" || d.role(outsider) != "" {
		t.Errorf("Oto, of this server and not of the workspace: %d %v %q", status, out, d.role(outsider))
	}
	status, out = c.do("GET", `/api/scim/v2/Users?filter=userName+eq+%22`+oto+`%22`, "")
	if status != 200 || len(listed(out)) != 0 {
		t.Errorf("Oto is not found either: %v", out)
	}
	// Entra asks of a group with no members, and whether somebody is in it
	status, out = c.do("POST", "/api/scim/v2/Groups", `{"externalId":"8aa1a0c0-c4c3-4bc0-b4a5-2ef676900159","displayName":"Group1DisplayName","schemas":["urn:ietf:params:scim:schemas:core:2.0:Group"],"meta":{"resourceType":"Group"}}`)
	if status != 201 {
		t.Fatalf("Entra's group: %d %v", status, out)
	}
	group := out["id"].(string)
	c.do("PATCH", "/api/scim/v2/Groups/"+group, `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[{"op":"Add","path":"members","value":[{"$ref":null,"value":"`+id+`"}]}]}`)
	status, out = c.do("GET", `/api/scim/v2/Groups?excludedAttributes=members&filter=id+eq+%22`+group+`%22+and+members+eq+%22`+id+`%22`, "")
	if status != 200 || len(listed(out)) != 1 || listed(out)[0]["members"] != nil {
		t.Errorf("is Mia in the group: %d %v", status, out)
	}
	status, out = c.do("GET", `/api/scim/v2/Groups?filter=displayName+eq+%22Group1DisplayName%22&excludedAttributes=members`, "")
	if status != 200 || len(listed(out)) != 1 {
		t.Errorf("the group by name: %v", out)
	}
	// what Entra reads before it starts
	for _, path := range []string{"/api/scim/v2/ServiceProviderConfig", "/api/scim/v2/ResourceTypes", "/api/scim/v2/Schemas"} {
		if status, _ := c.do("GET", path, ""); status != 200 {
			t.Errorf("%s: %d", path, status)
		}
	}
	status, out = c.do("GET", `/api/scim/v2/Users?filter=userName+or+x`, "")
	if status != 400 || out["scimType"] != "invalidFilter" {
		t.Errorf("a filter that is not one: %d %v", status, out)
	}
}

func TestSCIMOpensNothingWithoutItsToken(t *testing.T) {
	d := newDirectoryWorld(t)
	c := newSCIM(t, d)
	other := newDirectoryWorld(t)
	theirs := newSCIM(t, other)
	someone := "nina." + randomHex(3) + "@example.test"
	status, out := theirs.do("POST", "/api/scim/v2/Users", `{"userName":"`+someone+`"}`)
	if status != 201 {
		t.Fatalf("made in the other workspace: %d %v", status, out)
	}
	var nina int64
	db.DB.QueryRow(`select id from users where email = $1`, someone).Scan(&nina)
	d.users = append(d.users, nina)
	// one workspace's token reads nothing of another's
	if status, _ := c.do("GET", "/api/scim/v2/Users/"+out["id"].(string), ""); status != 404 {
		t.Errorf("another workspace's person: %d", status)
	}
	if status, out := c.do("GET", `/api/scim/v2/Users?filter=userName+eq+%22`+someone+`%22`, ""); status != 200 || len(listed(out)) != 0 {
		t.Errorf("found from another workspace: %v", out)
	}
	for what, token := range map[string]string{"no token": "", "a bot's": "pz_" + randomHex(24), "a made-up one": scimPrefix + randomHex(32)} {
		c.token = token
		if status, _ := c.do("GET", "/api/scim/v2/Users", ""); status != 401 {
			t.Errorf("%s: %d", what, status)
		}
	}
	// a token withdrawn opens nothing
	c.token = theirs.token
	other.exec(`delete from scim_tokens where workspace_id = $1`, other.ws)
	if status, _ := c.do("GET", "/api/scim/v2/Users", ""); status != 401 {
		t.Errorf("a withdrawn token: %d", status)
	}
	// and with SCIM off, nothing answers
	directoryConf.scim = false
	if status, _ := c.do("GET", "/api/scim/v2/Users", ""); status != 404 {
		t.Errorf("SCIM off: %d", status)
	}
}

func shownName(id int64) string {
	var name string
	db.DB.QueryRow(`select display_name from users where id = $1`, id).Scan(&name)
	return name
}

func eventually(ok func() bool) bool {
	for i := 0; i < 50; i++ {
		if ok() {
			return true
		}
		time.Sleep(100 * time.Millisecond)
	}
	return false
}

// The rooms of a rule are checked again each time it is applied: a room
// archived since, made private where its writer is not, or whose writer is
// no longer an admin, lets nobody new in, and is said once in the log and
// on the page; somebody the rule let in before is not taken out for it.
func TestARuleSkipsTheRoomsItNoLongerOpens(t *testing.T) {
	d := newDirectoryWorld(t)
	admin := d.user("Adele", false)
	d.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'admin')`, d.ws, admin)
	d.exec(`insert into channel_members (channel_id, user_id) values ($1, $2)`, d.vault, admin)
	lounge := d.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'lounge', 'lounge', 'public') returning id`, d.ws)
	d.exec(`insert into directory_rules (workspace_id, group_name, role, rooms, created_by) values ($1, 'Engineering', 'member', $2, $3)`,
		d.ws, []int64{d.eng, d.vault, lounge}, admin)
	ada, bea := d.user("Ada", false), d.user("Bea", false)
	d.invite(ada)
	d.invite(bea)

	d.signIn(ada, "ada", "Engineering")
	if !d.in(d.eng, ada) || !d.in(d.vault, ada) || !d.in(lounge, ada) {
		t.Fatalf("Ada, before anything changed: eng %v vault %v lounge %v", d.in(d.eng, ada), d.in(d.vault, ada), d.in(lounge, ada))
	}
	// since: the lounge archived, #eng made private with nobody of the
	// rule's in it, and the writer of the rule an admin no more
	d.exec(`update channels set archived_at = now() where id = $1`, lounge)
	d.exec(`update channels set kind = 'private' where id = $1`, d.eng)
	d.exec(`update memberships set role = 'member' where workspace_id = $1 and user_id = $2`, d.ws, admin)

	rules, err := rulesOf(d.ctx, db.DB, d.ws)
	if err != nil || len(rules) != 1 || len(rules[0].Rooms) != 0 || len(rules[0].Stale) != 3 {
		t.Fatalf("the rule as it applies now: %+v %v", rules, err)
	}
	d.signIn(bea, "bea", "Engineering")
	if d.role(bea) != "member" || d.in(d.eng, bea) || d.in(d.vault, bea) || d.in(lounge, bea) {
		t.Errorf("Bea, let into rooms the rule no longer opens: %q eng %v vault %v lounge %v", d.role(bea), d.in(d.eng, bea), d.in(d.vault, bea), d.in(lounge, bea))
	}
	d.signIn(ada, "ada", "Engineering")
	if !d.in(d.eng, ada) || !d.in(d.vault, ada) {
		t.Errorf("Ada, taken out of what the rule gave her before: eng %v vault %v", d.in(d.eng, ada), d.in(d.vault, ada))
	}
	// the page says which rooms it no longer opens
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/w/{workspace}/directory", readDirectory)
	view := httptest.NewRecorder()
	mux.ServeHTTP(view, borgo.WithSession(httptest.NewRequest("GET", "/api/w/"+d.slug+"/directory", nil), Me{UserID: d.owner}))
	var got DirectoryView
	if err := json.Unmarshal(view.Body.Bytes(), &got); err != nil || len(got.Rules) != 1 {
		t.Fatalf("%d %s", view.Code, view.Body)
	}
	for _, room := range got.Rules[0].Rooms {
		if room.Opens {
			t.Errorf("the page says the rule opens #%s", room.Name)
		}
	}
	if len(got.Rules[0].Rooms) != 3 {
		t.Errorf("the page lists %d of the rule's rooms", len(got.Rules[0].Rooms))
	}

	// the writer an admin again and in the vault: it opens again, and the
	// rule saved again by an admin is checked by that admin's hand
	d.exec(`update memberships set role = 'admin' where workspace_id = $1 and user_id = $2`, d.ws, admin)
	d.signIn(bea, "bea", "Engineering")
	if !d.in(d.vault, bea) || d.in(d.eng, bea) {
		t.Errorf("Bea, once the writer may again: vault %v eng %v", d.in(d.vault, bea), d.in(d.eng, bea))
	}
}

// The shapes Microsoft Entra ID sends, from its provisioning documentation
// and its SCIM validator, beyond the ones above: a userName that is not an
// address, the enterprise extension with a manager in it, roles, every
// attribute replaced by a path, the boolean as a string both ways, a group
// renamed by a path and its members taken away by value, and a person
// deleted and then asked for.
func TestSCIMEntraShapes(t *testing.T) {
	d := newDirectoryWorld(t)
	c := newSCIM(t, d)
	address := "test_user_" + randomHex(4) + "@example.test"
	status, out := c.do("POST", "/api/scim/v2/Users", `{
	  "schemas": ["urn:ietf:params:scim:schemas:core:2.0:User", "urn:ietf:params:scim:schemas:extension:enterprise:2.0:User"],
	  "externalId": "0a21f0f2-8d2a-4f8e-bf98-7363c4aed4ef",
	  "userName": "Test_User_ab6490ee-1e48-479e-a20b-2d77186b5dd1",
	  "active": true,
	  "addresses": [{"type": "work", "formatted": "1 Main St", "streetAddress": "1 Main St", "locality": "Redmond", "postalCode": "98052", "country": "US", "primary": true}],
	  "displayName": "displayName",
	  "emails": [{"primary": true, "type": "work", "value": "`+address+`"}],
	  "meta": {"resourceType": "User"},
	  "name": {"formatted": "givenName familyName", "familyName": "familyName", "givenName": "givenName"},
	  "phoneNumbers": [{"type": "work", "value": "+1 555 0100"}],
	  "roles": [],
	  "title": "Engineer",
	  "urn:ietf:params:scim:schemas:extension:enterprise:2.0:User": {"department": "Engineering", "employeeNumber": "123", "manager": {"value": "26118915-6090-4610-87e4-49d8ca9f808d"}}}`)
	if status != 201 || out["id"] == nil {
		t.Fatalf("Entra's user: %d %v", status, out)
	}
	id := out["id"].(string)
	var who int64
	if err := db.DB.QueryRow(`select id from users where email = $1`, address).Scan(&who); err != nil {
		t.Fatalf("the account is not made for the work address: %v", err)
	}
	d.users = append(d.users, who)
	if d.role(who) != "member" {
		t.Errorf("Entra's user is %q", d.role(who))
	}
	// found by its userName and its externalId, as Entra looks
	for _, q := range []string{`userName+eq+%22Test_User_ab6490ee-1e48-479e-a20b-2d77186b5dd1%22`, `externalId+eq+%220a21f0f2-8d2a-4f8e-bf98-7363c4aed4ef%22`} {
		status, out = c.do("GET", "/api/scim/v2/Users?filter="+q, "")
		if status != 200 || len(listed(out)) != 1 || listed(out)[0]["id"] != id {
			t.Errorf("found by %s: %d %v", q, status, out)
		}
	}
	// every attribute by its path, the manager and the roles beside them
	status, out = c.do("PATCH", "/api/scim/v2/Users/"+id, `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[
	  {"op":"Replace","path":"userName","value":"Test_User_renamed"},
	  {"op":"Replace","path":"displayName","value":"Renamed User"},
	  {"op":"Replace","path":"name.givenName","value":"Renamed"},
	  {"op":"Replace","path":"name.familyName","value":"User"},
	  {"op":"Replace","path":"name.formatted","value":"Renamed User"},
	  {"op":"Replace","path":"externalId","value":"ext-2"},
	  {"op":"Replace","path":"title","value":"Lead"},
	  {"op":"Add","path":"roles","value":[{"primary":"True","type":"WindowsAzureActiveDirectoryRole","value":"Admin"}]},
	  {"op":"Add","path":"urn:ietf:params:scim:schemas:extension:enterprise:2.0:User:manager","value":"26118915-6090-4610-87e4-49d8ca9f808d"},
	  {"op":"Remove","path":"urn:ietf:params:scim:schemas:extension:enterprise:2.0:User:manager"},
	  {"op":"Replace","path":"phoneNumbers[type eq \"work\"].value","value":"+1 555 0101"},
	  {"op":"Replace","path":"addresses[type eq \"work\"].locality","value":"Seattle"}]}`)
	if status != 200 || out["userName"] != "Test_User_renamed" || out["externalId"] != "ext-2" || out["displayName"] != "Renamed User" {
		t.Fatalf("Entra's patch by paths: %d %v", status, out)
	}
	if name, _ := out["name"].(map[string]any); name == nil || name["givenName"] != "Renamed" || name["familyName"] != "User" {
		t.Errorf("the name after the patch: %v", out["name"])
	}
	// the boolean as a string, both ways, with and without a path
	for _, c2 := range []struct{ ops, want string }{
		{`{"op":"Replace","path":"active","value":"False"}`, "away:directory"},
		{`{"op":"Replace","path":"active","value":"True"}`, "member"},
		{`{"op":"Replace","value":{"active":"false"}}`, "away:directory"},
		{`{"op":"replace","value":{"active":true}}`, "member"},
	} {
		status, out = c.do("PATCH", "/api/scim/v2/Users/"+id, `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[`+c2.ops+`]}`)
		if status != 200 || d.role(who) != c2.want {
			t.Errorf("%s: %d %v %q", c2.ops, status, out, d.role(who))
		}
	}

	// a group: made with a member, renamed by its path, the member taken
	// away by value as Entra sends it
	status, out = c.do("POST", "/api/scim/v2/Groups", `{"schemas":["urn:ietf:params:scim:schemas:core:2.0:Group"],"externalId":"`+randomHex(8)+`","displayName":"Entra Group `+randomHex(3)+`","members":[{"value":"`+id+`"}]}`)
	if status != 201 || len(out["members"].([]any)) != 1 {
		t.Fatalf("a group with a member: %d %v", status, out)
	}
	group := out["id"].(string)
	renamed := "Renamed Group " + randomHex(3)
	status, out = c.do("PATCH", "/api/scim/v2/Groups/"+group, `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[
	  {"op":"Replace","path":"displayName","value":"`+renamed+`"},
	  {"op":"Replace","path":"externalId","value":"grp-ext-2"}]}`)
	if status != 200 || out["displayName"] != renamed || out["externalId"] != "grp-ext-2" {
		t.Errorf("the group renamed: %d %v", status, out)
	}
	status, out = c.do("PATCH", "/api/scim/v2/Groups/"+group, `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[
	  {"op":"Remove","path":"members","value":[{"$ref":null,"value":"`+id+`"}]}]}`)
	if status != 200 && status != 204 {
		t.Errorf("a member taken away by value: %d %v", status, out)
	}
	status, out = c.do("GET", "/api/scim/v2/Groups/"+group, "")
	if status != 200 || len(asList(out["members"])) != 0 {
		t.Errorf("after the member went: %d %v", status, out)
	}

	// deleted, then asked for: gone, in SCIM's words
	if status, _ := c.do("DELETE", "/api/scim/v2/Users/"+id, ""); status != 204 {
		t.Errorf("deleted: %d", status)
	}
	status, out = c.do("GET", "/api/scim/v2/Users/"+id, "")
	if status != 404 || !strings.Contains(fmtAny(out["schemas"]), "urn:ietf:params:scim:api:messages:2.0:Error") || out["status"] != "404" {
		t.Errorf("a person deleted: %d %v", status, out)
	}
	status, out = c.do("PATCH", "/api/scim/v2/Users/"+id, `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[{"op":"Replace","path":"active","value":false}]}`)
	if status != 404 {
		t.Errorf("a patch of a person deleted: %d %v", status, out)
	}
}

// The shapes Okta sends, beyond the ones above: pages of people and groups
// as its import reads them, a group renamed by a value that carries its id,
// a member taken away by a path filter, a group replaced whole, and a
// filter on a userName with a quote in it.
func TestSCIMOktaShapes(t *testing.T) {
	d := newDirectoryWorld(t)
	c := newSCIM(t, d)
	var ids []string
	for i := 0; i < 3; i++ {
		address := "page" + strconv.Itoa(i) + "." + randomHex(3) + "@example.test"
		status, out := c.do("POST", "/api/scim/v2/Users", `{"schemas":["urn:ietf:params:scim:schemas:core:2.0:User"],"userName":"`+address+`",
		  "name":{"givenName":"Page","familyName":"`+strconv.Itoa(i)+`"},"emails":[{"primary":true,"value":"`+address+`","type":"work"}],
		  "displayName":"Page `+strconv.Itoa(i)+`","locale":"en-US","externalId":"00u`+randomHex(6)+`","groups":[],"password":"`+randomHex(6)+`","active":true}`)
		if status != 201 {
			t.Fatalf("made %d: %d %v", i, status, out)
		}
		ids = append(ids, out["id"].(string))
		var who int64
		db.DB.QueryRow(`select id from users where email = $1`, address).Scan(&who)
		d.users = append(d.users, who)
	}
	// pages, as Okta's import reads them
	seen := map[string]bool{}
	for start := 1; start <= 3; start += 2 {
		status, out := c.do("GET", "/api/scim/v2/Users?startIndex="+strconv.Itoa(start)+"&count=2", "")
		if status != 200 || out["totalResults"].(float64) != 3 || out["startIndex"].(float64) != float64(start) || out["itemsPerPage"].(float64) != float64(len(listed(out))) {
			t.Fatalf("page at %d: %d %v", start, status, out)
		}
		for _, r := range listed(out) {
			seen[r["id"].(string)] = true
		}
	}
	if len(seen) != 3 {
		t.Errorf("the pages hold %d of the three", len(seen))
	}
	// a count of nothing is the total alone; a start before the first is the first
	if status, out := c.do("GET", "/api/scim/v2/Users?count=0", ""); status != 200 || out["totalResults"].(float64) != 3 || len(asList(out["Resources"])) != 0 {
		t.Errorf("count=0: %d %v", status, out)
	}
	if status, out := c.do("GET", "/api/scim/v2/Users?startIndex=0&count=1", ""); status != 200 || out["startIndex"].(float64) != 1 || len(listed(out)) != 1 {
		t.Errorf("startIndex=0: %d %v", status, out)
	}
	// a quote in the name looked for is part of it
	if status, out := c.do("GET", `/api/scim/v2/Users?filter=userName%20eq%20%22o%5C%22brien%40example.test%22`, ""); status != 200 || len(listed(out)) != 0 {
		t.Errorf("a quoted quote: %d %v", status, out)
	}

	// a group with two members, renamed as Okta renames, one member taken
	// away by a path filter, then replaced whole
	name := "Okta Group " + randomHex(3)
	status, out := c.do("POST", "/api/scim/v2/Groups", `{"schemas":["urn:ietf:params:scim:schemas:core:2.0:Group"],"displayName":"`+name+`","members":[{"value":"`+ids[0]+`","display":"a"},{"value":"`+ids[1]+`","display":"b"}]}`)
	if status != 201 {
		t.Fatalf("Okta's group: %d %v", status, out)
	}
	group := out["id"].(string)
	renamed := name + " renamed"
	status, out = c.do("PATCH", "/api/scim/v2/Groups/"+group, `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[{"op":"replace","value":{"id":"`+group+`","displayName":"`+renamed+`"}}]}`)
	if status != 200 || out["displayName"] != renamed {
		t.Errorf("renamed by a value with its id: %d %v", status, out)
	}
	status, out = c.do("PATCH", "/api/scim/v2/Groups/"+group, `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[{"op":"remove","path":"members[value eq \"`+ids[0]+`\"]"}]}`)
	if status != 200 && status != 204 {
		t.Errorf("a member taken away by a path filter: %d %v", status, out)
	}
	status, out = c.do("GET", "/api/scim/v2/Groups/"+group, "")
	if members := asList(out["members"]); len(members) != 1 || members[0].(map[string]any)["value"] != ids[1] {
		t.Errorf("after the filter: %v", out["members"])
	}
	status, out = c.do("PUT", "/api/scim/v2/Groups/"+group, `{"schemas":["urn:ietf:params:scim:schemas:core:2.0:Group"],"id":"`+group+`","displayName":"`+renamed+`","members":[{"value":"`+ids[2]+`","display":"c"}]}`)
	if members := asList(out["members"]); status != 200 || len(members) != 1 || members[0].(map[string]any)["value"] != ids[2] {
		t.Errorf("replaced whole: %d %v", status, out)
	}
	// the groups, a page at a time, and by name
	status, out = c.do("GET", "/api/scim/v2/Groups?startIndex=1&count=100", "")
	if status != 200 || out["totalResults"].(float64) != 1 {
		t.Errorf("the groups: %d %v", status, out)
	}
	status, out = c.do("GET", `/api/scim/v2/Groups?filter=displayName%20eq%20%22`+strings.ReplaceAll(renamed, " ", "%20")+`%22`, "")
	if status != 200 || len(listed(out)) != 1 {
		t.Errorf("the group by name: %d %v", status, out)
	}
}

func asList(v any) []any {
	list, _ := v.([]any)
	return list
}

func fmtAny(v any) string {
	raw, _ := json.Marshal(v)
	return string(raw)
}

// The rest of what the two send that a SCIM server is let to get wrong:
// operators and attributes in any case, a boolean as a string when the
// person is made, an address added by a path filter, every member taken
// away at once, a person replaced whole as inactive, and a group deleted.
func TestSCIMLooserShapes(t *testing.T) {
	d := newDirectoryWorld(t)
	c := newSCIM(t, d)
	address := "loose." + randomHex(3) + "@example.test"
	status, out := c.do("POST", "/api/scim/v2/Users", `{"schemas":["urn:ietf:params:scim:schemas:core:2.0:User"],"userName":"`+address+`","active":"True",
	  "emails":[{"primary":"true","type":"work","value":"`+address+`"}]}`)
	if status != 201 || out["active"] != true {
		t.Fatalf("made with strings for booleans: %d %v", status, out)
	}
	id := out["id"].(string)
	var who int64
	db.DB.QueryRow(`select id from users where email = $1`, address).Scan(&who)
	d.users = append(d.users, who)
	status, out = c.do("GET", `/api/scim/v2/Users?filter=UserName+EQ+%22`+strings.ToUpper(address)+`%22`, "")
	if status != 200 || len(listed(out)) != 1 {
		t.Errorf("an operator and an attribute in capitals: %d %v", status, out)
	}
	status, out = c.do("PATCH", "/api/scim/v2/Users/"+id, `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[
	  {"op":"Add","path":"emails[type eq \"work\"].value","value":"added.`+address+`"}]}`)
	if status != 200 || fmtAny(out["emails"]) == "null" || !strings.Contains(fmtAny(out["emails"]), "added.") {
		t.Errorf("an address added by a path filter: %d %v", status, out)
	}
	// replaced whole, inactive: put away
	status, out = c.do("PUT", "/api/scim/v2/Users/"+id, `{"schemas":["urn:ietf:params:scim:schemas:core:2.0:User"],"id":"`+id+`","userName":"`+address+`","active":false,
	  "emails":[{"primary":true,"type":"work","value":"`+address+`"}]}`)
	if status != 200 || out["active"] != false || d.role(who) != "away:directory" {
		t.Errorf("replaced whole, inactive: %d %v %q", status, out["active"], d.role(who))
	}
	c.do("PATCH", "/api/scim/v2/Users/"+id, `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[{"op":"Replace","path":"active","value":true}]}`)

	other := "loose2." + randomHex(3) + "@example.test"
	_, made := c.do("POST", "/api/scim/v2/Users", `{"userName":"`+other+`"}`)
	var who2 int64
	db.DB.QueryRow(`select id from users where email = $1`, other).Scan(&who2)
	d.users = append(d.users, who2)
	status, out = c.do("POST", "/api/scim/v2/Groups", `{"displayName":"Loose `+randomHex(3)+`","members":[{"value":"`+id+`"},{"value":"`+made["id"].(string)+`"}]}`)
	if status != 201 || len(asList(out["members"])) != 2 {
		t.Fatalf("a group of two: %d %v", status, out)
	}
	group := out["id"].(string)
	status, out = c.do("PATCH", "/api/scim/v2/Groups/"+group, `{"schemas":["urn:ietf:params:scim:api:messages:2.0:PatchOp"],"Operations":[{"op":"Remove","path":"members"}]}`)
	if status != 200 && status != 204 {
		t.Errorf("every member taken away: %d %v", status, out)
	}
	if _, out = c.do("GET", "/api/scim/v2/Groups/"+group, ""); len(asList(out["members"])) != 0 {
		t.Errorf("after every member went: %v", out["members"])
	}
	if status, _ := c.do("DELETE", "/api/scim/v2/Groups/"+group, ""); status != 204 {
		t.Errorf("the group deleted: %d", status)
	}
	if status, _ := c.do("GET", "/api/scim/v2/Groups/"+group, ""); status != 404 {
		t.Errorf("a group deleted, asked for: %d", status)
	}
}
