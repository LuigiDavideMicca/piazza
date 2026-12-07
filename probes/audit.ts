// the security log, checked against a running piazza from an attacker's side:
//   bun probes/audit.ts http://localhost:5500
// Who reads which lines, what an export holds, what a spreadsheet would run,
// and that nothing in the table is a secret, a message or a whole address.
// It makes its instance admin, and reads the table itself, through the
// database in .env, which bun reads.
import { sql } from "bun";
import { base, browser, call, done, enrol, expect, run, user, workspace, type Client } from "./kit";

const password = "correct horse battery staple";
const olga = await user("olga"); // owns the workspace
const ada = await user("ada"); // an admin of it, not an owner
const marco = await user("marco"); // a member
const eve = await user("eve"); // owns another workspace
const root = await user("root"); // runs the instance
await sql`update users set instance_admin = true where id = ${root.id}`;
// the first account of an empty instance is its admin: on a fresh database that is olga
await sql`update users set instance_admin = false where id in (${olga.id}, ${marco.id}, ${eve.id})`;
const { W, slug, general } = await workspace("au", "Audit", olga, [[ada, "admin"], [marco, "member"]]);
const other = await workspace("au2", "Elsewhere", eve);
const nobody: Client = { cookies: new Map(), name: "", id: 0, username: "" };

// what an attacker leaves behind: a password typed into the name's field, a
// guess at a password, a message that must never reach the log
const typedAsName = `hunter2-typed-in-the-wrong-field-${run}`;
const guessed = `a-wrong-guess-${run}`;
const said = `the launch code is 4471-${run}`;
await call(olga, "POST", `${W}/channels/${general.id}/messages`, { body: said });

// --- what gets written ------------------------------------------------------------
const stranger = await browser();
let r = await call(stranger, "POST", "/api/login", { username: olga.username, password: guessed });
expect(r.status === 401, `a wrong password is refused (${r.status})`);
r = await call(stranger, "POST", "/api/login", { username: typedAsName, password: guessed });
expect(r.status === 401, `and a name that is nobody's (${r.status})`);
const olgaElsewhere = await browser();
r = await call(olgaElsewhere, "POST", "/api/login", { username: olga.username, password }, { "user-agent": "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0" });
expect(r.status === 200, `the right one signs in (${r.status})`);
await call(olgaElsewhere, "POST", "/api/logout");

// a second step, a wrong code, and a recovery code spent
const step = await enrol(olga);
const withCode = await browser();
r = await call(withCode, "POST", "/api/login", { username: olga.username, password, code: "000000" });
expect(r.status === 401, `a wrong code is refused (${r.status})`);
r = await call(withCode, "POST", "/api/login", { username: olga.username, password, code: step.codes[0] });
expect(r.status === 200, `a recovery code signs in (${r.status})`);

// a bot, its token used under a hostile user agent, and taken away
r = await call(olga, "POST", `${W}/bots`, { name: '=HYPERLINK("http://e.example","x")' });
expect(r.status === 201, `the owner makes a bot with a name made to run in a spreadsheet (${r.status})`);
const bot = r.body.id as number;
const token = r.body.secret as string;
const hostile = `=cmd|' /C calc'!A0 ${token}`;
for (let i = 0; i < 3; i++) {
  const used = await fetch(`${base}/api/me`, { headers: { authorization: `Bearer ${token}`, "user-agent": hostile } });
  expect(used.status === 200, `the token opens its bot (${used.status})`);
}
r = await call(olga, "POST", `${W}/bots/${bot}/token`);
const rotated = r.body.secret as string;
await call(olga, "DELETE", `${W}/bots/${bot}`);
// a name made to run in a spreadsheet, and a role changed
await call(olga, "PATCH", W, { name: "@SUM(1+1)*cmd" });
await call(olga, "POST", `${W}/members/role`, { username: marco.username, role: "guest" });
await call(olga, "POST", `${W}/members/role`, { username: marco.username, role: "member" });
// what happens in the other workspace stays there
await call(eve, "POST", `${other.W}/bots`, { name: "eve's own bot" });
// a password changed, the wrong way first
r = await call(ada, "POST", "/api/profile/password", { current: guessed, next: `${password}!` });
expect(r.status === 403, `a wrong current password changes nothing (${r.status})`);
r = await call(ada, "POST", "/api/profile/password", { current: password, next: `${password}!` });
expect(r.status === 200, `the right one does (${r.status})`);

// --- who reads what ---------------------------------------------------------------
const kinds = (events: any[]) => new Set(events.map((e) => e.kind));
r = await call(olga, "GET", `${W}/security`);
expect(r.status === 200, `the owner reads the workspace's log (${r.status})`);
const owners = r.body.events as any[];
for (const kind of ["token.created", "token.used", "token.rotated", "token.revoked", "workspace.renamed", "role.changed"]) {
  expect(kinds(owners).has(kind), `it holds ${kind}`);
}
expect(owners.filter((e) => e.kind === "token.used").length === 1, `a token used three times is written once for the day (${owners.filter((e) => e.kind === "token.used").length})`);
expect(![...kinds(owners)].some((k) => k.startsWith("signin") || k.startsWith("password") || k.startsWith("twostep") || k === "signout"), "and no sign-in, password or second step: those are each person's and the instance's");
expect(!owners.some((e) => e.target.includes("eve's own bot")), "and nothing of another workspace");

for (const [who, c, want] of [
  ["a member", marco, 403],
  ["an admin who is not an owner", ada, 403],
  ["the owner of another workspace", eve, 404],
  ["somebody signed out", nobody, 401],
] as const) {
  r = await call(c, "GET", `${W}/security`);
  expect(r.status === want, `${who} reads none of it (${r.status})`);
  r = await call(c, "GET", `${W}/security/export?format=csv`);
  expect(r.status === want, `${who} exports none of it (${r.status})`);
}
r = await call(eve, "GET", `${other.W}/security?kind=token`);
expect(r.status === 200 && r.body.events.every((e: any) => e.workspace === other.slug), `eve reads her own, and only hers (${r.status})`);
for (const c of [olga, marco, eve]) {
  r = await call(c, "GET", "/api/admin/security");
  expect(r.status === 404, `@${c.username} is no instance admin: the instance's log is not there for them (${r.status})`);
  r = await call(c, "GET", "/api/admin/security/export?format=json");
  expect(r.status === 404, `nor its export (${r.status})`);
}
const botToken = (await call(eve, "POST", `${other.W}/bots`, { name: "reader" })).body.secret as string;
for (const path of [`${other.W}/security`, `${other.W}/security/export?format=csv`, "/api/profile/activity", "/api/admin/security"]) {
  const t = await fetch(base + path, { headers: { authorization: `Bearer ${botToken}` } });
  expect(t.status === 403 || t.status === 401 || t.status === 404, `a bot's token reads nothing of ${path} (${t.status})`);
}

// a person's own
r = await call(olga, "GET", "/api/profile/activity");
const mine = r.body.events as any[];
expect(r.status === 200 && mine.length > 0, `olga reads her own activity (${r.status})`);
expect(mine.some((e) => e.kind === "signin.password" && e.outcome === "failed" && e.reason === "wrong password"), "with the failed sign-in, and why");
expect(mine.some((e) => e.kind === "signin.password" && e.outcome === "ok" && e.agent === "Firefox on Linux"), "the one that worked, and the browser's family");
for (const kind of ["signout", "twostep.on", "recovery.used", "signin.second-step"]) expect(kinds(mine).has(kind), `and ${kind}`);
expect(mine.some((e) => e.kind === "signin.second-step" && e.outcome === "failed" && e.reason === "wrong code"), "and the wrong code");
expect(!mine.some((e) => e.workspace), "and nothing of a workspace");
r = await call(marco, "GET", "/api/profile/activity");
expect(r.status === 200 && !(r.body.events as any[]).some((e) => JSON.stringify(e).includes(olga.username)), "marco's own holds nothing of olga's");
r = await call(nobody, "GET", "/api/profile/activity");
expect(r.status === 401, `signed out, there is no own (${r.status})`);

// the instance's admin reads everything, filtered
r = await call(root, "GET", "/api/admin/security?kind=signin");
expect(r.status === 200 && r.body.events.length > 0 && r.body.events.every((e: any) => e.kind.startsWith("signin")), `the instance admin reads the sign-ins (${r.status})`);
const nobodys = (r.body.events as any[]).find((e) => e.outcome === "failed" && e.reason === "no such account");
expect(nobodys && nobodys.subject === "" && nobodys.actor === "", "a name that is nobody's is written as nobody, not as typed");
r = await call(root, "GET", "/api/admin/security?kind=DROP%20TABLE");
expect(r.status === 400, `a kind that is not one is refused (${r.status})`);
r = await call(root, "GET", "/api/admin/security?from=yesterday");
expect(r.status === 400, `a day that is not one is refused (${r.status})`);
r = await call(root, "GET", "/api/admin/security?from=2999-01-01");
expect(r.status === 200 && r.body.events.length === 0, "nothing is logged in the future");

// --- exports ----------------------------------------------------------------------
r = await call(olga, "GET", `${W}/security/export?format=csv`);
expect(r.status === 200 && (r.headers.get("content-type") ?? "").startsWith("text/csv") && /attachment/.test(r.headers.get("content-disposition") ?? ""), `the owner downloads it as CSV (${r.status})`);
const csv = String(r.body);
// every cell, split as a spreadsheet would: quoted cells may hold commas and quotes
const cells: string[] = [];
for (const line of csv.trim().split(/\r?\n/)) {
  for (const m of line.matchAll(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)) {
    if (m[0] === "") continue;
    cells.push(m[1].startsWith('"') ? m[1].slice(1, -1).replaceAll('""', '"') : m[1]);
  }
}
expect(cells.length > 10, `with its cells (${cells.length})`);
expect(!cells.some((c) => /^[=+\-@\t\r]/.test(c)), "and no cell a spreadsheet would run: a name and a user agent made to were defused");
expect(csv.includes("'=HYPERLINK") && csv.includes("'@SUM"), "the names are there, begun with an apostrophe");
expect(!csv.includes("cmd|"), "a user agent is never written as it came, only its family");
r = await call(olga, "GET", `${W}/security/export?format=json&kind=token`);
expect(r.status === 200 && Array.isArray(r.body) && r.body.length >= 4 && r.body.every((e: any) => e.kind.startsWith("token")), `and as JSON, by kind (${r.status} ${r.body?.length})`);
r = await call(olga, "GET", `${W}/security/export?format=xml`);
expect(r.status === 400, `in no other format (${r.status})`);
r = await call(olga, "GET", `${W}/security?kind=export`);
expect(r.body.events.some((e: any) => e.kind === "export.log"), "an export is itself written down");
r = await call(root, "GET", "/api/admin/security/export?format=json&from=2000-01-01&to=2999-12-31");
expect(r.status === 200 && Array.isArray(r.body) && r.body.length > 25, `the instance admin exports it all (${r.body?.length})`);
const everything = JSON.stringify(r.body);

// --- the rule: no secret, no message, no whole address -----------------------------
const table = JSON.stringify(await sql`select * from security_events`);
for (const [what, secret] of [
  ["a password", password],
  ["a wrong guess", guessed],
  ["a password typed as a name", typedAsName],
  ["a bot's token", token],
  ["its new token", rotated],
  ["a recovery code", step.codes[0]],
  ["the secret of an authenticator", step.secret],
  ["a message", said],
  ["a session's id", olga.cookies.get("borgo_session") ?? "no cookie at all"],
] as const) {
  expect(!table.includes(secret) && !everything.includes(secret), `no line holds ${what}`);
}
const rows = await sql`select network, agent, target, reason from security_events`;
expect(
  rows.every((row: any) => row.network === "" || /\/(24|48)$/.test(row.network)),
  `every network is cut to its /24 or /48 (${[...new Set(rows.map((row: any) => row.network))].join(" ")})`,
);
expect(!rows.some((row: any) => /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.(?!0\/24)\d{1,3}\b/.test(`${row.target} ${row.reason} ${row.network}`)), "and no whole address hides in a target or a reason");
expect(rows.every((row: any) => !row.agent.includes("cmd") && row.agent.length < 40), "and every browser is a family, never what it said");
done();
