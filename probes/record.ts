// the record of what was done to a workspace, and how long it keeps what is
// said, checked against a running piazza:  bun probes/record.ts http://localhost:5100
// It moves messages into the past through the database in .env, which bun reads.
import { sql } from "bun";
import { call, done, expect, settle, user, workspace } from "./kit";

const olga = await user("olga");
const ada = await user("ada");
const marco = await user("marco");
const { W, general } = await workspace("rc", "Record", olga, [[ada, "admin"], [marco, "member"]]);
const G = `${W}/channels/${general.id}`;

// --- the record -------------------------------------------------------------------
const side = (await call(marco, "POST", `${W}/channels`, { slug: "side", name: "side", kind: "public", topic: "" })).body;
await call(ada, "PATCH", `${W}/channels/${side.id}`, { posting: "admins" });
await call(ada, "PATCH", `${W}/channels/${side.id}`, { kind: "private" });
const nora = await user("nora");
await call(nora, "POST", `/api/invites/${(await call(olga, "POST", `${W}/invites`, { role: "member" })).body.token}/accept`);
const letIn = await call(ada, "POST", `${W}/channels/${side.id}/members`, { userId: nora.id });
if (letIn.status !== 200) console.log("let in:", letIn.status, JSON.stringify(letIn.body));
await call(olga, "POST", `${W}/members/role`, { username: marco.username, role: "guest" });
await call(olga, "PATCH", W, { name: "The Record" });
const revoked = (await call(ada, "POST", `${W}/invites`, { role: "guest" })).body.token;
await call(ada, "DELETE", `${W}/invites/${revoked}`);
await call(ada, "POST", `${W}/groups`, { handle: "keepers", name: "Keepers", userIds: [olga.id, ada.id] });
await call(olga, "DELETE", `${W}/members/${marco.id}`);
let r = await call(ada, "GET", `${W}/actions`);
const said = (r.body.actions as any[]).map((a) => `${a.actor} ${a.action} ${a.target}`);
expect(r.status === 200 && r.body.actions[0].action === "removed", `an admin reads what was done, newest first (${r.status})`);
for (const [what, line] of [
  ["a person joining", `@${ada.username} joined as admin`],
  ["a room opened", `@${marco.username} room-opened #side (public)`],
  ["who may write in it", `@${ada.username} room-changed #side: written in by admins`],
  ["a room closed", `@${ada.username} room-changed #side: made private`],
  ["somebody let into a room", `@${ada.username} room-let-in @${nora.username} into #side`],
  ["a role given", `@${olga.username} role @${marco.username} is now guest`],
  ["a new name", `@${olga.username} renamed The Record`],
  ["an invite written", `@${ada.username} invited as guest`],
  ["and taken back", `@${ada.username} invite-revoked `],
  ["a group made", `@${ada.username} group-made @keepers of 2`],
  ["somebody shown the door", `@${olga.username} removed @${marco.username}`],
] as const) {
  expect(said.includes(line), `it holds ${what} (${line})`);
}
r = await call(marco, "GET", `${W}/actions`);
expect(r.status === 404, `whoever was shown the door reads nothing of it (${r.status})`);
const nina = await user("nina");
const token = (await call(olga, "POST", `${W}/invites`, { role: "member" })).body.token;
await call(nina, "POST", `/api/invites/${token}/accept`);
r = await call(nina, "GET", `${W}/actions`);
expect(r.status === 403, `a member does not read the record (${r.status})`);
r = await call(ada, "GET", `${W}/actions?before=${(await call(ada, "GET", `${W}/actions`)).body.actions.at(-1).id}`);
expect(r.status === 200 && r.body.actions.length === 0, `the record ends where it began (${r.body.actions?.length})`);

// --- how long what is said is kept ----------------------------------------------------
const old = (await call(olga, "POST", `${G}/messages`, { body: "said a long time ago" })).body;
const form = new FormData();
form.set("file", new File(["old numbers"], "old.txt", { type: "text/plain" }));
const fileId = (await call(olga, "POST", `${G}/attachments`, form)).body.id;
const withFile = (await call(olga, "POST", `${G}/messages`, { body: "an old file", attachments: [fileId] })).body;
const kept = (await call(olga, "POST", `${G}/messages`, { body: "old, and pinned" })).body;
await call(olga, "POST", `${G}/messages/${kept.id}/pin`, { pinned: true });
const recent = (await call(olga, "POST", `${G}/messages`, { body: "said just now" })).body;
const answer = (await call(nina, "POST", `${G}/messages`, { body: "an answer to something old", replyTo: old.id })).body;
await sql`update messages set created_at = now() - interval '40 days' where id in (${old.id}, ${withFile.id}, ${kept.id})`;

r = await call(ada, "PUT", `${W}/retention`, { days: 30 });
expect(r.status === 403, `how long things are kept is the owner's to say (${r.status})`);
r = await call(olga, "PUT", `${W}/retention`, { days: -1 });
expect(r.status === 400, `not for less than a day (${r.status})`);
r = await call(olga, "GET", `${G}/messages`);
expect((r.body.messages as any[]).some((m) => m.id === old.id), "until it is asked for, everything is kept");
r = await call(olga, "PUT", `${W}/retention`, { days: 30 });
expect(r.status === 200 && r.body.days === 30, `the owner asks for thirty days (${r.status})`);
await settle(2500);
r = await call(olga, "GET", `${G}/messages`);
const ids = (r.body.messages as any[]).map((m) => m.id);
const left = (r.body.messages as any[]).find((m) => m.id === old.id);
expect(!ids.includes(withFile.id) && left?.deleted === true && left.body === "", "what is older is gone: of a message answers still hang under, only the place they hang from is left");
expect(ids.includes(recent.id), "what is newer stays");
r = await call(olga, "GET", `${G}/messages/${answer.id}/thread`);
expect(r.body.root.deleted === true && (r.body.answers as any[]).some((m) => m.id === answer.id), "an answer to something gone included, in its thread");
r = await call(olga, "GET", `${G}/messages`);
expect(ids.includes(kept.id), "and what was pinned stays past its day");
r = await call(olga, "GET", `/api/attachments/${fileId}`);
expect(r.status === 404, `the file of a message that went is gone with it (${r.status})`);
r = await call(ada, "GET", `${W}/retention`);
expect(r.status === 200 && r.body.days === 30, `an admin reads what was set (${r.body.days})`);
r = await call(ada, "GET", `${W}/actions`);
expect(r.body.actions[0].action === "retention" && r.body.actions[0].target === "messages are kept 30 days", "and the record says who set it");
// another workspace keeps everything, whatever this one said
const other = await workspace("rc2", "Other", olga);
const theirs = (await call(olga, "POST", `${other.W}/channels/${other.general.id}/messages`, { body: "old, elsewhere" })).body;
await sql`update messages set created_at = now() - interval '400 days' where id = ${theirs.id}`;
await call(olga, "PUT", `${W}/retention`, { days: 30 });
await settle(2000);
r = await call(olga, "GET", `${other.W}/channels/${other.general.id}/messages`);
expect((r.body.messages as any[]).some((m) => m.id === theirs.id), "a workspace that asked for nothing keeps everything");
await call(olga, "PUT", `${W}/retention`, { days: 0 });
r = await call(ada, "GET", `${W}/retention`);
expect(r.body.days === 0, "and set back to nothing, this one keeps everything again");
done();
