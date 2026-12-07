// What whoever runs the server decides about the door, checked from outside:
// which passwords are refused, how long a browser stays signed in, what a
// workspace's owner may ask for (less, never more), and a server that signs
// people in through its identity provider only. Two boots of the same app,
// on the same database, in this order:
//
//   INSTANCE_ADMINS=policyadmin RATE_LIMITS=0 BORGO_WS_ALLOW_NO_ORIGIN=1
//   PUBLIC_URL=<the address the probe is given>
//   OIDC_ISSUER=http://127.0.0.1:5190 OIDC_CLIENT_ID=piazza OIDC_CLIENT_SECRET=s3cret
//   bun probes/policy.ts http://localhost:5100
//
// and the same with SIGNIN=provider. The probe reads from /api/instance which
// of the two it is facing. The first leaves behind, in a file of the system's
// temporary folder, a browser signed in with a password and a reset link,
// both written before the door was changed: the second checks they open
// nothing. The provider is probes/provider.ts. The sessions are aged in the
// database (DATABASE_URL), as probes/record.ts ages messages: nobody waits
// fourteen days for a probe.
import { sql } from "bun";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { base, browser, call, done, expect, run, settle, socket, user, workspace, type Client } from "./kit";
import { startProvider } from "./provider";

const kept = join(tmpdir(), "piazza-policy-probe.json");
const password = "correct horse battery staple";
const info = (await call(await browser(), "GET", "/api/instance")).body;
const signin = info?.signin as string;
expect(signin === "password" || signin === "provider", `the server says what signs people in (${signin})`);
const provider = await startProvider();

// the instance admin INSTANCE_ADMINS names: made by the first boot, signed in by both
async function policyAdmin(): Promise<Client> {
  const c = await browser();
  c.username = "policyadmin";
  let r = await call(c, "POST", "/api/login", { username: "policyadmin", password });
  if (r.status !== 200 && signin === "password") {
    r = await call(c, "POST", "/api/signup", { email: "policyadmin@example.test", username: "policyadmin", displayName: "Policy admin", password });
  }
  if (r.status >= 300) throw new Error(`policyadmin: ${r.status} ${JSON.stringify(r.body)}: is INSTANCE_ADMINS=policyadmin set?`);
  c.id = r.body.userId;
  return c;
}

const sid = async (c: Client) => ((await call(c, "GET", "/api/profile/sessions")).body.sessions as any[]).find((s) => s.current)?.id as string;

// a socket that holds its topic, and what becomes of it
async function listening(c: Client) {
  const s = socket(c, `user:${c.id}`);
  const open = await Promise.race([s.opened, Bun.sleep(5_000).then(() => false)]);
  return { ...s, open };
}
const closedWithin = (s: { closed: Promise<number> }, ms: number) => Promise.race([s.closed.then(() => true), Bun.sleep(ms).then(() => false)]);
// a new socket for a browser that is nobody now: refused at its handshake
async function refusedSocket(c: Client) {
  const s = socket(c, `user:${c.id}`);
  const code = await Promise.race([s.closed, Bun.sleep(5_000).then(() => 0)]);
  s.ws.close();
  return code !== 0;
}

if (signin === "password") {
  const admin = await policyAdmin();
  const overview = (await call(admin, "GET", "/api/admin/overview")).body;
  expect(overview.signin === "password" && overview.passwordMin === info.passwordMin && overview.commonRefused >= 10000, `the admin page reads the policy in force (${overview.passwordMin} characters, ${overview.commonRefused} common passwords)`);
  const lifetime = overview.sessionLifetimeMinutes as number;
  const serverIdle = overview.sessionIdleMinutes as number;
  // the cookie lives as long as the server says, and no longer
  const fresh = await browser();
  const signed = await fetch(`${base}/api/login`, {
    method: "POST",
    headers: { origin: new URL(base).origin, "content-type": "application/json", cookie: `borgo_csrf=${fresh.cookies.get("borgo_csrf")}`, "x-csrf-token": fresh.cookies.get("borgo_csrf") ?? "" },
    body: JSON.stringify({ username: "policyadmin", password }),
  });
  const age = /borgo_session=[^;]*;[^,]*Max-Age=(\d+)/i.exec(signed.headers.getSetCookie().join(","))?.[1];
  expect(signed.status === 200 && Number(age) === lifetime * 60, `a session cookie lives SESSION_LIFETIME (${age}s, ${lifetime} minutes)`);

  // --- passwords --------------------------------------------------------------------
  const min = info.passwordMin as number;
  const name = `pw${run}`;
  const form = (pw: string) => ({ email: `lucia.rossi.${run}@example.test`, username: name, displayName: "Lucia", password: pw });
  for (const [what, pw] of [
    ["one character short", "x".repeat(min - 1)],
    ["one of the most common", "password1234"],
    ["the most common, in capitals", "QWERTYUIOP"],
    ["with the username in it", `my-${name}-is-long`],
    ["with the name of the address in it", `x-lucia.rossi.${run}-y`],
  ] as const) {
    const r = await call(await browser(), "POST", "/api/signup", form(pw));
    expect(r.status === 400 && r.body.field === "password", `a new account with a password ${what} is refused (${r.status} ${r.body.error})`);
  }
  const r0 = await call(await browser(), "POST", "/api/login", { username: name, password: "password1234" });
  expect(r0.status === 401, "and none of them made the account");
  const ada = await user("ada");
  let r = await call(ada, "POST", "/api/profile/password", { current: password, next: "1234567890" });
  expect(r.status === 400 && r.body.field === "next", `changing to a common password is refused (${r.body.error})`);
  r = await call(ada, "POST", "/api/profile/password", { current: password, next: `${ada.username}-again` });
  expect(r.status === 400 && r.body.field === "next", `and to one with the username in it (${r.body.error})`);
  r = await call(ada, "POST", "/api/profile/password", { current: "not it at all", next: "qwertyuiop" });
  expect(r.status === 400, "the rules are asked before the current password is: a refused one costs no guess");
  // a reset link, as an admin hands it over on a server without mail
  r = await call(admin, "POST", `/api/admin/users/${ada.id}/reset-link`);
  const token = String(r.body.path ?? "").split("/").pop();
  expect(r.status === 201 && !!token, "an admin writes a reset link");
  for (const pw of ["password123", `${ada.username}!!`, "short"]) {
    r = await call(await browser(), "POST", `/api/password/reset/${token}`, { password: pw });
    expect(r.status === 400 && r.body.field === "password", `a reset to "${pw}" is refused (${r.body.error})`);
  }
  r = await call(await browser(), "POST", `/api/password/reset/${token}`, { password: "a pale lantern by the river" });
  expect(r.status === 200, `and to a good one is taken (${r.status})`);
  r = await call(await browser(), "POST", "/api/login", { username: ada.username, password: "a pale lantern by the river" });
  expect(r.status === 200, "the new password signs in");

  // --- what a workspace's owner may ask of its sessions ------------------------------
  const owner = await user("owner");
  const keeper = await user("keeper");
  const member = await user("member");
  const other = await user("other");
  const reader = await user("reader");
  const outsider = await user("outsider");
  const { W } = await workspace("pol", "Policy", owner, [
    [keeper, "admin"],
    [member, "member"],
    [other, "member"],
    [reader, "member"],
  ]);
  r = await call(member, "GET", `${W}/sessions`);
  expect(r.status === 403, `a member does not read it (${r.status})`);
  r = await call(outsider, "GET", `${W}/sessions`);
  expect(r.status === 404, `nor does somebody outside the workspace learn it is there (${r.status})`);
  r = await call(keeper, "GET", `${W}/sessions`);
  expect(r.status === 200 && r.body.serverLifetimeMinutes === lifetime && r.body.lifetimeMinutes === 0, "an admin reads it: the server's own, nothing asked");
  r = await call(keeper, "PUT", `${W}/sessions`, { lifetimeMinutes: 120, idleMinutes: 0 });
  expect(r.status === 403, `an admin does not set it: the owner does (${r.status})`);
  for (const [what, body, field] of [
    ["longer than the server gives", { lifetimeMinutes: lifetime + 60, idleMinutes: 0 }, "lifetimeMinutes"],
    ["shorter than an hour", { lifetimeMinutes: 30, idleMinutes: 0 }, "lifetimeMinutes"],
    ["below zero", { lifetimeMinutes: -1, idleMinutes: 0 }, "lifetimeMinutes"],
    ["an idle limit under five minutes", { lifetimeMinutes: 0, idleMinutes: 2 }, "idleMinutes"],
    ["an idle limit past the lifetime", { lifetimeMinutes: 120, idleMinutes: 180 }, "idleMinutes"],
    ...(serverIdle > 0 ? ([["an idle limit longer than the server's", { lifetimeMinutes: 0, idleMinutes: serverIdle + 1 }, "idleMinutes"]] as const) : []),
  ] as const) {
    r = await call(owner, "PUT", `${W}/sessions`, body);
    expect(r.status === 400 && r.body.field === field, `the owner cannot ask for ${what} (${r.status} ${r.body.error})`);
  }

  // whoever is in the workspace, and nobody else, is held to it
  const memberSocket = await listening(member);
  const otherSocket = await listening(other);
  expect(memberSocket.open && otherSocket.open, "two members hold a socket");
  r = await call(owner, "PUT", `${W}/sessions`, { lifetimeMinutes: 120, idleMinutes: 5 });
  expect(r.status === 200, `the owner asks for two hours and five minutes unused (${r.status})`);
  r = await call(keeper, "GET", `${W}/sessions`);
  expect(r.body.lifetimeMinutes === 120 && r.body.idleMinutes === 5, "and it is read back");
  r = await call(owner, "GET", `${W}/actions`);
  expect((r.body.actions as any[]).some((a) => a.action === "sessions"), "the record says who asked it");
  const memberSid = await sid(member);
  const otherSid = await sid(other);
  const outsiderSid = await sid(outsider);
  // unused for six minutes: past five, and the note of a use that may be late
  await sql`update sessions set last_seen_at = now() - interval '6 minutes' where id in (${memberSid}, ${outsiderSid})`;
  r = await call(member, "GET", "/api/me");
  expect(r.status === 401, `a browser of the workspace left unused past its limit is signed out at its next request (${r.status})`);
  r = await call(member, "GET", "/app");
  expect(r.status >= 300 && r.status < 400 && String(r.location).startsWith("/login"), `and a page sends it to sign in (${r.status} ${r.location})`);
  r = await call(outsider, "GET", "/api/me");
  expect(serverIdle > 0 || r.status === 200, `somebody outside the workspace is not held to it (${r.status})`);
  // signed in two hours and a minute ago: past the workspace's lifetime, however used
  await sql`update sessions set created_at = now() - interval '121 minutes' where id = ${otherSid}`;
  r = await call(other, "GET", "/api/me");
  expect(r.status === 401, `a browser of the workspace signed in longer ago than it allows is signed out (${r.status})`);
  // the sockets go within a sweep, a quarter of a minute
  expect(await closedWithin(memberSocket, 20_000), "the socket of the browser left unused is closed");
  expect(await closedWithin(otherSocket, 20_000), "and so is the socket of the browser past its lifetime");
  expect(await refusedSocket(member), "and a new socket for either browser is refused at its handshake");
  expect(await refusedSocket(other), "the other one too");
  const rows = await sql`select id from sessions where id in (${memberSid}, ${otherSid}) and revoked_at is not null`;
  expect(rows.length === 2, "both are ended in the list of browsers");

  // the heartbeat that says a page is open is not somebody using it
  const readerSid = await sid(reader);
  await sql`update sessions set last_seen_at = now() - interval '3 minutes' where id = ${readerSid}`;
  r = await call(reader, "POST", `${W}/presence`);
  const [afterBeat] = await sql`select extract(epoch from now() - last_seen_at)::int as ago from sessions where id = ${readerSid}`;
  expect(r.status === 200 && afterBeat.ago >= 170, `a heartbeat does not count as a use (${afterBeat.ago}s ago)`);
  r = await call(reader, "GET", `${W}`);
  const [afterUse] = await sql`select extract(epoch from now() - last_seen_at)::int as ago from sessions where id = ${readerSid}`;
  expect(r.status === 200 && afterUse.ago < 10, `a page asked for does (${afterUse.ago}s ago)`);

  // the server's own lifetime, for somebody in no workspace at all
  const loner = await user("loner");
  const lonerSocket = await listening(loner);
  const lonerSid = await sid(loner);
  await sql`update sessions set created_at = now() - make_interval(mins => ${lifetime + 1}) where id = ${lonerSid}`;
  r = await call(loner, "GET", "/api/me");
  expect(r.status === 401, `a browser signed in longer ago than SESSION_LIFETIME is signed out (${r.status})`);
  expect(await closedWithin(lonerSocket, 20_000), "and its socket is closed");

  // the owner takes it back: nothing is asked
  r = await call(owner, "PUT", `${W}/sessions`, { lifetimeMinutes: 0, idleMinutes: 0 });
  expect(r.status === 200, "the owner can ask for nothing again");

  // --- for the boot with SIGNIN=provider -------------------------------------------
  const before = await user("before");
  r = await call(admin, "POST", `/api/admin/users/${before.id}/reset-link`);
  writeFileSync(kept, JSON.stringify({ cookies: [...before.cookies], id: before.id, username: before.username, link: String(r.body.path ?? "").split("/").pop() }));
  console.log(`kept for the next boot: ${kept}`);
} else if (signin === "provider") {
  expect(info.sso !== "", `the server names the provider it signs people in through (${info.sso})`);
  if (!existsSync(kept)) throw new Error(`${kept} is missing: run this probe against the same database with SIGNIN=password first`);
  const was = JSON.parse(readFileSync(kept, "utf8"));
  const before: Client = { cookies: new Map(was.cookies), name: "before", id: was.id, username: was.username };

  // a password, right or wrong, opens nothing, and says so in the same words
  const right = await call(await browser(), "POST", "/api/login", { username: before.username, password });
  const wrong = await call(await browser(), "POST", "/api/login", { username: before.username, password: "not the password at all" });
  const nobody = await call(await browser(), "POST", "/api/login", { username: `nobody${run}`, password });
  expect(right.status === 403 && !right.headers.getSetCookie().some((c) => c.startsWith("borgo_session=")), `the right password signs nobody in (${right.status} ${right.body.error})`);
  expect(JSON.stringify(right.body) === JSON.stringify(wrong.body) && JSON.stringify(wrong.body) === JSON.stringify(nobody.body) && wrong.status === 403 && nobody.status === 403, "and is answered as a wrong one is, and as one for nobody: no password is learned from it");
  let r = await call(await browser(), "POST", "/api/signup", { email: `new.${run}@example.test`, username: `new${run}`, displayName: "New", password });
  expect(r.status === 403, `a password makes no account (${r.status} ${r.body.error})`);
  // what was signed in with a password before the door changed is nobody's now
  r = await call(before, "GET", "/api/me");
  expect(r.status === 401, `a browser signed in with a password before is signed out (${r.status})`);
  expect(await refusedSocket(before), "and its socket is refused at the handshake");
  r = await call(await browser(), "GET", `/api/password/reset/${was.link}`);
  expect(r.status === 403, `a reset link written before opens nothing (${r.status})`);
  r = await call(await browser(), "POST", `/api/password/reset/${was.link}`, { password: "a pale lantern by the river" });
  expect(r.status === 403, `and sets no password (${r.status})`);

  // the way in for the day the provider is down: the admins .env names
  const admin = await policyAdmin();
  r = await call(admin, "GET", "/api/me");
  expect(r.status === 200, "an admin INSTANCE_ADMINS names still signs in with a password");
  const overview = (await call(admin, "GET", "/api/admin/overview")).body;
  expect(overview.signin === "provider" && overview.breakGlass >= 1, "the admin page says the provider alone signs people in, and how many accounts may still use a password");
  r = await call(admin, "GET", "/api/admin/actions");
  expect((r.body.actions as any[]).some((a) => a.action.includes("past SIGNIN=provider") && a.admin === "@policyadmin"), "and the admin log says that it did");
  const wrongAdmin = await call(await browser(), "POST", "/api/login", { username: "policyadmin", password: "not the password at all" });
  expect(wrongAdmin.status === 403 && JSON.stringify(wrongAdmin.body) === JSON.stringify(wrong.body), "a wrong password for that admin is answered like any other: whose name is kept for that day is not learned either");
  r = await call(admin, "POST", `/api/admin/users/${before.id}/reset-link`);
  expect(r.status === 409, `an admin writes no reset link for an account a password would not open (${r.status})`);

  // the provider signs people in as before, and their sockets open
  const walker = await browser();
  const w = await provider.walk(walker, { sub: `pol-${run}`, email: `walker.${run}@example.test`, email_verified: true, name: "Walker" });
  r = await call(walker, "GET", "/api/me");
  walker.id = r.body.userId;
  expect(w.end.status === 303 && r.status === 200, `the provider signs somebody in (${w.end.location})`);
  const s = await listening(walker);
  expect(s.open, "and their socket opens");
  s.ws.close();
} else {
  console.log("this probe is for SIGNIN=password, then SIGNIN=provider: nothing else was checked");
}

await settle();
provider.stop();
done();
