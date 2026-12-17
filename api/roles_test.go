package api

import (
	"database/sql"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/access"
)

// Roles of a workspace's own, and the moderators of a room: what each
// capability opens, and - the other half - what no role and no moderator's
// name ever reaches: an owner's action, an admin's name, a private room
// they are not in, what attack round A13 hides.
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run Roles -v

type rolesWorld struct {
	*roomWorld
	// another member, and an admin to be left alone
	rita int64
}

func newRolesWorld(t *testing.T) *rolesWorld {
	rw := &rolesWorld{roomWorld: newRoomWorld(t)}
	rw.rita = rw.user("Rita", false)
	rw.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, rw.ws, rw.rita)
	return rw
}

func (rw *rolesWorld) url(path string) string { return "/api/w/" + rw.slug + path }

// a role defined by the owner through the api, given to somebody through it
func (rw *rolesWorld) role(name string, caps ...access.Permission) int64 {
	rw.t.Helper()
	names := []string{}
	for _, c := range caps {
		names = append(names, string(c))
	}
	out := callAt(rw.t, defineRole, "POST /api/w/{workspace}/roles", rw.url("/roles"), rw.me(rw.owner), RoleForm{Name: name, Capabilities: names})
	if out.Code != http.StatusCreated {
		rw.t.Fatalf("define %s: %d %s", name, out.Code, out.Body)
	}
	return decode[CustomRole](rw.t, out).ID
}

func (rw *rolesWorld) give(user int64, roles ...int64) *http.Response {
	rw.t.Helper()
	if roles == nil {
		roles = []int64{}
	}
	return callAt(rw.t, setMemberRoles, "PUT /api/w/{workspace}/members/{user}/roles", rw.url("/members/"+itoa(user)+"/roles"), rw.me(rw.owner), MemberRoles{RoleIDs: roles}).Result()
}

func (rw *rolesWorld) logged(kind string, subject int64) int {
	return countOf(rw.t, `select count(*) from security_events where workspace_id = $1 and kind = $2 and (subject_id = $3 or $3 = 0)`, rw.ws, kind, subject)
}

func TestRolesEachCapabilityOpensItsRoute(t *testing.T) {
	rw := newRolesWorld(t)
	type route struct {
		cap     access.Permission
		pattern string
		path    string
		handler http.HandlerFunc
		body    any
	}
	routes := []route{
		{access.ReadRecord, "GET /api/w/{workspace}/actions", "/actions", listActions, nil},
		{access.SeeStatistics, "GET /api/w/{workspace}/statistics", "/statistics", workspaceStatistics, nil},
		{access.ManageIntegrations, "GET /api/w/{workspace}/integrations", "/integrations", listIntegrations, nil},
		{access.HandleReports, "GET /api/w/{workspace}/reports", "/reports", listReports, nil},
	}
	for _, rt := range routes {
		// no role: refused
		if out := callAt(t, rt.handler, rt.pattern, rw.url(rt.path), rw.me(rw.member), rt.body); out.Code != http.StatusForbidden {
			t.Errorf("%s without a role: %d", rt.path, out.Code)
		}
		// a role with every other capability: refused still (a room's
		// reports are its moderators', and a role that moderates rooms opens
		// the reports of those rooms: that is said apart, in Moderators)
		others := []access.Permission{}
		for _, p := range access.Capabilities {
			if p != rt.cap && !(rt.cap == access.HandleReports && p == access.ModerateRooms) {
				others = append(others, p)
			}
		}
		rest := rw.role("all but "+string(rt.cap), others...)
		rw.give(rw.member, rest)
		if out := callAt(t, rt.handler, rt.pattern, rw.url(rt.path), rw.me(rw.member), rt.body); out.Code != http.StatusForbidden {
			t.Errorf("%s with every other capability: %d", rt.path, out.Code)
		}
		// the one capability: opened
		one := rw.role("only "+string(rt.cap), rt.cap)
		rw.give(rw.member, one)
		if out := callAt(t, rt.handler, rt.pattern, rw.url(rt.path), rw.me(rw.member), rt.body); out.Code != http.StatusOK {
			t.Errorf("%s with its capability: %d %s", rt.path, out.Code, out.Body)
		}
		rw.give(rw.member)
	}

	// the five a workspace sets a level for, kept for the admins
	for _, p := range []access.Permission{access.Invite, access.OpenPrivateRoom, access.Pin, access.AddEmoji} {
		rw.exec(`insert into workspace_permissions (workspace_id, permission, level) values ($1, $2, 'admins')`, rw.ws, string(p))
	}
	m := Membership{WorkspaceID: rw.ws, UserID: rw.member, Role: RoleMember}
	for _, p := range []access.Permission{access.Invite, access.OpenPrivateRoom, access.Pin, access.AddEmoji} {
		if ok, _ := may(rw.ctx, m, p, nil); ok {
			t.Errorf("a member holds %s kept for the admins", p)
		}
		rw.give(rw.member, rw.role("may "+string(p), p))
		if ok, err := may(rw.ctx, m, p, nil); !ok || err != nil {
			t.Errorf("a member with a role that holds %s does not: %v", p, err)
		}
		rw.give(rw.member)
	}

	// groups: made by the role, never the provider's (A4)
	rw.give(rw.member, rw.role("groups", access.ManageGroups))
	made := callAt(t, createGroup, "POST /api/w/{workspace}/groups", rw.url("/groups"), rw.me(rw.member), GroupForm{Handle: "support", Name: "Support", UserIDs: []int64{rw.member}})
	if made.Code != http.StatusOK && made.Code != http.StatusCreated {
		t.Errorf("a role that manages groups made none: %d %s", made.Code, made.Body)
	}
	staff := rw.id(`insert into user_groups (workspace_id, handle, name) values ($1, 'staff', 'Staff') returning id`, rw.ws)
	rw.exec(`insert into scim_groups (workspace_id, id, group_id, display_name) values ($1, $2, $3, 'Staff')`, rw.ws, randomHex(8), staff)
	if put := callAt(t, changeGroup, "PUT /api/w/{workspace}/groups/{id}", rw.url("/groups/"+itoa(staff)), rw.me(rw.member),
		GroupForm{Name: "Staff", UserIDs: []int64{rw.member}}); put.Code != http.StatusConflict {
		t.Errorf("a role changed the provider's group: %d", put.Code)
	}
}

// Every capability at once, and still: no owner's action, no admin named,
// no private room, nothing A13 hides.
func TestRolesNeverReach(t *testing.T) {
	rw := newRolesWorld(t)
	every := rw.role("Everything", access.Capabilities...)
	rw.give(rw.member, every)
	me := rw.me(rw.member)

	// the private room is not theirs: not read, not moderated, not added to
	if out := callAt(t, viewChannel, "GET /api/w/{workspace}/channels/{channel}", rw.url("/channels/"+itoa(rw.secret)), me, nil); out.Code != http.StatusNotFound {
		t.Errorf("a role read a private room it is not in: %d", out.Code)
	}
	if out := callAt(t, addChannelMember, "POST /api/w/{workspace}/channels/{channel}/members", rw.url("/channels/"+itoa(rw.secret)+"/members"), me, ChannelInvite{UserID: rw.member}); out.Code != http.StatusNotFound {
		t.Errorf("a role let itself into a private room: %d", out.Code)
	}
	if rw.in(rw.secret, rw.member) {
		t.Fatal("the role holder is in the private room")
	}

	// an admin is named by an owner, never by a role
	if out := callAt(t, changeRole, "POST /api/w/{workspace}/members/role", rw.url("/members/role"), me, RoleChange{Username: rw.me(rw.rita).Username, Role: RoleAdmin}); out.Code != http.StatusForbidden {
		t.Errorf("a role named an admin: %d", out.Code)
	}
	if out := callAt(t, changeRole, "POST /api/w/{workspace}/members/role", rw.url("/members/role"), me, RoleChange{Username: me.Username, Role: RoleAdmin}); out.Code != http.StatusForbidden {
		t.Errorf("a role made itself an admin: %d", out.Code)
	}
	if out := callAt(t, createInvite, "POST /api/w/{workspace}/invites", rw.url("/invites"), me, NewInvite{Role: RoleAdmin, Email: "new-admin-" + randomHex(3) + "@example.test"}); out.Code < 400 {
		t.Errorf("a role invited an admin: %d", out.Code)
	}
	if rw.role_(rw.rita) != "member" || rw.role_(rw.member) != "member" {
		t.Fatal("a role changed a level")
	}

	// roles are an owner's to define and give
	if out := callAt(t, defineRole, "POST /api/w/{workspace}/roles", rw.url("/roles"), me, RoleForm{Name: "Mine", Capabilities: []string{"invite"}}); out.Code != http.StatusForbidden {
		t.Errorf("a role defined a role: %d", out.Code)
	}
	if out := callAt(t, setMemberRoles, "PUT /api/w/{workspace}/members/{user}/roles", rw.url("/members/"+itoa(rw.rita)+"/roles"), me, MemberRoles{RoleIDs: []int64{every}}); out.Code != http.StatusForbidden {
		t.Errorf("a role gave a role: %d", out.Code)
	}
	// an owner's: the security log, the export, the permissions, the name
	for _, c := range []struct {
		pattern, path string
		h             http.HandlerFunc
		body          any
	}{
		{"GET /api/w/{workspace}/security", "/security", workspaceSecurityLog, nil},
		{"POST /api/w/{workspace}/exports", "/exports", requestExport, map[string]any{}},
		{"PUT /api/w/{workspace}/permissions", "/permissions", setPermission, PermissionChange{Permission: "invite", Level: "members"}},
		{"GET /api/w/{workspace}/permissions", "/permissions", readPermissions, nil},
		{"PATCH /api/w/{workspace}", "", renameWorkspace, map[string]string{"name": "Mine now"}},
		{"GET /api/w/{workspace}/directory", "/directory", readDirectory, nil},
		{"PUT /api/w/{workspace}/directory/rules", "/directory/rules", saveDirectoryRule, NewDirectoryRule{Group: "Mine", Role: "member", Roles: []int64{every}}},
	} {
		if out := callAt(t, c.h, c.pattern, rw.url(c.path), me, c.body); out.Code != http.StatusForbidden {
			t.Errorf("a role reached %s: %d", c.pattern, out.Code)
		}
	}
	// moderators are named by an admin
	if out := callAt(t, nameModerator, "POST /api/w/{workspace}/channels/{channel}/moderators", rw.url("/channels/"+itoa(rw.eng)+"/moderators"), me, ModeratorForm{UserID: rw.rita}); out.Code != http.StatusForbidden {
		t.Errorf("a role named a moderator: %d", out.Code)
	}

	// A13: the record and the integrations say "a private room", as to an
	// admin outside it
	room := Channel{ID: rw.secret, Kind: "private", Name: "vault"}
	r := borgo.WithSession(httptest.NewRequest("POST", "/", nil), rw.me(rw.owner))
	notedIn(r, rw.ws, "room-let-in", "@adele into #vault", "@adele into "+unnamedRoom, room)
	bot := rw.user("Hook", false)
	rw.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, rw.ws, bot)
	rw.exec(`update users set bot_of = $1 where id = $2`, rw.ws, bot)
	rw.exec(`insert into channel_members (channel_id, user_id) values ($1, $2)`, rw.secret, bot)
	hook := rw.id(`insert into webhooks (workspace_id, channel_id, user_id, token_hash, created_by) values ($1, $2, $3, $4, $5) returning id`, rw.ws, rw.secret, bot, tokenHash(randomHex(8)), rw.owner)
	log := callAt(t, listActions, "GET /api/w/{workspace}/actions", rw.url("/actions"), me, nil)
	if strings.Contains(log.Body.String(), "#vault") || !strings.Contains(log.Body.String(), unnamedRoom) {
		t.Errorf("a role reads the private room's name in the record: %s", log.Body)
	}
	list := decode[Integrations](t, callAt(t, listIntegrations, "GET /api/w/{workspace}/integrations", rw.url("/integrations"), me, nil))
	if len(list.Webhooks) != 1 || list.Webhooks[0].ChannelName != "" {
		t.Errorf("a role reads the private room of a hook: %+v", list.Webhooks)
	}
	// nor takes the hook out of it, nor the key of a bot inside it
	if out := callAt(t, deleteWebhook, "DELETE /api/w/{workspace}/webhooks/{id}", rw.url("/webhooks/"+itoa(hook)), me, nil); out.Code != http.StatusNotFound {
		t.Errorf("a role removed a hook of a private room it is not in: %d", out.Code)
	}
	rw.exec(`insert into api_tokens (user_id, workspace_id, token_hash, created_by) values ($1, $2, $3, $4)`, bot, rw.ws, tokenHash(randomHex(8)), rw.owner)
	if out := callAt(t, rollBotToken, "POST /api/w/{workspace}/bots/{id}/token", rw.url("/bots/"+itoa(bot)+"/token"), me, nil); out.Code != http.StatusNotFound {
		t.Errorf("a role took the key of a bot in a private room: %d %s", out.Code, out.Body)
	}
	// nor a hook of its own there
	if out := callAt(t, createWebhook, "POST /api/w/{workspace}/webhooks", rw.url("/webhooks"), me, NewWebhook{Name: "Mine", ChannelID: rw.secret}); out.Code != http.StatusNotFound {
		t.Errorf("a role made a hook in a private room: %d", out.Code)
	}

	// a report of the private room: read cut, never taken away from there
	msg := rw.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'in the vault') returning id`, rw.secret, rw.admin)
	report := rw.id(`insert into message_reports (workspace_id, channel_id, message_id, reporter_id, reporter_name, author_id, author_name, category, body, said_at)
	                 values ($1, $2, $3, $4, '@olga', $5, '@adele', 'spam', 'in the vault', now()) returning id`, rw.ws, rw.secret, msg, rw.owner, rw.admin)
	reports := decode[ReportList](t, callAt(t, listReports, "GET /api/w/{workspace}/reports", rw.url("/reports"), me, nil))
	if len(reports.Reports) != 1 || reports.Reports[0].Room != "" || reports.Reports[0].ChannelID != 0 || len(reports.Reports[0].Context) != 0 {
		t.Errorf("a role reads the report of a private room uncut: %+v", reports.Reports)
	}
	if out := callAt(t, decideReport, "POST /api/w/{workspace}/reports/{id}", rw.url("/reports/"+itoa(report)), me, ReportDecision{Status: "resolved", Remove: true}); out.Code != http.StatusForbidden {
		t.Errorf("a role took a message out of a private room: %d", out.Code)
	}
	if countOf(t, `select count(*) from messages where id = $1 and deleted_at is null`, msg) != 1 ||
		countOf(t, `select count(*) from message_reports where id = $1 and status = 'open'`, report) != 1 {
		t.Error("the message or the report changed")
	}

	// a guest given a role holds nothing: refused, and demoted, dropped
	if out := callAt(t, setMemberRoles, "PUT /api/w/{workspace}/members/{user}/roles", rw.url("/members/"+itoa(rw.guest)+"/roles"), rw.me(rw.owner), MemberRoles{RoleIDs: []int64{every}}); out.Code != http.StatusConflict {
		t.Errorf("a guest was given a role: %d", out.Code)
	}
	rw.exec(`insert into member_roles (workspace_id, user_id, role_id) values ($1, $2, $3)`, rw.ws, rw.guest, every)
	if ok, _ := may(rw.ctx, Membership{WorkspaceID: rw.ws, UserID: rw.guest, Role: RoleGuest}, access.ReadRecord, nil); ok {
		t.Error("a guest with a role written by hand reads the record")
	}
	if out := callAt(t, changeRole, "POST /api/w/{workspace}/members/role", rw.url("/members/role"), rw.me(rw.owner), RoleChange{Username: me.Username, Role: RoleGuest}); out.Code != http.StatusOK {
		t.Fatalf("demote: %d %s", out.Code, out.Body)
	}
	if countOf(t, `select count(*) from member_roles where workspace_id = $1 and user_id = $2`, rw.ws, rw.member) != 0 {
		t.Error("a member made a guest kept their roles")
	}
}

func (rw *rolesWorld) role_(user int64) string { return rw.directoryWorld.role(user) }

func TestRolesAreTheOwnersAndWrittenDown(t *testing.T) {
	rw := newRolesWorld(t)
	admin := rw.me(rw.admin)
	if out := callAt(t, defineRole, "POST /api/w/{workspace}/roles", rw.url("/roles"), admin, RoleForm{Name: "HR"}); out.Code != http.StatusForbidden {
		t.Errorf("an admin defined a role: %d", out.Code)
	}
	hr := rw.role("HR", access.Invite, access.ReadRecord)
	if out := callAt(t, defineRole, "POST /api/w/{workspace}/roles", rw.url("/roles"), rw.me(rw.owner), RoleForm{Name: "hr"}); out.Code != http.StatusConflict {
		t.Errorf("a second role of the same name: %d", out.Code)
	}
	for _, bad := range []RoleForm{{Name: ""}, {Name: strings.Repeat("x", 41)}, {Name: "ok", Capabilities: []string{"name-admins"}}, {Name: "ok", Capabilities: []string{"call-room"}}} {
		if out := callAt(t, defineRole, "POST /api/w/{workspace}/roles", rw.url("/roles"), rw.me(rw.owner), bad); out.Code != http.StatusBadRequest {
			t.Errorf("%+v: %d", bad, out.Code)
		}
	}
	if out := callAt(t, setMemberRoles, "PUT /api/w/{workspace}/members/{user}/roles", rw.url("/members/"+itoa(rw.rita)+"/roles"), admin, MemberRoles{RoleIDs: []int64{hr}}); out.Code != http.StatusForbidden {
		t.Errorf("an admin gave a role: %d", out.Code)
	}
	rw.give(rw.rita, hr)
	if rw.logged("roles.defined", 0) != 1 || rw.logged("roles.granted", rw.rita) != 1 {
		t.Error("the definition or the grant is not in the security log")
	}
	// the frame shows it on their card, to a member; the capabilities to them
	view := decode[WorkspaceView](t, callAt(t, viewWorkspace, "GET /api/w/{workspace}", rw.url(""), rw.me(rw.rita), nil))
	if !view.Can.ReadRecord || !view.Can.Invite || view.Can.HandleReports {
		t.Errorf("the frame says the role holds %+v", view.Can)
	}
	if len(view.Roles) != 1 || view.Roles[0].Name != "HR" || len(view.Roles[0].Holders) != 1 || view.Roles[0].Holders[0] != rw.rita {
		t.Errorf("the frame's roles: %+v", view.Roles)
	}
	// a guest sees the roles of the people they see, and Rita is not one
	if roles := decode[WorkspaceView](t, callAt(t, viewWorkspace, "GET /api/w/{workspace}", rw.url(""), rw.me(rw.guest), nil)).Roles; len(roles) != 0 {
		t.Errorf("a guest reads the roles of people they do not see: %+v", roles)
	}
	// redefined: written down, with what it was
	out := callAt(t, redefineRole, "PUT /api/w/{workspace}/roles/{id}", rw.url("/roles/"+itoa(hr)), rw.me(rw.owner), RoleForm{Name: "People", Capabilities: []string{"read-record"}})
	if out.Code != http.StatusOK || rw.logged("roles.changed", 0) != 1 {
		t.Errorf("redefine: %d, logged %d", out.Code, rw.logged("roles.changed", 0))
	}
	if ok, _ := may(rw.ctx, Membership{WorkspaceID: rw.ws, UserID: rw.rita, Role: RoleMember}, access.Invite, nil); ok {
		t.Error("a capability taken from a role is held still")
	}
	rw.give(rw.rita)
	if rw.logged("roles.revoked", rw.rita) != 1 {
		t.Error("the revocation is not in the security log")
	}
	rw.give(rw.rita, hr)
	if callAt(t, removeRole, "DELETE /api/w/{workspace}/roles/{id}", rw.url("/roles/"+itoa(hr)), rw.me(rw.owner), nil).Code != http.StatusOK ||
		rw.logged("roles.removed", 0) != 1 || countOf(t, `select count(*) from member_roles where role_id = $1`, hr) != 0 {
		t.Error("a role removed is not gone, or not written down")
	}
	// removed from the workspace, nothing is kept for an invite later
	again := rw.role("Again", access.ReadRecord)
	rw.give(rw.rita, again)
	if out := callAt(t, removeMember, "DELETE /api/w/{workspace}/members/{user}", rw.url("/members/"+itoa(rw.rita)), rw.me(rw.owner), nil); out.Code != http.StatusOK {
		t.Fatalf("remove: %d %s", out.Code, out.Body)
	}
	if countOf(t, `select count(*) from member_roles where user_id = $1`, rw.rita) != 0 {
		t.Error("a person removed keeps their roles")
	}
}

func TestRolesModerators(t *testing.T) {
	rw := newRolesWorld(t)
	marco, rita := rw.me(rw.member), rw.me(rw.rita)
	eng := itoa(rw.eng)
	name := func(by Me, room, user int64) int {
		return callAt(t, nameModerator, "POST /api/w/{workspace}/channels/{channel}/moderators", rw.url("/channels/"+itoa(room)+"/moderators"), by, ModeratorForm{UserID: user}).Code
	}
	if code := name(marco, rw.eng, rw.member); code != http.StatusForbidden {
		t.Errorf("a member named themselves a moderator: %d", code)
	}
	if code := name(rw.me(rw.admin), rw.eng, rw.guest); code != http.StatusConflict {
		t.Errorf("a guest was named a moderator: %d", code)
	}
	if code := name(rw.me(rw.admin), rw.secret, rw.member); code != http.StatusConflict {
		t.Errorf("somebody outside a private room was named its moderator: %d", code)
	}
	if code := name(rw.me(rw.admin), rw.eng, rw.member); code != http.StatusOK {
		t.Fatalf("an admin named a moderator: %d", code)
	}
	if rw.logged("room.moderator-named", rw.member) != 1 {
		t.Error("the naming is not in the security log")
	}
	// a moderator names nobody, not even beside themselves
	if code := name(marco, rw.eng, rw.rita); code != http.StatusForbidden {
		t.Errorf("a moderator named a moderator: %d", code)
	}

	// pinning kept for the admins: the moderator pins in their room only
	rw.exec(`insert into workspace_permissions (workspace_id, permission, level) values ($1, 'pin', 'admins')`, rw.ws)
	inEng := rw.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'spam') returning id`, rw.eng, rw.rita)
	inGeneral := rw.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'spam') returning id`, rw.general, rw.rita)
	pin := func(room, msg int64) int {
		return callAt(t, pinMessage, "POST /api/w/{workspace}/channels/{channel}/messages/{message}/pin",
			rw.url("/channels/"+itoa(room)+"/messages/"+itoa(msg)+"/pin"), marco, PinToggle{Pinned: true}).Code
	}
	rw.exec(`insert into channel_members (channel_id, user_id) values ($1, $2), ($3, $2) on conflict do nothing`, rw.eng, rw.member, rw.general)
	if code := pin(rw.eng, inEng); code != http.StatusOK {
		t.Errorf("a moderator could not pin in their room: %d", code)
	}
	if code := pin(rw.general, inGeneral); code != http.StatusForbidden {
		t.Errorf("a moderator pinned in another room: %d", code)
	}
	// somebody else's message: in their room, not in another
	del := func(room, msg int64) int {
		return callAt(t, deleteMessage, "DELETE /api/w/{workspace}/channels/{channel}/messages/{message}",
			rw.url("/channels/"+itoa(room)+"/messages/"+itoa(msg)), marco, nil).Code
	}
	if code := del(rw.general, inGeneral); code != http.StatusForbidden {
		t.Errorf("a moderator deleted a message of another room: %d", code)
	}
	if code := del(rw.eng, inEng); code != http.StatusOK {
		t.Errorf("a moderator could not delete a message of their room: %d", code)
	}
	// the topic and who writes, not the name, the door or the archive
	patch := func(room int64, body ChannelPatch) int {
		return callAt(t, patchChannel, "PATCH /api/w/{workspace}/channels/{channel}", rw.url("/channels/"+itoa(room)), marco, body).Code
	}
	topic, announcements, newName, private, archived := "kept in order", "admins", "mine", "private", true
	if code := patch(rw.eng, ChannelPatch{Topic: &topic, Posting: &announcements}); code != http.StatusOK {
		t.Errorf("a moderator could not set the topic: %d", code)
	}
	for _, p := range []ChannelPatch{{Name: &newName}, {Kind: &private}, {Archived: &archived}} {
		if code := patch(rw.eng, p); code != http.StatusForbidden {
			t.Errorf("a moderator changed %+v: %d", p, code)
		}
	}
	if code := patch(rw.general, ChannelPatch{Topic: &topic}); code != http.StatusForbidden {
		t.Errorf("a moderator set another room's topic: %d", code)
	}
	// a room of announcements: its moderator writes in it
	c, _ := readableChannel(rw.ctx, rw.eng, Membership{WorkspaceID: rw.ws, UserID: rw.member, Role: RoleMember})
	if why := mayNotWrite(rw.ctx, c, Membership{WorkspaceID: rw.ws, UserID: rw.member, Role: RoleMember}); why != "" {
		t.Errorf("a moderator may not write in their room of announcements: %q", why)
	}
	if why := mayNotWrite(rw.ctx, c, Membership{WorkspaceID: rw.ws, UserID: rw.rita, Role: RoleMember}); why == "" {
		t.Error("a member writes in a room of announcements")
	}
	// who is in it: a member out and back in; never an admin out
	out := func(user int64) int {
		return callAt(t, removeChannelMember, "DELETE /api/w/{workspace}/channels/{channel}/members/{user}", rw.url("/channels/"+eng+"/members/"+itoa(user)), marco, nil).Code
	}
	rw.exec(`insert into channel_members (channel_id, user_id) values ($1, $2), ($1, $3) on conflict do nothing`, rw.eng, rw.rita, rw.admin)
	if code := out(rw.rita); code != http.StatusOK {
		t.Errorf("a moderator could not show a member out: %d", code)
	}
	if code := out(rw.admin); code != http.StatusForbidden {
		t.Errorf("a moderator showed an admin out: %d", code)
	}
	if code := callAt(t, addChannelMember, "POST /api/w/{workspace}/channels/{channel}/members", rw.url("/channels/"+eng+"/members"), marco, ChannelInvite{UserID: rw.rita}).Code; code != http.StatusOK {
		t.Errorf("a moderator could not let a member in: %d", code)
	}
	// another moderator of the room is not shown out by one
	name(rw.me(rw.admin), rw.eng, rw.rita)
	if code := out(rw.rita); code != http.StatusForbidden {
		t.Errorf("a moderator showed another moderator out: %d", code)
	}
	if code := callAt(t, removeModerator, "DELETE /api/w/{workspace}/channels/{channel}/moderators/{user}", rw.url("/channels/"+eng+"/moderators/"+itoa(rw.rita)), marco, nil).Code; code != http.StatusForbidden {
		t.Errorf("a moderator took another's name: %d", code)
	}
	// stepping down is one's own
	if code := callAt(t, removeModerator, "DELETE /api/w/{workspace}/channels/{channel}/moderators/{user}", rw.url("/channels/"+eng+"/moderators/"+itoa(rw.rita)), rita, nil).Code; code != http.StatusOK {
		t.Errorf("a moderator could not step down: %d", code)
	}

	// the reports of their room, and of no other
	report := func(room, msg int64) int64 {
		return rw.id(`insert into message_reports (workspace_id, channel_id, message_id, reporter_id, reporter_name, author_id, author_name, category, body, said_at)
		              values ($1, $2, $3, $4, '@x', $5, '@rita', 'spam', 'x', now()) returning id`, rw.ws, room, msg, rw.owner, rw.rita)
	}
	again := rw.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'more spam') returning id`, rw.eng, rw.rita)
	mine, theirs := report(rw.eng, again), report(rw.general, inGeneral)
	list := decode[ReportList](t, callAt(t, listReports, "GET /api/w/{workspace}/reports", rw.url("/reports"), marco, nil))
	if len(list.Reports) != 1 || list.Reports[0].ID != mine || list.Open != 1 {
		t.Errorf("a moderator reads the reports %+v", list)
	}
	decide := func(id int64) int {
		return callAt(t, decideReport, "POST /api/w/{workspace}/reports/{id}", rw.url("/reports/"+itoa(id)), marco, ReportDecision{Status: "resolved", Remove: true}).Code
	}
	if code := decide(theirs); code != http.StatusNotFound {
		t.Errorf("a moderator decided a report of another room: %d", code)
	}
	if code := decide(mine); code != http.StatusOK {
		t.Errorf("a moderator could not decide a report of their room: %d", code)
	}

	// a private room's moderator, taken out of it, moderates it no more
	rw.exec(`insert into channel_members (channel_id, user_id) values ($1, $2)`, rw.secret, rw.rita)
	if code := name(rw.me(rw.admin), rw.secret, rw.rita); code != http.StatusOK {
		t.Fatalf("an admin in the room named one of its people: %d", code)
	}
	rw.exec(`delete from channel_members where channel_id = $1 and user_id = $2`, rw.secret, rw.rita)
	if countOf(t, `select count(*) from channel_moderators where channel_id = $1 and user_id = $2`, rw.secret, rw.rita) != 0 {
		t.Error("a moderator taken out of a private room is its moderator still")
	}
	// an admin outside a private room names nobody there: it is no room to them
	other := rw.user("Otto", false)
	rw.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'admin')`, rw.ws, other)
	if code := name(rw.me(other), rw.secret, rw.admin); code != http.StatusNotFound {
		t.Errorf("an admin outside a private room named its moderator: %d", code)
	}
}

// A4 for the roles: a rule of the identity provider gives roles of the
// workspace's own only as an owner wrote it, and takes back only what a
// rule gave.
func TestRolesThroughTheDirectory(t *testing.T) {
	rw := newRolesWorld(t)
	support := rw.role("Support", access.HandleReports)
	hand := rw.role("By hand", access.ReadRecord)
	// an admin's rule gives no role
	if out := callAt(t, saveDirectoryRule, "PUT /api/w/{workspace}/directory/rules", rw.url("/directory/rules"), rw.me(rw.admin),
		NewDirectoryRule{Group: "Support", Role: "member", Roles: []int64{support}}); out.Code != http.StatusForbidden {
		t.Errorf("an admin wrote a rule that gives roles: %d", out.Code)
	}
	if out := callAt(t, saveDirectoryRule, "PUT /api/w/{workspace}/directory/rules", rw.url("/directory/rules"), rw.me(rw.owner),
		NewDirectoryRule{Group: "Support", Role: "member", Roles: []int64{support}}); out.Code != http.StatusOK {
		t.Fatalf("an owner's rule: %d %s", out.Code, out.Body)
	}
	// an admin does not replace it, nor take it away
	if out := callAt(t, saveDirectoryRule, "PUT /api/w/{workspace}/directory/rules", rw.url("/directory/rules"), rw.me(rw.admin),
		NewDirectoryRule{Group: "support", Role: "member"}); out.Code != http.StatusForbidden {
		t.Errorf("an admin replaced an owner's rule that gives roles: %d", out.Code)
	}
	rw.give(rw.rita, hand)
	rw.signIn(rw.rita, "rita-"+randomHex(3), "Support")
	if _, err := settle(rw.ctx, rw.ws, rw.rita, false); err != nil {
		t.Fatal(err)
	}
	if countOf(t, `select count(*) from member_roles where user_id = $1 and role_id = $2 and source = 'directory'`, rw.rita, support) != 1 {
		t.Fatal("an owner's rule gave no role")
	}
	if rw.logged("roles.granted", rw.rita) != 2 {
		t.Error("the grant by the directory is not in the security log")
	}
	// out of the group: the rule's role goes, the owner's stays
	rw.signIn(rw.rita, "rita-again-"+randomHex(3), "Elsewhere")
	settle(rw.ctx, rw.ws, rw.rita, false)
	if countOf(t, `select count(*) from member_roles where user_id = $1 and role_id = $2`, rw.rita, support) != 0 {
		t.Error("a role a rule gave stays after the group")
	}
	if countOf(t, `select count(*) from member_roles where user_id = $1 and role_id = $2`, rw.rita, hand) != 1 {
		t.Error("a rule took away a role an owner gave by hand")
	}
	// the owner who wrote it is an owner no more: the rule gives nothing
	rw.signIn(rw.rita, "rita-back-"+randomHex(3), "Support")
	second := rw.user("Second", false)
	rw.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner')`, rw.ws, second)
	rw.exec(`update memberships set role = 'admin' where workspace_id = $1 and user_id = $2`, rw.ws, rw.owner)
	settle(rw.ctx, rw.ws, rw.rita, false)
	if countOf(t, `select count(*) from member_roles where user_id = $1 and role_id = $2`, rw.rita, support) != 0 {
		t.Error("a rule whose writer is no longer an owner gave a role")
	}
}

func TestRolesTravelWithTheExport(t *testing.T) {
	rw := newRolesWorld(t)
	support := rw.role("Support", access.HandleReports, access.ModerateRooms)
	rw.give(rw.rita, support)
	rw.exec(`insert into channel_moderators (channel_id, user_id) values ($1, $2)`, rw.eng, rw.member)
	ref := func(id sql.NullInt64) string {
		if !id.Valid {
			return ""
		}
		return personRef(id.Int64)
	}
	roles, err := exportRoles(rw.ctx, rw.ws, ref)
	if err != nil || len(roles) != 1 || roles[0].Name != "Support" || len(roles[0].Capabilities) != 2 ||
		len(roles[0].People) != 1 || roles[0].People[0].Person != personRef(rw.rita) {
		t.Errorf("exported %+v %v", roles, err)
	}
}

// a role that moderates rooms keeps every room its holder reads, and its
// reports - and stops at the door of a private room it is not in
func TestRolesModerateRoomsStopsAtThePrivateDoor(t *testing.T) {
	rw := newRolesWorld(t)
	rw.give(rw.member, rw.role("Keepers", access.ModerateRooms))
	marco := rw.me(rw.member)
	inGeneral := rw.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'spam') returning id`, rw.general, rw.rita)
	inVault := rw.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'secret') returning id`, rw.secret, rw.admin)
	if out := callAt(t, deleteMessage, "DELETE /api/w/{workspace}/channels/{channel}/messages/{message}",
		rw.url("/channels/"+itoa(rw.general)+"/messages/"+itoa(inGeneral)), marco, nil); out.Code != http.StatusOK {
		t.Errorf("a role that moderates rooms could not delete in a public room: %d", out.Code)
	}
	if out := callAt(t, deleteMessage, "DELETE /api/w/{workspace}/channels/{channel}/messages/{message}",
		rw.url("/channels/"+itoa(rw.secret)+"/messages/"+itoa(inVault)), marco, nil); out.Code != http.StatusNotFound {
		t.Errorf("a role that moderates rooms reached a private room: %d", out.Code)
	}
	for _, room := range []int64{rw.general, rw.secret} {
		rw.exec(`insert into message_reports (workspace_id, channel_id, reporter_id, reporter_name, author_name, category, said_at)
		         values ($1, $2, $3, '@x', '@y', 'spam', now())`, rw.ws, room, rw.owner)
	}
	list := decode[ReportList](t, callAt(t, listReports, "GET /api/w/{workspace}/reports", rw.url("/reports"), marco, nil))
	if len(list.Reports) != 1 || list.Reports[0].ChannelID != rw.general {
		t.Errorf("a role that moderates rooms reads the reports %+v", list.Reports)
	}
	if out := callAt(t, nameModerator, "POST /api/w/{workspace}/channels/{channel}/moderators", rw.url("/channels/"+itoa(rw.general)+"/moderators"), marco, ModeratorForm{UserID: rw.rita}); out.Code != http.StatusForbidden {
		t.Errorf("a role that moderates rooms named a moderator: %d", out.Code)
	}
}
