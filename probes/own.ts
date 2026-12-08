// what is one person's own - the sections of their sidebar, what they half
// wrote - and the statistics only a workspace's admins read, checked
// against a running piazza:  bun probes/own.ts http://localhost:5100
import { call, done, expect, settle, socket, user, workspace } from "./kit";

const olga = await user("olga");
const marco = await user("marco");
const nina = await user("nina");
const gina = await user("gina");
const sam = await user("sam");
const { W, general } = await workspace("ow", "Own", olga, [[marco, "member"], [nina, "admin"], [gina, "guest"]]);
const G = `${W}/channels/${general.id}`;
const vault = (await call(olga, "POST", `${W}/channels`, { slug: "vault", name: "vault", kind: "private", topic: "" })).body;
await call(olga, "POST", `${W}/channels/${vault.id}/members`, { userId: marco.id });

// --- sections ----------------------------------------------------------------------
let r = await call(marco, "POST", `${W}/sections`, { name: "  Clients  " });
expect(r.status === 201 && r.body.name === "Clients", `a section is made, its name trimmed (${r.status})`);
const clients = r.body.id;
for (const [what, name] of [["no name", "   "], ["a name of 41 characters", "x".repeat(41)]] as const) {
  r = await call(marco, "POST", `${W}/sections`, { name });
  expect(r.status === 400 && r.body.field === "name", `not with ${what} (${r.status})`);
}
r = await call(marco, "POST", `${W}/sections`, { name: "CLIENTS" });
expect(r.status === 409, `nor two of one name (${r.status})`);
const bell = socket(marco, `user:${marco.id}`);
await bell.opened;
r = await call(marco, "PUT", `${W}/channels/${vault.id}/section`, { section: clients, before: 0 });
expect(r.status === 200, `a private room one is in goes in (${r.status})`);
await settle();
expect(bell.heard("changed").length > 0, "and every tab of its person is told");
r = await call(olga, "PATCH", `${W}/sections/${clients}`, { name: "Mine now" });
expect(r.status === 404, `nobody renames another's section (${r.status})`);
r = await call(olga, "DELETE", `${W}/sections/${clients}`);
expect(r.status === 404, `nor deletes it (${r.status})`);
r = await call(olga, "PUT", `${G}/section`, { section: clients, before: 0 });
expect(r.status === 404, `nor puts a room in it (${r.status})`);
r = await call(nina, "PUT", `${W}/channels/${vault.id}/section`, { section: 0, before: 0 });
expect(r.status === 404, `a room one cannot read is placed nowhere (${r.status})`);
r = await call(gina, "PUT", `${G}/section`, { section: 0, before: 0 });
expect(r.status === 404, `a guest has no public room it was not let into (${r.status})`);
r = await call(sam, "GET", `${W}/sections`);
expect(r.status === 404, `a stranger has no sections here (${r.status})`);
r = await call(olga, "GET", W);
expect(Array.isArray(r.body.sections) && r.body.sections.length === 0, "the owner reads none of a member's sections");
for (let i = 0; i < 49; i++) await call(marco, "POST", `${W}/sections`, { name: `s${i}` });
r = await call(marco, "POST", `${W}/sections`, { name: "one too many" });
expect(r.status === 409, `fifty at most (${r.status})`);
r = await call(marco, "PUT", `${W}/sections`, { order: [clients, clients, 999999999] });
expect(r.status === 200, `ordered, whatever ids came (${r.status})`);
await call(olga, "DELETE", `${W}/channels/${vault.id}/members/${marco.id}`);
r = await call(marco, "GET", `${W}/sections`);
expect((r.body.sections as any[]).find((s) => s.id === clients)?.rooms.length === 0, "a room taken away leaves the section");

// --- drafts ------------------------------------------------------------------------
// a room taken away sent the person's sockets to dial again: a new one listens
bell.ws.close();
const ear = socket(marco, `user:${marco.id}`);
await ear.opened;
r = await call(marco, "PUT", `${G}/draft`, { thread: 0, body: "the plan, half", tab: "probe" });
expect(r.status === 200 && r.body.body === "the plan, half" && r.body.updatedAt, `a draft is kept (${r.status})`);
await settle();
expect(ear.heard("draft").some((e) => e.data.body === "the plan, half" && e.data.tab === "probe"), "and said to its person's tabs, with the tab that wrote it");
r = await call(olga, "GET", `${G}/draft`);
expect(r.status === 200 && r.body.body === "", `nobody else reads it (${JSON.stringify(r.body.body)})`);
r = await call(marco, "PUT", `${G}/draft`, { thread: 0, body: "x".repeat(8001), tab: "probe" });
expect(r.status === 400, `no longer than a message (${r.status})`);
r = await call(marco, "PUT", `${G}/draft`, { thread: 2147483000, body: "x", tab: "probe" });
expect(r.status === 404, `nor for a thread that is not of the room (${r.status})`);
r = await call(nina, "PUT", `${W}/channels/${vault.id}/draft`, { thread: 0, body: "x", tab: "probe" });
expect(r.status === 404, `nor in a room one cannot read (${r.status})`);
r = await call(sam, "GET", `${G}/draft`);
expect(r.status === 404, `nor by a stranger (${r.status})`);
r = await call(marco, "POST", `${G}/messages`, { body: "the plan, whole", draft: 0 });
expect(r.status === 201, `sent (${r.status})`);
r = await call(marco, "GET", `${G}/draft`);
expect(r.body.body === "", "and the draft it was is gone");
await call(marco, "PUT", `${G}/draft`, { thread: 0, body: "again", tab: "probe" });
r = await call(marco, "PUT", "/api/profile/drafts", { local: true });
expect(r.status === 200 && r.body.local === true, `drafts kept on the device only (${r.status})`);
r = await call(marco, "GET", `${G}/draft`);
expect(r.body.body === "", "and what the server held is gone");
r = await call(marco, "PUT", `${G}/draft`, { thread: 0, body: "x", tab: "probe" });
expect(r.status === 409, `and it takes none (${r.status})`);
await call(marco, "PUT", "/api/profile/drafts", { local: false });

// --- statistics ----------------------------------------------------------------------
for (const [who, what] of [[marco, "a member"], [gina, "a guest"]] as const) {
  r = await call(who, "GET", `${W}/statistics`);
  expect(r.status === 403, `${what} reads no statistics (${r.status})`);
  r = await call(who, "GET", `${W}/statistics/export`);
  expect(r.status === 403, `nor downloads them (${r.status})`);
}
r = await call(sam, "GET", `${W}/statistics`);
expect(r.status === 404, `a stranger finds no workspace (${r.status})`);
r = await call(nina, "GET", `${W}/statistics?by=week`);
expect(r.status === 200 && r.body.by === "week" && r.body.minCount >= 3, `an admin reads them (${r.status})`);
for (const [what, query] of [["a range of three years", "from=2020-01-01&to=2023-01-01"], ["a range backwards", "from=2026-02-01&to=2026-01-01"], ["a day that is not one", "from=yesterday"], ["a period that is not one", "by=hour"]] as const) {
  r = await call(olga, "GET", `${W}/statistics?${query}`);
  expect(r.status === 400, `not for ${what} (${r.status})`);
}
r = await call(olga, "GET", `${W}/statistics/export?table=rooms`);
expect(r.status === 200 && String(r.headers.get("content-type")).includes("text/csv") && String(r.body).startsWith("id,name,kind,messages,files"), `the rooms as CSV (${r.status})`);
r = await call(olga, "GET", "/api/admin/statistics");
expect(r.status === 404, `the instance's are nobody's but its admins' (${r.status})`);

ear.ws.close();
done();
