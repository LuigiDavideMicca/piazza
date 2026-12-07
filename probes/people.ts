// the people of a workspace: who is deactivated, a guest whose last day
// passed, links that let in many, invites by the hundred - checked against a
// running piazza, from the side of whoever should be kept out:
//   bun probes/people.ts http://localhost:5100
//
// A deactivated member and an expired guest hit every route under
// /api/w/{workspace} the api declares, the files, the emoji, the sockets;
// a link is pushed past its uses, used after it was taken back, guessed,
// and written by somebody the workspace does not let invite.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { call, done, expect, run, settle, socket, user, workspace, type Client } from "./kit";

const olga = await user("olga"); // owner
const otto = await user("otto"); // a second owner
const ada = await user("ada"); // admin
const abe = await user("abe"); // another admin
const marco = await user("marco");
const nina = await user("nina");
const gina = await user("gina"); // guest
const { slug, W, general } = await workspace("pp", "People", olga, [[otto, "admin"], [ada, "admin"], [abe, "admin"], [marco, "member"], [nina, "member"], [gina, "guest"]]);
expect((await call(olga, "POST", `${W}/members/role`, { username: otto.username, role: "owner" })).status === 200, "otto is made a second owner");
const G = `${W}/channels/${general.id}`;
const view = async (who: Client) => (await call(who, "GET", W)).body;
const away = async (who: Client = olga) => (await call(who, "GET", `${W}/members/away`)).body.people as any[];
const deactivate = (by: Client, who: Client) => call(by, "POST", `${W}/members/${who.id}/deactivate`);
const reactivate = (by: Client, who: Client, body: Record<string, unknown> = {}) => call(by, "POST", `${W}/members/${who.id}/reactivate`, body);
const refused = async (who: Client, topic: string) => {
  const s = socket(who, topic);
  const code = await Promise.race([s.closed, Bun.sleep(4000).then(() => 0)]);
  s.ws.close();
  return code;
};
const accept = (who: Client, token: string) => call(who, "POST", `/api/invites/${token}/accept`);
const soon = (ms: number) => new Date(Date.now() + ms).toISOString();

// --- what nina leaves behind ------------------------------------------------------------------
const vault = (await call(olga, "POST", `${W}/channels`, { slug: "vault", name: "vault", kind: "private", topic: "" })).body;
await call(olga, "POST", `${W}/channels/${vault.id}/members`, { userId: nina.id });
const form = new FormData();
form.append("file", new File(["the minutes of the meeting"], "minutes.txt", { type: "text/plain" }));
const file = (await call(nina, "POST", `${G}/attachments`, form)).body;
const said = (await call(nina, "POST", `${G}/messages`, { body: "the minutes are attached", attachments: [file.id] })).body;
const secret = (await call(nina, "POST", `${W}/channels/${vault.id}/messages`, { body: "in the vault" })).body;
expect(said?.id > 0 && secret?.id > 0 && file?.id, "nina writes in the commons, with a file, and in a private room");

// --- who may deactivate whom -----------------------------------------------------------------
for (const who of [marco, gina]) {
  const r = await deactivate(who, nina);
  expect(r.status === 403 || r.status === 404, `${who.name} deactivates nobody (${r.status})`);
}
let r = await deactivate(ada, olga);
expect(r.status === 403, `an admin does not deactivate an owner (${r.status})`);
r = await deactivate(ada, abe);
expect(r.status === 403, `nor another admin (${r.status})`);
r = await deactivate(ada, ada);
expect(r.status === 409, `nobody deactivates themselves: they leave (${r.status})`);
r = await call(ada, "POST", `${W}/members/999999999/deactivate`);
expect(r.status === 404, `nobody who is not here (${r.status})`);
r = await call(ada, "POST", `${W}/members/x/deactivate`);
expect(r.status === 400, `an id is a number (${r.status})`);
expect((await call(marco, "GET", `${W}/members/away`)).status === 403, "a member does not read who is away");

// --- nina, deactivated, finds every door shut ----------------------------------------------------
const sockets = [socket(nina, `workspace:${(await view(olga)).workspace.id}`), socket(nina, `channel:${general.id}`), socket(nina, `thread:${said.id}`)];
await Promise.all(sockets.map((s) => s.opened));
r = await deactivate(ada, nina);
expect(r.status === 200, `an admin deactivates a member (${r.status})`);
const cut = await Promise.all(sockets.map((s) => Promise.race([s.closed, Bun.sleep(4000).then(() => 0)])));
expect(cut.every((code) => code !== 0), `every socket she held on the workspace is cut at once (${cut.join(", ")})`);
for (const topic of [`workspace:${(await view(olga)).workspace.id}`, `channel:${general.id}`, `channel:${vault.id}`, `thread:${said.id}`, `thread:${secret.id}`]) {
  expect((await refused(nina, topic)) === 4403, `and asking again, ${topic.split(":")[0]} is refused`);
}
expect((await refused(nina, `user:${nina.id}`)) === 0, "her own topic is still hers: she has an account, and other workspaces");

// every route the api declares under a workspace, as the generated types list them
const routes = [...new Set(readFileSync(new URL("../.borgo/api-types.d.ts", import.meta.url), "utf8").match(/"(GET|POST|PUT|PATCH|DELETE) \/api\/w\/\{workspace\}[^"]*"/g) ?? [])].map((k) => k.slice(1, -1));
const fill = (path: string) =>
  path
    .replace("{workspace}", slug)
    .replace("{channel}", String(general.id))
    .replace("{message}", String(said.id))
    .replace("{user}", String(olga.id))
    .replace("{id}", "1")
    .replace("{name}", "x")
    .replace("{token}", "x");
// a route that reads its body before it asks who is calling refuses the
// empty one with a 400: that is a door shut too, and says nothing
const opened: string[] = [];
const early: string[] = [];
for (const route of routes) {
  const [method, path] = route.split(" ");
  const res = await call(nina, method, fill(path), method === "GET" || method === "DELETE" ? undefined : {});
  if (res.status === 400) early.push(route);
  else if (res.status !== 404) opened.push(`${route} ${res.status}`);
}
expect(routes.length > 80 && opened.length === 0, `all ${routes.length} routes under the workspace answer her as a stranger (${opened.slice(0, 6).join("; ")}; refused for the empty body first: ${early.length})`);
r = await call(nina, "GET", `/api/attachments/${file.id}`);
expect(r.status === 404, `her own file is not hers to fetch from a workspace she is out of (${r.status})`);
r = await call(nina, "GET", "/api/workspaces");
expect(!(r.body.workspaces as any[]).some((w) => w.slug === slug), "and the workspace is not among hers");
const link = (await call(olga, "POST", `${W}/invites`, { role: "member", maxUses: 5, days: 1 })).body;
r = await accept(nina, link.token);
expect(r.status === 403, `no link lets her back in: that is the admins' (${r.status})`);
r = await call(olga, "GET", `${W}/invites`);
expect((r.body.invites as any[]).find((i) => i.id === link.id)?.uses === 0, "and her try did not spend a use");

// --- what she left stays, signed, with a mark ------------------------------------------------
r = await call(marco, "GET", `${G}/messages`);
const kept = (r.body.messages as any[]).find((m) => m.id === said.id);
expect(kept?.displayName === "nina" && kept?.attachments?.length === 1, "her message and its file stay in the room, under her name");
expect((await call(marco, "GET", `/api/attachments/${file.id}`)).status === 200, "and the room still opens the file");
let v = await view(marco);
expect((v.deactivated as number[]).includes(nina.id) && !(v.members as any[]).some((p) => p.id === nina.id), "the workspace marks her as deactivated, and lists her among its people no more");
const list = await away(ada);
expect(list.length === 1 && list[0].id === nina.id && list[0].why === "deactivated" && list[0].by === "ada" && list[0].role === "member", "the admins read that she is away, why, and by whom");
r = await call(marco, "POST", `${W}/dms`, { userId: nina.id });
expect(r.status >= 400, `nobody opens a new conversation with her (${r.status})`);
r = await call(ada, "POST", `${W}/members/role`, { username: nina.username, role: "guest" });
expect(r.status === 404, `nor changes the role of somebody away (${r.status})`);
r = await deactivate(ada, nina);
expect(r.status === 404, `nor deactivates her twice (${r.status})`);

// --- back, with everything ---------------------------------------------------------------------
r = await reactivate(marco, nina);
expect(r.status === 403, `a member brings nobody back (${r.status})`);
r = await reactivate(ada, nina, { until: soon(86400_000) });
expect(r.status === 400, `a member comes back with no last day: that is a guest's (${r.status})`);
r = await reactivate(ada, nina);
expect(r.status === 200, `an admin brings her back (${r.status})`);
v = await view(nina);
expect(v?.workspace?.role === "member" && (v.channels as any[]).some((c) => c.id === vault.id), "as a member, in the private room she was in");
r = await call(nina, "GET", `${W}/channels/${vault.id}/messages`);
expect(r.status === 200 && (r.body.messages as any[]).some((m) => m.id === secret.id), "reading what she wrote there");
expect(!(await view(marco)).deactivated.includes(nina.id) && (await away()).length === 0, "and the mark is gone");

// --- owners ----------------------------------------------------------------------------------
r = await deactivate(olga, otto);
expect(r.status === 200, `an owner deactivates another owner (${r.status})`);
r = await call(olga, "POST", `${W}/members/role`, { username: olga.username, role: "admin" });
expect(r.status === 409, `an owner who is away is no owner: the last one does not step down (${r.status})`);
r = await call(olga, "DELETE", `${W}/members/${olga.id}`);
expect(r.status === 409, `nor leaves (${r.status})`);
r = await reactivate(ada, otto);
expect(r.status === 403, `an admin does not bring back an owner (${r.status})`);
r = await reactivate(olga, otto);
expect(r.status === 200 && (await view(otto))?.workspace?.role === "owner", `an owner does, as the owner he was (${r.status})`);
// two owners, each deactivating the other at the same moment: one of them stays
const [a, b] = await Promise.all([deactivate(olga, otto), deactivate(otto, olga)]);
const owners = ((await view(ada)).members as any[]).filter((p) => p.role === "owner").length;
expect(owners === 1 && [a.status, b.status].sort().join() !== "200,200", `two owners deactivating each other at once leave one owner (${a.status} ${b.status})`);
const gone = a.status === 200 ? otto : olga;
const stayed = gone === olga ? otto : olga;
expect((await reactivate(stayed, gone)).status === 200, "and the one left brings the other back");

// --- let go for good, from away ------------------------------------------------------------------
const passing = await user("passing");
await accept(passing, (await call(olga, "POST", `${W}/invites`, { role: "member" })).body.token);
const note = (await call(passing, "POST", `${G}/messages`, { body: "passing through" })).body;
await deactivate(ada, passing);
r = await call(ada, "DELETE", `${W}/members/${passing.id}`);
expect(r.status === 200 && !(await away()).some((p) => p.id === passing.id), `somebody away can be removed for good (${r.status})`);
expect(((await call(marco, "GET", `${G}/messages`)).body.messages as any[]).some((m) => m.id === note.id), "and what they wrote stays");

// --- a guest's last day ----------------------------------------------------------------------------
r = await call(ada, "PUT", `${W}/members/${marco.id}/until`, { until: soon(86400_000) });
expect(r.status === 409, `a member has no last day (${r.status})`);
r = await call(marco, "PUT", `${W}/members/${gina.id}/until`, { until: soon(86400_000) });
expect(r.status === 403, `a member sets nobody's (${r.status})`);
r = await call(ada, "PUT", `${W}/members/${gina.id}/until`, { until: new Date(Date.now() - 60_000).toISOString() });
expect(r.status === 400 && r.body.field === "until", `a last day is ahead (${r.status})`);
r = await call(ada, "PUT", `${W}/members/${gina.id}/until`, { until: new Date(Date.now() + 6 * 365 * 86400_000).toISOString() });
expect(r.status === 400, `and within five years (${r.status})`);
r = await call(ada, "PUT", `${W}/members/${gina.id}/until`, { until: soon(86400_000) });
expect(r.status === 200 && ((await view(olga)).members as any[]).find((p) => p.id === gina.id)?.until, `an admin gives a guest a last day, and the people page reads it (${r.status})`);
r = await call(olga, "POST", `${W}/members/role`, { username: gina.username, role: "member" });
expect(r.status === 200 && !((await view(olga)).members as any[]).find((p) => p.id === gina.id)?.until, "made a member, she has no last day any more");
await call(olga, "POST", `${W}/members/role`, { username: gina.username, role: "guest" });

r = await call(ada, "POST", `${W}/invites`, { role: "member", until: soon(86400_000) });
expect(r.status === 400 && r.body.field === "until", `an invite for a member carries no last day (${r.status})`);
const visitor = await user("visitor");
const brief = (await call(olga, "POST", `${W}/invites`, { role: "guest", until: soon(7_000), rooms: [vault.id] })).body;
r = await accept(visitor, brief.token);
v = await view(visitor);
expect(r.status === 200 && v?.workspace?.role === "guest" && (v.channels as any[]).some((c) => c.id === vault.id), `a guest invited for a few seconds walks in, into the room the invite named (${r.status})`);
const lingering = socket(visitor, `channel:${vault.id}`);
await lingering.opened;
const late = (await call(ada, "POST", `${W}/invites`, { role: "guest", until: soon(5_000) })).body;
await Bun.sleep(7_500);
// before any sweep: every request asks the day
r = await call(visitor, "GET", W);
expect(r.status === 404, `past the last day, the workspace is closed to her at once (${r.status})`);
expect((await call(visitor, "GET", `${W}/channels/${vault.id}/messages`)).status === 404, "and its rooms");
expect((await call(visitor, "GET", `/api/attachments/${file.id}`)).status === 404, "and its files");
expect((await refused(visitor, `channel:${vault.id}`)) === 4403, "and its topics, asked again");
expect((await call(await user("tardy"), "GET", `/api/invites/${late.token}`)).status === 404, "an invite for a guest whose last day has passed opens nothing");
// the sweep: within a tick of the clock, the row goes away and the socket with it
let swept = false;
for (let k = 0; k < 40 && !swept; k++) {
  swept = (await away()).some((p) => p.id === visitor.id && p.why === "expired");
  if (!swept) await Bun.sleep(1000);
}
expect(swept, "the sweep puts her away, as expired");
expect((await Promise.race([lingering.closed, Bun.sleep(4000).then(() => 0)])) !== 0, "and the socket she still held is cut");
r = await reactivate(ada, visitor, { until: soon(86400_000) });
expect(r.status === 200 && (await call(visitor, "GET", W)).status === 200, `an admin gives her a new last day, and she is back (${r.status})`);

// --- who writes links ----------------------------------------------------------------------------
for (const body of [{ role: "member", maxUses: 10 }, { role: "member" }]) {
  r = await call(marco, "POST", `${W}/invites`, body);
  expect(r.status === 403, `a member writes no invite while the workspace keeps that for its admins (${JSON.stringify(body)}: ${r.status})`);
}
r = await call(marco, "POST", `${W}/invites/bulk`, { emails: ["a@example.test"] });
expect(r.status === 403, `nor many (${r.status})`);
expect((await call(gina, "POST", `${W}/invites`, { role: "guest", maxUses: 2 })).status === 403, "nor does a guest");
for (const [body, field] of [
  [{ maxUses: 501 }, "maxUses"],
  [{ maxUses: -3 }, "maxUses"],
  [{ maxUses: 5, days: 31 }, "days"],
  [{ maxUses: 5, days: -1 }, "days"],
  [{ maxUses: 5, email: "one@example.test" }, "email"],
  [{ maxUses: 5, role: "owner" }, "role"],
] as const) {
  r = await call(olga, "POST", `${W}/invites`, body);
  expect(r.status === 400 && r.body.field === field, `refused: ${JSON.stringify(body)} (${r.status} ${r.body.field})`);
}
r = await call(ada, "POST", `${W}/invites`, { role: "admin", maxUses: 5 });
expect(r.status === 403, `an admin writes no link that makes admins (${r.status})`);

// --- a link for three --------------------------------------------------------------------------
const three = (await call(ada, "POST", `${W}/invites`, { role: "member", maxUses: 3, days: 2 })).body;
expect(three.maxUses === 3 && /^[0-9a-f]{48}$/.test(three.token) && Math.abs(new Date(three.expiresAt).getTime() - Date.now() - 2 * 86400_000) < 60_000, "a link for three, open two days");
const walkers = [await user("w1"), await user("w2"), await user("w3"), await user("w4")];
for (const who of walkers.slice(0, 2)) expect((await accept(who, three.token)).status === 200, `${who.name} walks in through it`);
r = await call(ada, "GET", `${W}/invites`);
const shown = (r.body.invites as any[]).find((i) => i.id === three.id);
expect(shown?.uses === 2 && shown?.maxUses === 3 && shown?.usedBy?.length === 2 && shown?.token === "", `the page reads its uses and who used it, and never its secret (${JSON.stringify(shown)})`);
const [third, fourth] = await Promise.all([accept(walkers[2], three.token), accept(walkers[3], three.token)]);
expect([third.status, fourth.status].sort().join(" ") === "200 404", `two racing for its last use: one walks in, the other finds it used (${third.status} ${fourth.status})`);
expect((await call(walkers[3], "GET", `/api/invites/${three.token}`)).status === 404, "a link used up reads as gone");
expect(((await call(ada, "GET", `${W}/invites`)).body.invites as any[]).every((i) => i.id !== three.id), "and leaves the list of invites in flight");
expect((await accept(walkers[0], three.token)).status === 404, "whoever already used it does not walk in twice");

// --- taken back --------------------------------------------------------------------------------
const wide = (await call(ada, "POST", `${W}/invites`, { role: "member", maxUses: 50, days: 30 })).body;
await accept(await user("early"), wide.token);
await call(olga, "PUT", `${W}/permissions`, { permission: "invite", level: "members" });
r = await call(marco, "POST", `${W}/invites/${wide.id}/revoke`);
expect(r.status === 200 && (await call(await user("peek"), "GET", `/api/invites/${wide.token}`)).status === 200, "a member who may invite takes back none of an admin's links");
const marcos = (await call(marco, "POST", `${W}/invites`, { role: "member", maxUses: 4 })).body;
expect(marcos?.maxUses === 4, "a member writes a link once the workspace lets members invite");
r = await call(marco, "POST", `${W}/invites`, { role: "guest", rooms: [vault.id] });
expect(r.status === 403 && r.body.field === "rooms", `but names no private room: that is an admin's (${r.status})`);
r = await call(marco, "POST", `${W}/invites`, { role: "guest", rooms: [general.id] });
expect(r.status === 403 && r.body.field === "rooms", `nor any room for a guest (${r.status})`);
r = await call(marco, "POST", `${W}/invites`, { role: "member", rooms: [general.id] });
expect(r.status === 201, `a public room for a member is one they could walk into anyway (${r.status})`);
await call(olga, "PUT", `${W}/permissions`, { permission: "invite", level: "admins" });
expect((await call(await user("after"), "GET", `/api/invites/${marcos.token}`)).status === 404, "the setting taken back, a member's link opens nothing");
r = await call(ada, "POST", `${W}/invites/${wide.id}/revoke`);
expect(r.status === 200, `an admin takes the link back (${r.status})`);
const latecomer = await user("latecomer");
expect((await call(latecomer, "GET", `/api/invites/${wide.token}`)).status === 404 && (await accept(latecomer, wide.token)).status === 404, "a link taken back opens nothing");
expect((await call(olga, "POST", `${W}/invites/x/revoke`)).status === 400, "an invite id is a number");

// --- guessing ------------------------------------------------------------------------------------
const one = (await call(ada, "POST", `${W}/invites`, { role: "member" })).body;
const hash = createHash("sha256").update(one.token).digest("hex");
const guesser = await user("guesser");
for (const [what, token] of [
  ["a random secret", randomBytes(24).toString("hex")],
  ["the hash the database keeps", hash],
  ["the secret in capitals", one.token.toUpperCase()],
  ["the secret cut short", one.token.slice(0, 47)],
  ["the invite's number", String(one.id)],
]) {
  const read = await call(guesser, "GET", `/api/invites/${token}`);
  const taken = await accept(guesser, token);
  expect(read.status === 404 && taken.status === 404, `${what} opens nothing (${read.status} ${taken.status})`);
}
r = await call(guesser, "DELETE", `${W}/invites/${one.token}`);
expect(r.status === 404, `somebody outside takes nothing back (${r.status})`);
expect((await accept(guesser, one.token)).status === 200, "the secret itself still does");

// --- the rooms an invite names -------------------------------------------------------------------
const quiet = (await call(olga, "POST", `${W}/channels`, { slug: "quiet", name: "quiet", kind: "public", topic: "" })).body;
const elsewhere = await user("elsewhere");
const other = await workspace("pq", "Elsewhere", elsewhere);
r = await call(ada, "POST", `${W}/invites`, { role: "member", rooms: [other.general.id] });
expect(r.status === 403 && r.body.field === "rooms", `a room of another workspace is no room here (${r.status})`);
r = await call(ada, "POST", `${W}/invites`, { role: "member", rooms: Array.from({ length: 21 }, (_, k) => k + 1) });
expect(r.status === 400 && r.body.field === "rooms", `twenty rooms at most (${r.status})`);
const roomy = (await call(ada, "POST", `${W}/invites`, { role: "guest", maxUses: 2, rooms: [quiet.id] })).body;
const g2 = await user("g2");
await accept(g2, roomy.token);
v = await view(g2);
expect((v.channels as any[]).map((c) => c.id).join() === String(quiet.id), "a guest lands in the room the invite named, and in no other");
// the writer demoted to a member who may still invite: the invite is worth
// what they may do today, and letting a guest into a room is not that
await call(olga, "POST", `${W}/members/role`, { username: ada.username, role: "member" });
await call(olga, "PUT", `${W}/permissions`, { permission: "invite", level: "members" });
const g3 = await user("g3");
r = await accept(g3, roomy.token);
expect(r.status === 200 && ((await view(g3)).channels as any[]).length === 0, `a guest link written by an admin who is now a member lets the guest in, into no room (${r.status})`);
await call(olga, "PUT", `${W}/permissions`, { permission: "invite", level: "admins" });
await call(olga, "POST", `${W}/members/role`, { username: ada.username, role: "admin" });

// --- many at once --------------------------------------------------------------------------------
r = await call(ada, "POST", `${W}/invites/bulk`, { emails: Array.from({ length: 101 }, (_, k) => `p${k}-${run}@example.test`) });
expect(r.status === 400 && r.body.field === "emails", `a hundred addresses at most (${r.status})`);
r = await call(ada, "POST", `${W}/invites/bulk`, { emails: ["fine@example.test", "not an address", "also@wrong"] });
expect(r.status === 400 && r.body.field === "emails" && /not/.test(r.body.error) && /also@wrong/.test(r.body.error), `one bad address refuses the lot, and is named (${r.status} ${r.body.error})`);
r = await call(ada, "POST", `${W}/invites/bulk`, { emails: [] });
expect(r.status === 400, `nobody is no list (${r.status})`);
r = await call(ada, "POST", `${W}/invites/bulk`, { emails: [`b1-${run}@example.test, b2-${run}@example.test`, `B1-${run}@example.test\nb3-${run}@example.test`], role: "guest", rooms: [quiet.id] });
const many = r.body.invites as any[];
expect(r.status === 201 && many.length === 3 && many.every((i) => /^[0-9a-f]{48}$/.test(i.token) && !i.sent && i.maxUses === 1), `three addresses, each once, three links of one use, given back since no letter went (${r.status} ${many?.length})`);
const bea = await user("bea");
expect((await accept(bea, many[1].token)).status === 200 && (await view(bea)).channels.some((c: any) => c.id === quiet.id), "one of them walks in, as a guest, into the named room");
expect((await accept(await user("b2"), many[1].token)).status === 404, "and the link is spent");
r = await call(ada, "GET", `${W}/invites`);
expect((r.body.invites as any[]).filter((i) => many.some((m) => m.id === i.id)).length === 2, "the two others wait in the list");

done();
