// What 0.8 added for the people who answer for a workspace and a server,
// checked against a running piazza from outside:
//   INSTANCE_ADMINS=govadmin  bun probes/governance.ts http://localhost:5100
//
// An admin deleting somebody's message is written down, without the words.
// A token calls what is on its list and nothing else, a person's own token
// does what it was cut for, in one workspace, until its day. Retention by
// room and by kind is previewed before it is set; a legal hold suspends it
// and keeps aside what is deleted by hand. A reported message reaches the
// admins and opens no room to them. And the settings of the server are an
// instance admin's, never a secret's.
//
// It moves messages into the past and reads what was kept aside through the
// database DATABASE_URL names, as probes/record.ts does.
import { sql } from "bun";
import { base, browser, call, cookieHeader, done, expect, origin, run, settle, user, workspace, type Client } from "./kit";

const password = "correct horse battery staple";
const olga = await user("olga"); // owner
const ada = await user("ada"); // admin
const marco = await user("marco"); // member
const nina = await user("nina"); // member
const gino = await user("gino"); // guest
const sam = await user("sam"); // of another workspace
const { W, general, slug } = await workspace("gv", "Governed", olga, [[ada, "admin"], [marco, "member"], [nina, "member"], [gino, "guest"]]);
const other = await workspace("gv2", "Elsewhere", sam);
const G = `${W}/channels/${general.id}`;
const say = async (c: Client, room: string, body: string) => (await call(c, "POST", `${room}/messages`, { body })).body;
const log = async (kind: string) => ((await call(olga, "GET", `${W}/security?kind=${kind}`)).body.events ?? []) as any[];
const asToken = (token: string, method: string, path: string, body?: unknown) =>
  fetch(base + path, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(async (res) => ({ status: res.status, body: await res.json().catch(() => null) }));

// --- 1. what an admin does to somebody else's words is written down ------------------------
const secretWords = `the launch code is ${run}-tangerine`;
const mine = await say(marco, G, "something of my own, taken back");
let r = await call(marco, "DELETE", `${G}/messages/${mine.id}`);
expect(r.status === 200 && (await log("message")).length === 0, "deleting one's own message is nobody's business: no line");
const theirs = await say(marco, G, secretWords);
r = await call(nina, "DELETE", `${G}/messages/${theirs.id}`);
expect(r.status === 403, `a member deletes nobody else's message (${r.status})`);
r = await call(ada, "DELETE", `${G}/messages/${theirs.id}`);
let lines = await log("message.deleted");
expect(
  r.status === 200 && lines.length === 1 && lines[0].actor === `@${ada.username}` && lines[0].subject === `@${marco.username}` && lines[0].target === "#general" && Boolean(lines[0].at),
  `an admin deleting it is a line: who, whose, which room, when (${JSON.stringify(lines[0] ?? null)})`,
);
const everything = JSON.stringify((await call(olga, "GET", `${W}/security`)).body) + JSON.stringify((await call(ada, "GET", `${W}/actions`)).body);
expect(!everything.includes("tangerine") && !everything.includes(run + "-tangerine"), "and never what the message said, in the log or in the record");
r = await call(ada, "GET", `${W}/actions`);
expect((r.body.actions as any[]).some((a) => a.action === "message-deleted" && a.target.includes(marco.username)), "the workspace's record has it too");
r = await call(olga, "GET", `${W}/security/export?format=csv&kind=message`);
expect(r.status === 200 && String(r.body).includes("message.deleted") && !String(r.body).includes("tangerine"), `and it is in the export of the log (${r.status})`);
r = await call(ada, "GET", `${W}/security`);
expect(r.status === 403, `the log is still the owners' alone (${r.status})`);
// the other privileged things that were written nowhere but the record
const side = (await call(olga, "POST", `${W}/channels`, { slug: "side", name: "side", kind: "private", topic: "" })).body;
const S = `${W}/channels/${side.id}`;
await call(olga, "POST", `${S}/members`, { userId: marco.id });
await call(olga, "DELETE", `${S}/members/${marco.id}`);
await call(olga, "PATCH", S, { kind: "public" });
await call(olga, "PATCH", S, { archived: true });
const asked = (await call(marco, "POST", `${G}/polls`, { question: "lunch?", options: ["yes", "no"], multiple: false })).body;
await call(ada, "POST", `${G}/messages/${asked.id}/close`);
const kinds = [...(await log("room")), ...(await log("poll"))].map((e) => `${e.kind} ${e.target}`);
for (const want of ["room.member-added #side", "room.member-removed #side", "room.changed #side: made public", "room.changed #side: archived", "poll.closed #general"]) {
  expect(kinds.includes(want), `the security log has "${want}"`);
}
r = await call(olga, "DELETE", S);
expect(r.status === 200 && (await log("room.deleted")).some((e) => e.target === "#side"), `and a room deleted (${r.status})`);

// --- 2. tokens: a list of routes, and a person's own -----------------------------------------
const T = `${W}/tokens`;
r = await call(gino, "POST", T, { name: "x", scopes: ["read"], days: 7 });
expect(r.status === 403, `a guest cuts no token (${r.status})`);
r = await call(sam, "POST", T, { name: "x", scopes: ["read"], days: 7 });
expect(r.status === 404, `nor somebody of another workspace (${r.status})`);
for (const [what, body] of [
  ["no name", { name: " ", scopes: ["read"], days: 7 }],
  ["nothing it may do", { name: "x", scopes: [], days: 7 }],
  ["a scope that is none", { name: "x", scopes: ["admin"], days: 7 }],
  ["no end", { name: "x", scopes: ["read"], days: 0 }],
  ["more than a year", { name: "x", scopes: ["read"], days: 366 }],
] as const) {
  r = await call(marco, "POST", T, body);
  expect(r.status === 400, `a token with ${what} is refused (${r.status})`);
}
r = await call(marco, "POST", T, { name: "reader", scopes: ["read"], days: 7 });
expect(r.status === 201 && /^pz_p[0-9a-f]{48}$/.test(r.body.secret) && r.body.token.scopes.join() === "read", `a member cuts one that reads, and is shown it once (${r.status})`);
const reader = r.body.secret as string;
const writer = (await call(marco, "POST", T, { name: "writer", scopes: ["read", "write"], days: 7 })).body.secret as string;
r = await call(marco, "GET", T);
expect(r.status === 200 && r.body.tokens.length === 2 && !JSON.stringify(r.body).includes(reader) && !JSON.stringify(r.body).includes(writer), "it is listed, without the token");
const kept = (await sql`select token_hash from api_tokens where personal and user_id = ${marco.id}`) as any[];
expect(kept.length === 2 && kept.every((row) => /^[0-9a-f]{64}$/.test(row.token_hash) && !reader.includes(row.token_hash)), "and kept as a fingerprint only");
let t = await asToken(reader, "GET", "/api/me");
expect(t.status === 200 && t.body.userId === marco.id, `the token is its person (${t.status})`);
t = await asToken(reader, "GET", `${G}/messages`);
expect(t.status === 200 && Array.isArray(t.body.messages), `one that reads, reads a room (${t.status})`);
t = await asToken(reader, "POST", `${G}/messages`, { body: "written with a token that only reads" });
expect(t.status === 403, `and writes nothing (${t.status})`);
t = await asToken(writer, "POST", `${G}/messages`, { body: "written by a script, as marco" });
expect(t.status === 201 && t.body.userId === marco.id, `one that writes, writes as its person, with no cookie and no csrf token (${t.status})`);
t = await asToken(writer, "GET", other.W);
expect(t.status === 404, `a token is of one workspace (${t.status})`);
// an admin's token is still a token: it keeps nothing of the workspace
const adminToken = (await call(ada, "POST", T, { name: "ada's", scopes: ["read", "write"], days: 7 })).body.secret as string;
const olgaToken = (await call(olga, "POST", T, { name: "olga's", scopes: ["read", "write"], days: 7 })).body.secret as string;
const victim = await say(nina, G, "not the token's to delete");
for (const [what, token, method, path, body] of [
  ["read the integrations", adminToken, "GET", `${W}/integrations`, undefined],
  ["make a bot", adminToken, "POST", `${W}/bots`, { name: "x" }],
  ["write an invite", adminToken, "POST", `${W}/invites`, { role: "member" }],
  ["change a role", olgaToken, "POST", `${W}/members/role`, { username: nina.username, role: "admin" }],
  ["read the record", adminToken, "GET", `${W}/actions`, undefined],
  ["read the security log", olgaToken, "GET", `${W}/security`, undefined],
  ["set how long things are kept", olgaToken, "PUT", `${W}/retention`, { days: 1 }],
  ["set a legal hold", olgaToken, "POST", `${W}/holds`, { kind: "room", channelId: general.id }],
  ["read the reports", adminToken, "GET", `${W}/reports`, undefined],
  ["report a message", adminToken, "POST", `${G}/messages/${victim.id}/report`, { category: "spam" }],
  ["list the tokens", olgaToken, "GET", T, undefined],
  ["cut another token", olgaToken, "POST", T, { name: "y", scopes: ["read"], days: 7 }],
  ["ask for the export", olgaToken, "POST", `${W}/exports`, undefined],
  ["close the workspace", olgaToken, "DELETE", W, { confirm: slug }],
  ["rename the workspace", olgaToken, "PATCH", W, { name: "x" }],
  ["archive a room", adminToken, "PATCH", G, { archived: true }],
  ["open a workspace", writer, "POST", "/api/workspaces", { slug: `x-${run}`, name: "x" }],
  ["list its person's workspaces", writer, "GET", "/api/workspaces", undefined],
  ["change a profile", writer, "PATCH", "/api/profile", { displayName: "x", statusEmoji: "", statusText: "", bio: "" }],
  ["change a password", writer, "POST", "/api/profile/password", { current: password, next: "another long password 1" }],
  ["take a copy of the account", writer, "GET", "/api/profile/export", undefined],
  ["read the server's settings", olgaToken, "GET", "/api/admin/settings", undefined],
] as const) {
  t = await asToken(token, method, path, body);
  expect(t.status === 403, `a token does not ${what} (${t.status})`);
}
t = await asToken(adminToken, "DELETE", `${G}/messages/${victim.id}`);
expect(t.status === 403, `an admin's token deletes nobody else's message (${t.status})`);
t = await asToken(writer, "GET", `${G}/messages/..%2F..%2F..%2Fsecurity`);
expect([400, 403, 404].includes(t.status), `a path dressed as another is not let through (${t.status})`);
// a file kept in another workspace of the same person
const elsewhere = await workspace("gv3", "Marco's own", marco);
const form = new FormData();
form.append("file", new File(["in another workspace"], "there.txt", { type: "text/plain" }));
const up = await call(marco, "POST", `${elsewhere.W}/channels/${elsewhere.general.id}/attachments`, form);
t = await asToken(reader, "GET", `/api/attachments/${up.body.id}`);
expect(up.status === 201 && t.status === 404, `a token does not open a file kept in another workspace of its person (${up.status} ${t.status})`);
// used, and written once a day
lines = await log("token.personal-used");
expect(lines.filter((e) => e.target === "personal token reader").length === 1, "its first use of the day is a line of the log, once");
lines = await log("token.personal-created");
expect(lines.length === 4 && lines.every((e) => !/pz_/.test(JSON.stringify(e))), "making one is a line, without the token");
// it runs out
await sql`update api_tokens set expires_at = now() - interval '1 minute' where personal and name = 'reader' and user_id = ${marco.id}`;
t = await asToken(reader, "GET", "/api/me");
expect(t.status === 401, `past its day a token opens nothing (${t.status})`);
// withdrawn: one's own, and anybody's by an owner; not somebody else's by an admin
const listed = (await call(olga, "GET", `${T}?all=1`)).body.tokens as any[];
expect(listed.length === 4 && listed.some((x) => x.username === marco.username), "an owner lists everybody's");
r = await call(ada, "GET", `${T}?all=1`);
expect(r.status === 403, `an admin does not (${r.status})`);
const writerId = listed.find((x) => x.name === "writer").id;
r = await call(ada, "DELETE", `${T}/${writerId}`);
expect(r.status === 404, `nor withdraws somebody else's (${r.status})`);
r = await call(olga, "DELETE", `${T}/${writerId}`);
t = await asToken(writer, "GET", "/api/me");
expect(r.status === 200 && t.status === 401, `an owner withdraws it, and it opens nothing (${r.status} ${t.status})`);
// shown the door, somebody's tokens go with them
const ninaToken = (await call(nina, "POST", T, { name: "nina's", scopes: ["read"], days: 7 })).body.secret as string;
t = await asToken(ninaToken, "GET", W);
r = await call(olga, "POST", `${W}/members/${nina.id}/deactivate`);
const off = await asToken(ninaToken, "GET", "/api/me");
expect(t.status === 200 && r.status === 200 && off.status === 401, `deactivated, a member's token opens nothing (${t.status} ${r.status} ${off.status})`);
const back = await call(olga, "POST", `${W}/members/${nina.id}/reactivate`, {});
if (back.status !== 200) console.log("reactivate:", back.status, JSON.stringify(back.body));
t = await asToken(ninaToken, "GET", "/api/me");
expect(t.status === 401, `and brought back, the old token stays withdrawn (${t.status})`);
// a password changed, "sign out everywhere else", a member made a guest: what was cut before goes
const tess = await user("tess");
await call(tess, "POST", `/api/invites/${(await call(olga, "POST", `${W}/invites`, { role: "member" })).body.token}/accept`);
const cut = async (name: string) => (await call(tess, "POST", T, { name, scopes: ["read", "write"], days: 365 })).body.secret as string;
let hers = await cut("before the password");
t = await asToken(hers, "GET", "/api/me");
r = await call(tess, "POST", "/api/profile/password", { current: password, next: "another long password 2" });
let after = await asToken(hers, "GET", "/api/me");
expect(t.status === 200 && r.status === 200 && after.status === 401, `a password changed withdraws the tokens cut under the old one (${t.status} ${r.status} ${after.status})`);
lines = await log("token.personal-revoked");
expect(lines.some((e) => e.subject === `@${tess.username}` && e.target === "1 personal tokens"), "and that is a line of the log");
hers = await cut("before everywhere else");
r = await call(tess, "POST", "/api/profile/sessions/revoke");
after = await asToken(hers, "GET", "/api/me");
expect(r.status === 200 && after.status === 401, `"sign out everywhere else" is everywhere: a token too (${r.status} ${after.status})`);
hers = await cut("before being a guest");
r = await call(olga, "POST", `${W}/members/role`, { username: tess.username, role: "guest" });
after = await asToken(hers, "GET", "/api/me");
const member = await call(olga, "POST", `${W}/members/role`, { username: tess.username, role: "member" });
t = await asToken(hers, "GET", "/api/me");
expect(r.status === 200 && after.status === 401 && member.status === 200 && t.status === 401, `made a guest, a member's tokens are withdrawn, and do not come back with the role (${r.status} ${after.status} ${member.status} ${t.status})`);
await call(olga, "DELETE", `${W}/members/${tess.id}`);
const unsigned = await fetch(base + T);
expect(unsigned.status === 401, `nobody signed in lists nothing (${unsigned.status})`);

// --- 3. retention by room and by kind, the preview, the hold ------------------------------------
const quick = (await call(olga, "POST", `${W}/channels`, { slug: "quick", name: "quick", kind: "public", topic: "" })).body;
const Q = `${W}/channels/${quick.id}`;
const dm = (await call(olga, "POST", `${W}/dms`, { userIds: [marco.id] })).body;
const D = `${W}/channels/${dm.id ?? dm.channel?.id}`;
const oldGeneral = await say(olga, G, "forty days old in the square");
const oldQuick = await say(olga, Q, "ten days old in a quick room");
const youngQuick = await say(olga, Q, "two days old in a quick room");
const oldDM = await say(olga, D, "twenty days old, face to face");
const pinned = await say(olga, G, "forty days old and pinned");
await call(olga, "POST", `${G}/messages/${pinned.id}/pin`, { pinned: true });
const heldMsg = await say(marco, G, `forty days old, and marco is under a hold ${run}`);
await sql`update messages set created_at = now() - interval '40 days' where id in (${oldGeneral.id}, ${pinned.id}, ${heldMsg.id})`;
await sql`update messages set created_at = now() - interval '10 days' where id = ${oldQuick.id}`;
await sql`update messages set created_at = now() - interval '2 days' where id = ${youngQuick.id}`;
await sql`update messages set created_at = now() - interval '20 days' where id = ${oldDM.id}`;

// holds first: the owners' alone
const H = `${W}/holds`;
for (const who of [ada, marco, gino, sam]) {
  r = await call(who, "GET", H);
  const set = await call(who, "POST", H, { kind: "person", userId: marco.id, reason: "x" });
  expect([403, 404].includes(r.status) && [403, 404].includes(set.status), `${who.name} neither reads nor sets a hold (${r.status} ${set.status})`);
}
r = await call(olga, "POST", H, { kind: "person", userId: sam.id, reason: "" });
expect(r.status === 404, `a hold names nobody outside the workspace (${r.status})`);
r = await call(olga, "POST", H, { kind: "room", channelId: other.general.id, reason: "" });
expect(r.status === 404, `nor a room of another (${r.status})`);
r = await call(olga, "POST", H, { kind: "person", userId: marco.id, reason: "matter 12" });
expect(r.status === 201 && r.body.name === `@${marco.username}` && r.body.setBy === `@${olga.username}`, `an owner holds what a person wrote (${r.status})`);
const hold = r.body.id as number;
r = await call(olga, "POST", H, { kind: "person", userId: marco.id, reason: "again" });
expect(r.status === 409, `once (${r.status})`);
lines = await log("hold");
expect(lines.length === 1 && lines[0].kind === "hold.set" && lines[0].target === `@${marco.username}` && !JSON.stringify(lines[0]).includes("matter 12"), "setting it is a line of the log, without the owner's own words");
r = await call(ada, "GET", `${W}/actions`);
expect(!JSON.stringify(r.body).includes("hold"), "and nothing of it is in the record the admins read");

// the preview: the owner's, counted from what it is handed, changing nothing
const rules = { days: 30, dmDays: 14, fileDays: null, voiceDays: null };
r = await call(ada, "POST", `${W}/retention/preview`, rules);
expect(r.status === 403, `the preview is the owner's (${r.status})`);
r = await call(olga, "POST", `${W}/retention/preview`, rules);
expect(r.status === 200 && r.body.roomMessages === 1 && r.body.dmMessages === 1 && r.body.pinned === 1 && r.body.held === 1, `it counts what would go, and what is spared: ${JSON.stringify(r.body)}`);
r = await call(olga, "POST", `${W}/retention/preview`, { ...rules, channelId: quick.id, roomDays: 7 });
expect(r.status === 200 && r.body.roomMessages === 2, `with a room's own rule tried, that room's too (${r.body?.roomMessages})`);
r = await call(olga, "GET", `${G}/messages`);
expect((r.body.messages as any[]).some((m) => m.id === oldGeneral.id), "a preview deletes nothing");
r = await call(olga, "PUT", `${Q}/retention`, { days: 7 });
const refusedAda = await call(ada, "PUT", `${Q}/retention`, { days: 1 });
const onDM = await call(olga, "PUT", `${D}/retention`, { days: 1 });
expect(r.status === 200 && refusedAda.status === 403 && onDM.status === 400, `a room's rule is the owner's to set, and a conversation has none of its own (${r.status} ${refusedAda.status} ${onDM.status})`);
r = await call(olga, "PUT", `${W}/retention`, { days: 30, dmDays: 14, fileDays: null, voiceDays: null });
expect(r.status === 200, `the rules are set (${r.status})`);
await settle(3000);
const inRoom = async (room: string) => ((await call(olga, "GET", `${room}/messages`)).body.messages as any[]).filter((m) => !m.deleted).map((m) => m.id);
let ids = await inRoom(G);
expect(!ids.includes(oldGeneral.id) && ids.includes(pinned.id), "past the workspace's rule a message goes, and a pinned one stays");
expect(ids.includes(heldMsg.id), "what the hold covers stays past its day");
ids = await inRoom(Q);
expect(!ids.includes(oldQuick.id) && ids.includes(youngQuick.id), "the room's own rule is the one that holds in it");
expect(!(await inRoom(D)).includes(oldDM.id), "conversations follow theirs");
r = await call(ada, "GET", `${W}/retention`);
expect(r.status === 200 && r.body.dmDays === 14 && (r.body.rooms as any[]).some((x) => x.channelId === quick.id && x.days === 7), "an admin reads the rules, the rooms' own included");

// deleted by hand under a hold: out of the room, kept aside
r = await call(marco, "DELETE", `${G}/messages/${heldMsg.id}`);
const aside = (await sql`select body from held_messages where message_id = ${heldMsg.id}`) as any[];
expect(r.status === 200 && !(await inRoom(G)).includes(heldMsg.id) && aside.length === 1 && aside[0].body.includes(run), `a held message its author deletes leaves the room and is kept aside (${r.status})`);
r = await call(olga, "GET", H);
expect(r.body.holds[0].kept === 1 && r.body.holds[0].reason === "matter 12", "the owners see that something was kept");
const roomHold = (await call(olga, "POST", H, { kind: "room", channelId: quick.id, reason: "" })).body.id;
await call(olga, "PATCH", Q, { archived: true });
r = await call(olga, "DELETE", Q);
expect(r.status === 409, `a room under a hold is not deleted (${r.status})`);
await call(olga, "DELETE", `${H}/${roomHold}`);
const closing = await call(olga, "DELETE", W, { confirm: slug });
expect(closing.status === 409, `a workspace with a hold standing is not closed (${closing.status})`);
// released: what was kept aside is destroyed
r = await call(olga, "DELETE", `${H}/${hold}`);
await settle(1500);
const left = (await sql`select count(*)::int as n from held_messages where message_id = ${heldMsg.id}`) as any[];
lines = await log("hold.released");
expect(r.status === 200 && left[0].n === 0 && lines.length === 2, `released, what it kept aside is gone, and the release is a line (${r.status} ${left[0].n})`);
r = await call(olga, "DELETE", `${H}/${hold}`);
expect(r.status === 404, `a hold is released once (${r.status})`);
await call(olga, "PUT", `${W}/retention`, { days: 0, dmDays: null, fileDays: null, voiceDays: null });

// --- 4. a message reported ---------------------------------------------------------------------
const vault = (await call(olga, "POST", `${W}/channels`, { slug: "vault", name: "vault", kind: "private", topic: "" })).body;
const V = `${W}/channels/${vault.id}`;
await call(olga, "POST", `${V}/members`, { userId: marco.id });
await call(olga, "POST", `${V}/members`, { userId: nina.id });
await say(olga, V, `before it, in the vault ${run}`);
const inVault = await say(marco, V, "reported in a room the admin is not in");
await say(olga, V, `after it, in the vault ${run}`);
const inSquare = await say(marco, G, "reported in the square");
const face = (await call(marco, "POST", `${W}/dms`, { userIds: [nina.id] })).body;
const F = `${W}/channels/${face.id ?? face.channel?.id}`;
const inFace = await say(marco, F, "reported face to face");

r = await call(marco, "POST", `${G}/messages/${inSquare.id}/report`, { category: "abuse" });
expect(r.status === 400, `nobody reports their own message (${r.status})`);
r = await call(sam, "POST", `${G}/messages/${inSquare.id}/report`, { category: "abuse" });
expect(r.status === 404, `nor a message of a workspace they are not in (${r.status})`);
r = await call(ada, "POST", `${V}/messages/${inVault.id}/report`, { category: "abuse" });
expect(r.status === 404, `nor one in a room they cannot read (${r.status})`);
await call(olga, "POST", `${G}/members`, { userId: gino.id });
r = await call(nina, "POST", `${G}/messages/${inSquare.id}/report`, { category: "gossip" });

const bare = await call(nina, "POST", `${G}/messages/${inSquare.id}/report`, { category: "other", reason: " " });
const long = await call(nina, "POST", `${G}/messages/${inSquare.id}/report`, { category: "spam", reason: "x".repeat(1001) });
expect(r.status === 400 && bare.status === 400 && long.status === 400, `a report says what kind, in a few words when it is "something else", and not at length (${r.status} ${bare.status} ${long.status})`);
r = await call(gino, "POST", `${G}/messages/${inSquare.id}/report`, { category: "spam", reason: "" });
expect(r.status === 201, `a guest who reads the room may report (${r.status})`);
r = await call(nina, "POST", `${G}/messages/${inSquare.id}/report`, { category: "abuse", reason: `it names me ${run}` });
const twice = await call(nina, "POST", `${G}/messages/${inSquare.id}/report`, { category: "abuse", reason: "again" });
expect(r.status === 201 && twice.status === 409, `a member reports it, once (${r.status} ${twice.status})`);
await call(nina, "POST", `${V}/messages/${inVault.id}/report`, { category: "illegal", reason: "in the vault" });
await call(nina, "POST", `${F}/messages/${inFace.id}/report`, { category: "abuse", reason: "face to face" });
for (const who of [marco, nina, gino, sam]) {
  r = await call(who, "GET", `${W}/reports`);
  expect([403, 404].includes(r.status), `${who.name} does not read the reports (${r.status})`);
}
r = await call(ada, "GET", `${W}/reports`);
const queue = r.body.reports as any[];
const square = queue.find((p) => p.body === "reported in the square" && p.reporter === `@${nina.username}`);
const closed = queue.find((p) => p.body === "reported in a room the admin is not in");
const faced = queue.find((p) => p.body === "reported face to face");
expect(r.status === 200 && queue.length === 4 && r.body.open === 4, `an admin finds them waiting (${r.status} ${queue.length})`);
expect(square?.room === "general" && square.readable === true && square.context.length >= 2 && square.reason.includes(run), "in a room the admin reads: the room, a way to it, and what was said around");
expect(
  closed && closed.room === "" && closed.channelId === 0 && closed.messageId === 0 && closed.readable === false && closed.context.length === 0 && closed.roomKind === "private",
  `in a private room the admin is not in: the message, and nothing of the room (${JSON.stringify(closed)})`,
);
expect(faced && faced.room === "" && faced.channelId === 0 && faced.context.length === 0 && faced.roomKind === "dm", "face to face: the same");
expect(!JSON.stringify(queue).includes(`in the vault ${run}`), "what was said around it in the vault is not shown");
r = await call(ada, "GET", `${V}/messages`);
expect(r.status === 404, `and the report opened no door: the vault is still closed to the admin (${r.status})`);
expect((await call(ada, "GET", W)).body.reportsOpen === 4 && (await call(marco, "GET", W)).body.reportsOpen === 0, "an admin's frame counts them; a member's does not");
// decided
r = await call(nina, "POST", `${W}/reports/${closed.id}`, { status: "resolved", remove: true });
expect(r.status === 403, `a member decides nothing (${r.status})`);
r = await call(ada, "POST", `${W}/reports/${closed.id}`, { status: "forgotten" });
expect(r.status === 400, `a report is resolved or dismissed (${r.status})`);
r = await call(ada, "POST", `${W}/reports/${closed.id}`, { status: "resolved", remove: true, note: "taken away, thank you" });
const again = await call(olga, "POST", `${W}/reports/${closed.id}`, { status: "dismissed" });
expect(r.status === 200 && again.status === 404, `an admin resolves it by removing the message, once (${r.status} ${again.status})`);
r = await call(marco, "GET", `${V}/messages`);
expect(!(r.body.messages as any[]).some((m) => m.id === inVault.id && !m.deleted), "the message is out of its room");
r = await call(ada, "POST", `${W}/reports/${square.id}`, { status: "dismissed", note: "" });
expect(r.status === 200 && ((await call(marco, "GET", `${G}/messages`)).body.messages as any[]).some((m) => m.id === inSquare.id), `dismissed, the message stays (${r.status})`);
r = await call(nina, "GET", `${W}/reports/mine`);
const own = r.body.reports as any[];
expect(
  r.status === 200 && own.length === 3 && own.some((p) => p.status === "resolved" && p.removed && p.note === "taken away, thank you") && own.some((p) => p.status === "dismissed") && !JSON.stringify(own).includes(ada.username),
  "the reporter reads what became of each, and not who decided",
);
r = await call(gino, "GET", `${W}/reports/mine`);
expect(r.status === 200 && r.body.reports.length === 1 && !JSON.stringify(r.body).includes(nina.username), "each their own");
r = await call(ada, "GET", `${W}/reports?status=handled`);
expect(r.body.reports.length === 2 && r.body.reports.every((p: any) => p.handledBy === `@${ada.username}`), "the admins read the ones decided, and by whom");
lines = [...(await log("report")), ...(await log("message.deleted"))];
const words = JSON.stringify(lines);
expect(
  lines.some((e) => e.kind === "report.resolved" && e.target === "a message in a private room") && lines.some((e) => e.kind === "message.deleted" && e.target.includes("reported")) && !words.includes("vault") && !words.includes("it names me") && !words.includes("reported in") && !words.includes("thank you"),
  "the log says a report was made and decided, names no room its admin could not read, and holds none of the words",
);

// a room's rule is tried where it can be set: not in a private room the owner is not in, not in a conversation
const den = (await call(ada, "POST", `${W}/channels`, { slug: "den", name: "den", kind: "private", topic: "" })).body;
const inDen = await say(ada, `${W}/channels/${den.id}`, "old, in a room the owner is not in");
await sql`update messages set created_at = now() - interval '50 days' where id = ${inDen.id}`;
const trial = { days: 0, dmDays: null, fileDays: null, voiceDays: null, roomDays: 7 };
r = await call(olga, "POST", `${W}/retention/preview`, { ...trial, channelId: den.id });
const faceTrial = await call(olga, "POST", `${W}/retention/preview`, { ...trial, channelId: face.id ?? face.channel?.id });
const mineTrial = await call(olga, "POST", `${W}/retention/preview`, { ...trial, channelId: vault.id });
expect(
  den.id > 0 && r.status === 404 && faceTrial.status === 404 && mineTrial.status === 200,
  `the preview of a room's rule counts nothing in a private room its owner is not in, nor in other people's conversation (${r.status} ${faceTrial.status} ${mineTrial.status})`,
);

// a hold is not lost by its keeper leaving: alone in a workspace with a hold standing, an account is not deleted with it
const lone = await call(sam, "POST", `${other.W}/holds`, { kind: "room", channelId: other.general.id, reason: "kept" });
r = await call(sam, "POST", "/api/profile/delete", { password });
const still = await call(sam, "GET", other.W);
expect(lone.status === 201 && r.status === 409 && still.status === 200, `somebody alone in a workspace with a hold standing does not take it away by deleting their account (${lone.status} ${r.status} ${still.status})`);
await call(sam, "DELETE", `${other.W}/holds/${lone.body.id}`);

// a report about an admin's own message is the other admins' to read and to decide
const byAda = await say(ada, G, "said by the admin, and reported");
r = await call(nina, "POST", `${G}/messages/${byAda.id}/report`, { category: "abuse", reason: `the admin wrote this ${run}` });
const adaSees = (await call(ada, "GET", `${W}/reports`)).body;
const olgaSees = (await call(olga, "GET", `${W}/reports`)).body;
const about = (olgaSees.reports as any[]).find((p) => p.body === "said by the admin, and reported");
expect(
  r.status === 201 && about?.reporter === `@${nina.username}` && !(adaSees.reports as any[]).some((p) => p.body === "said by the admin, and reported") && !JSON.stringify(adaSees).includes(`the admin wrote this ${run}`) && adaSees.open === olgaSees.open - 1,
  `the admin whose message was reported is not shown the report, who made it or why (${r.status} ${adaSees.open} ${olgaSees.open})`,
);
expect((await call(ada, "GET", W)).body.reportsOpen === adaSees.open, "nor is it counted in their frame");
r = await call(ada, "POST", `${W}/reports/${about.id}`, { status: "dismissed" });
const decided = await call(olga, "POST", `${W}/reports/${about.id}`, { status: "dismissed", note: "" });
const adaHandled = (await call(ada, "GET", `${W}/reports?status=handled`)).body;
expect(r.status === 404 && decided.status === 200 && !(adaHandled.reports as any[]).some((p) => p.body === "said by the admin, and reported") && !JSON.stringify(adaHandled).includes(`the admin wrote this ${run}`), `and they do not decide it: an owner does (${r.status} ${decided.status})`);

// --- 5. the settings of the server -------------------------------------------------------------
async function admin(): Promise<Client> {
  const c = await browser();
  c.username = "govadmin";
  const made = await call(c, "POST", "/api/signup", { email: `govadmin-${run}@example.test`, username: c.username, displayName: "Gov admin", password });
  if (made.status === 201) {
    c.id = made.body.userId;
    return c;
  }
  const back = await call(c, "POST", "/api/login", { username: c.username, password });
  if (back.status !== 200) throw new Error(`govadmin: start the app with INSTANCE_ADMINS=govadmin (${made.status} ${back.status})`);
  c.id = back.body.userId;
  return c;
}
const root = await admin();
const A = "/api/admin/settings";
for (const who of [olga, marco]) {
  r = await call(who, "GET", A);
  const put = await call(who, "PUT", `${A}/SIGNUPS`, { value: "closed" });
  expect(r.status === 404 && put.status === 404, `${who.name}, who runs no server, finds no settings (${r.status} ${put.status})`);
}
r = await call(root, "GET", A);
const settings = r.body.settings as any[];
expect(r.status === 200 && settings.some((s) => s.key === "SIGNUPS") && settings.every((s) => !s.decided || s.by), `an instance admin reads them (${r.status})`);
const secretish = /SECRET|PASSWORD|DATA_KEY|DATABASE|TOKEN$|OIDC|SMTP|S3_|GIPHY|TURN/;
expect(settings.every((s) => !secretish.test(s.key)), "no secret and no address of another service is among them");
for (const key of ["SESSION_SECRET", "DATA_KEY", "DATABASE_URL", "REQUIRE_TWO_STEP", "SIGNIN", "INSTANCE_ADMINS", "RATE_LIMITS", "PASSWORD_MIN_LENGTH", "SESSION_LIFETIME"]) {
  r = await call(root, "PUT", `${A}/${key}`, { value: "off" });
  expect(r.status === 404, `${key} is not the page's to set (${r.status})`);
}
r = await call(root, "PUT", `${A}/SIGNUPS`, { value: "everybody" });
const bad = await call(root, "PUT", `${A}/DRAFT_DAYS`, { value: "9000" });
// whoever took an admin's browser does not empty the security log from it
const logDays = settings.find((s) => s.key === "SECURITY_LOG_DAYS");
if (Number(logDays.env) > 1) {
  const shorter = await call(root, "PUT", `${A}/SECURITY_LOG_DAYS`, { value: "1" });
  const longer = await call(root, "PUT", `${A}/SECURITY_LOG_DAYS`, { value: logDays.env === "0" ? "0" : String(Math.min(3650, Number(logDays.env) + 30)) });
  await call(root, "DELETE", `${A}/SECURITY_LOG_DAYS`);
  expect(shorter.status === 400 && longer.status === 200, `the security log is kept longer from the page, never shorter than .env says (${shorter.status} ${longer.status})`);
}
const script = await call(root, "PUT", `${A}/REPORT_CONTACT`, { value: "javascript:alert(1)" });
expect(r.status === 400 && bad.status === 400 && script.status === 400, `a value .env would refuse is refused here (${r.status} ${bad.status} ${script.status})`);
// forged from another site: no csrf token, the cookie alone
const forged = await fetch(`${base}${A}/SIGNUPS`, { method: "PUT", headers: { cookie: cookieHeader(root), origin: "https://evil.example", "content-type": "application/json" }, body: JSON.stringify({ value: "closed" }) });
expect(forged.status === 403, `a change sent from another site with the admin's cookie is refused (${forged.status})`);
try {
  r = await call(root, "PUT", `${A}/SIGNUPS`, { value: "closed" });
  const instance = (await call(root, "GET", "/api/instance")).body;
  const late = await browser();
  const kept = await call(late, "POST", "/api/signup", { email: `late-${run}@example.test`, username: `late${run}`, displayName: "Late", password });
  expect(r.status === 200 && r.body.decided === true && r.body.by === "@govadmin" && instance.signups === "closed" && kept.status >= 400, `signups closed from the page hold at once, with no restart (${r.status} ${instance.signups} ${kept.status})`);
  r = await call(root, "PUT", `${A}/REPORT_CONTACT`, { value: `abuse-${run}@example.test` });
  expect(r.status === 200 && (await call(root, "GET", "/api/instance")).body.reportContact === `abuse-${run}@example.test`, "where to write about what is against the law is said to everybody");
  r = await call(root, "GET", "/api/admin/security?kind=instance");
  expect((r.body.events as any[]).some((e) => e.kind === "instance.setting" && e.target === "SIGNUPS is closed" && e.actor === "@govadmin"), "each change is a line of the security log");
  expect((r.body.events as any[]).some((e) => e.target === "REPORT_CONTACT") && !JSON.stringify(r.body).includes(`abuse-${run}`), "a notice is named there, not quoted");
} finally {
  // whatever held, the server is left as .env says
  r = await call(root, "DELETE", `${A}/SIGNUPS`);
  await call(root, "DELETE", `${A}/REPORT_CONTACT`);
}
const instance = (await call(root, "GET", "/api/instance")).body;
expect(r.status === 200 && r.body.decided === false && instance.signups === r.body.env, `taken back, .env holds again (${instance.signups})`);
void origin;
done();
