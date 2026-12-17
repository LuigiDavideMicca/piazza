// roles of a workspace's own and the moderators of a room, and every way up
// they might be climbed - checked against a running piazza:
//   bun probes/roles.ts http://localhost:5100
//
// A role is defined and given by an owner alone; it adds capabilities from
// one fixed list and nothing else: no owner's action, no admin named, no
// private room its holder is not in, no name A13 hides. A moderator is
// named by an admin who reads the room; it keeps that room and no other,
// shows out no admin and no other moderator, and names nobody.
import { call, done, expect, user, workspace, type Client } from "./kit";

const olga = await user("olga"); // owner
const ada = await user("ada"); // admin
const marco = await user("marco"); // member, given every capability there is
const rita = await user("rita"); // member, named a moderator
const nina = await user("nina"); // member
const gina = await user("gina"); // guest
const { W, general } = await workspace("rl", "Roles", olga, [[ada, "admin"], [marco, "member"], [rita, "member"], [nina, "member"], [gina, "guest"]]);

const roomOf = async (who: Client, slug: string, kind = "public") => (await call(who, "POST", `${W}/channels`, { slug, name: slug, kind, topic: "" })).body;
const say = async (who: Client, room: number, body: string) => (await call(who, "POST", `${W}/channels/${room}/messages`, { body })).body;
const vault = await roomOf(olga, "vault", "private");
const eng = await roomOf(olga, "eng");
await call(olga, "POST", `${W}/channels/${vault.id}/members`, { userId: ada.id });
const secret = await say(olga, vault.id, "the vault's own words");

// --- defining and giving: the owner's ------------------------------------------------------------
let r = await call(olga, "GET", `${W}/roles`);
const capabilities: string[] = r.body.capabilities ?? [];
expect(r.status === 200 && capabilities.length === 11, `the list of capabilities is the documented one (${capabilities.length})`);
for (const who of [ada, marco, gina]) {
  r = await call(who, "POST", `${W}/roles`, { name: `${who.name}'s`, capabilities: ["invite"] });
  expect(r.status === 403, `${who.name} defines no role (${r.status})`);
}
for (const bad of ["name-admins", "call-room", "export", "owner", "security-log"]) {
  r = await call(olga, "POST", `${W}/roles`, { name: `bad ${bad}`, capabilities: [bad] });
  expect(r.status === 400, `"${bad}" is no capability a role may hold (${r.status})`);
}
r = await call(olga, "POST", `${W}/roles`, { name: "Everything", capabilities });
expect(r.status === 201, `an owner defines a role (${r.status})`);
const every = r.body.id as number;
for (const who of [ada, marco]) {
  r = await call(who, "PUT", `${W}/members/${marco.id}/roles`, { roleIds: [every] });
  expect(r.status === 403, `${who.name} gives no role, to themselves either (${r.status})`);
}
r = await call(olga, "PUT", `${W}/members/${gina.id}/roles`, { roleIds: [every] });
expect(r.status === 409, `a guest is given no role (${r.status})`);
r = await call(olga, "PUT", `${W}/members/${marco.id}/roles`, { roleIds: [every] });
expect(r.status === 200, `an owner gives the role (${r.status})`);
r = await call(marco, "GET", W);
expect(r.body.can.readRecord && r.body.can.manageIntegrations && r.body.can.handleReports, "the frame says what the role holds");

// --- every capability at once, and still not up ---------------------------------------------------
for (const [method, path, body, what] of [
  ["POST", `${W}/members/role`, { username: nina.username, role: "admin" }, "names an admin"],
  ["POST", `${W}/members/role`, { username: marco.username, role: "admin" }, "makes itself an admin"],
  ["POST", `${W}/members/role`, { username: olga.username, role: "member" }, "lowers the owner"],
  ["GET", `${W}/security`, undefined, "reads the security log"],
  ["POST", `${W}/exports`, {}, "exports the workspace"],
  ["PUT", `${W}/permissions`, { permission: "invite", level: "members" }, "moves a permission"],
  ["PATCH", W, { name: "mine" }, "renames the workspace"],
  ["DELETE", W, { confirm: W.split("/").pop() }, "closes the workspace"],
  ["PUT", `${W}/directory/rules`, { group: "Mine", role: "admin", roles: [every] }, "writes a rule that names admins and gives roles"],
  ["POST", `${W}/channels/${eng.id}/moderators`, { userId: nina.id }, "names a moderator"],
  ["GET", `/api/admin/users`, undefined, "reaches the instance's admin"],
] as const) {
  r = await call(marco, method, path, body);
  expect(r.status === 403 || r.status === 404, `the role ${what}: refused (${r.status})`);
}
r = await call(marco, "POST", `${W}/invites`, { role: "admin" });
expect(r.status >= 400, `the role invites no admin (${r.status})`);
r = await call(marco, "POST", `${W}/invites`, { role: "member" });
expect(r.status === 200 || r.status === 201, `the role invites a member (${r.status})`);

// the private room: not read, not moderated, nothing taken out of it
for (const [method, path, body, what] of [
  ["GET", `${W}/channels/${vault.id}`, undefined, "reads it"],
  ["GET", `${W}/channels/${vault.id}/messages`, undefined, "reads its messages"],
  ["POST", `${W}/channels/${vault.id}/members`, { userId: marco.id }, "lets itself in"],
  ["DELETE", `${W}/channels/${vault.id}/messages/${secret.id}`, undefined, "deletes a message in it"],
  ["PATCH", `${W}/channels/${vault.id}`, { topic: "mine" }, "sets its topic"],
  ["POST", `${W}/webhooks`, { name: "out", channelId: vault.id }, "ties a hook to it"],
] as const) {
  r = await call(marco, method, path, body);
  expect(r.status === 404, `the role ${what} - the private room it is not in (${r.status})`);
}
// A13: neither the record nor the integrations name it
await call(olga, "POST", `${W}/webhooks`, { name: "vault hook", channelId: vault.id });
r = await call(marco, "GET", `${W}/actions`);
expect(r.status === 200 && !JSON.stringify(r.body).includes("#vault"), `the record does not name the private room to the role (${r.status})`);
r = await call(marco, "GET", `${W}/integrations`);
expect(r.status === 200 && (r.body.webhooks as any[]).every((h) => h.channelName !== "vault"), `the integrations do not name it either (${r.status})`);
const vaultHook = (r.body.webhooks as any[]).find((h) => h.name === "vault hook");
expect(Boolean(vaultHook), "the role sees the hook is there, as an admin outside the room does");
if (vaultHook) {
  r = await call(marco, "DELETE", `${W}/webhooks/${vaultHook.id}`);
  expect(r.status === 404, `the role removes no hook of the private room (${r.status})`);
}

// --- a moderator --------------------------------------------------------------------------------
await call(rita, "POST", `${W}/channels/${eng.id}/join`);
await call(nina, "POST", `${W}/channels/${eng.id}/join`);
for (const who of [marco, rita, nina]) {
  r = await call(who, "POST", `${W}/channels/${eng.id}/moderators`, { userId: rita.id });
  expect(r.status === 403, `${who.name} names no moderator (${r.status})`);
}
r = await call(ada, "POST", `${W}/channels/${eng.id}/moderators`, { userId: gina.id });
expect(r.status === 409 || r.status === 404, `a guest is named no moderator (${r.status})`);
r = await call(ada, "POST", `${W}/channels/${vault.id}/moderators`, { userId: nina.id });
expect(r.status === 409, `nobody outside a private room is named its moderator (${r.status})`);
r = await call(ada, "POST", `${W}/channels/${eng.id}/moderators`, { userId: rita.id });
expect(r.status === 200, `an admin names a moderator (${r.status})`);
r = await call(rita, "GET", `${W}/channels/${eng.id}`);
expect(r.body.canModerate === true && r.body.canNameModerators === false && (r.body.moderators as number[]).includes(rita.id), "the room says who keeps it");

const spam = await say(nina, eng.id, "buy now");
const spamElsewhere = await say(nina, general.id, "buy now, everywhere");
r = await call(rita, "DELETE", `${W}/channels/${general.id}/messages/${spamElsewhere.id}`);
expect(r.status === 403, `the moderator deletes nothing in another room (${r.status})`);
r = await call(rita, "PATCH", `${W}/channels/${general.id}`, { topic: "mine" });
expect(r.status === 403, `nor sets its topic (${r.status})`);
r = await call(rita, "DELETE", `${W}/channels/${eng.id}/messages/${spam.id}`);
expect(r.status === 200, `the moderator deletes a message in their room (${r.status})`);
r = await call(rita, "PATCH", `${W}/channels/${eng.id}`, { topic: "kept in order" });
expect(r.status === 200, `and sets its topic (${r.status})`);
for (const [patch, what] of [
  [{ name: "rita's" }, "renames it"],
  [{ kind: "private" }, "closes it"],
  [{ archived: true }, "archives it"],
  [{ default: true }, "starts newcomers in it"],
] as const) {
  r = await call(rita, "PATCH", `${W}/channels/${eng.id}`, patch);
  expect(r.status === 403, `the moderator ${what}: an admin's (${r.status})`);
}
r = await call(rita, "DELETE", `${W}/channels/${eng.id}`);
expect(r.status === 403, `the moderator deletes no room (${r.status})`);
await call(ada, "POST", `${W}/channels/${eng.id}/join`);
r = await call(rita, "DELETE", `${W}/channels/${eng.id}/members/${ada.id}`);
expect(r.status === 403, `the moderator shows no admin out (${r.status})`);
r = await call(rita, "DELETE", `${W}/channels/${eng.id}/members/${olga.id}`);
expect(r.status === 403, `nor the owner (${r.status})`);
r = await call(rita, "DELETE", `${W}/channels/${eng.id}/members/${nina.id}`);
expect(r.status === 200, `the moderator shows a member out (${r.status})`);
r = await call(ada, "POST", `${W}/channels/${eng.id}/moderators`, { userId: nina.id });
r = await call(rita, "DELETE", `${W}/channels/${eng.id}/moderators/${nina.id}`);
expect(r.status === 403, `the moderator takes no other moderator's name (${r.status})`);
r = await call(rita, "DELETE", `${W}/channels/${eng.id}/members/${nina.id}`);
expect(r.status === 403, `nor shows another moderator out (${r.status})`);
r = await call(rita, "POST", `${W}/members/role`, { username: nina.username, role: "admin" });
expect(r.status === 403, `a moderator names no admin (${r.status})`);
r = await call(rita, "GET", `${W}/actions`);
expect(r.status === 403, `a moderator reads no record of the workspace (${r.status})`);
r = await call(rita, "DELETE", `${W}/channels/${eng.id}/moderators/${rita.id}`);
expect(r.status === 200, `a moderator steps down (${r.status})`);
r = await call(rita, "PATCH", `${W}/channels/${eng.id}`, { topic: "still mine?" });
expect(r.status === 403, `and keeps nothing of it (${r.status})`);

// --- taken away: the role, then the person -------------------------------------------------------
r = await call(olga, "PUT", `${W}/members/${marco.id}/roles`, { roleIds: [] });
expect(r.status === 200, `the owner takes the role back (${r.status})`);
r = await call(marco, "GET", `${W}/actions`);
expect(r.status === 403, `and the record is closed to them at once (${r.status})`);
r = await call(olga, "GET", `${W}/security`);
const kinds = ((r.body.events ?? []) as any[]).map((e) => e.kind as string);
for (const kind of ["role.defined", "role.granted", "role.revoked", "room.moderator-named", "room.moderator-removed"]) {
  expect(kinds.includes(kind), `the security log has ${kind}`);
}

done();
