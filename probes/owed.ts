// an instance that asks for a second step at sign-in, checked against a
// running piazza started with:
//   REQUIRE_TWO_STEP=everyone RATE_LIMITS=0 INSTANCE_ADMINS=owedadmin BORGO_WS_ALLOW_NO_ORIGIN=1
//   bun probes/owed.ts http://localhost:5100
// and a second time with REQUIRE_TWO_STEP=admins: the probe reads from
// /api/instance which of the two it is facing, and checks that one.
//
// Where the app also signs people in through a provider - started with
//   OIDC_ISSUER=http://127.0.0.1:5190 OIDC_CLIENT_ID=piazza OIDC_CLIENT_SECRET=s3cret
//   PUBLIC_URL=<the address the probe is given>
// and SIGNUP_DOMAINS unset or example.test - the last part checks what the
// rule asks of somebody who came through it, under SSO_SECOND_STEP=provider
// (the default) and, on another boot, SSO_SECOND_STEP=piazza. The provider
// is probes/provider.ts, on 127.0.0.1:5190 for as long as the probe runs.
//
// owedadmin is left as it was found, without a second step. If a run is cut
// short while it has one, take it off before the next (or use an empty
// database): the probe does not know the secret of an earlier run.
import { base, browser, call, done, enrol, expect, run, socket, totp, user, type Client } from "./kit";
import { startProvider } from "./provider";

const password = "correct horse battery staple";
const info = (await call(await browser(), "GET", "/api/instance")).body;
const policy = info?.requireTwoStep as string;
expect(policy === "everyone" || policy === "admins", `the server says who must have a second step (${policy})`);
if (policy !== "everyone" && policy !== "admins") {
  console.log("this probe is for REQUIRE_TWO_STEP=everyone or admins: nothing else was checked");
  done();
}

const closedWith = (c: Client, topic: string) => {
  const s = socket(c, topic);
  const code = new Promise<number>((resolve) => s.ws.addEventListener("close", (e) => resolve((e as CloseEvent).code)));
  return Promise.race([code, Bun.sleep(5_000).then(() => 0)]).finally(() => s.ws.close());
};

// what is closed to an account that owes a second step: each answers 403, in words that say why
const closed: [string, string, string, unknown?][] = [
  ["the list of workspaces", "GET", "/api/workspaces"],
  ["a new workspace", "POST", "/api/workspaces", { slug: `owed-${run}`, name: "Owed" }],
  ["a change to the profile", "PATCH", "/api/profile", { displayName: "Somebody else" }],
  ["a change of password", "POST", "/api/profile/password", { current: password, next: "another horse battery staple" }],
  ["a change of language", "PUT", "/api/profile/language", { language: "it" }],
  ["the browsers signed in", "GET", "/api/profile/sessions"],
  ["a copy of the account's data", "GET", "/api/profile/export"],
  ["turning a second step off", "POST", "/api/profile/two-step/off", { password }],
  ["the admin api", "GET", "/api/admin/overview"],
  ["taking up an invite", "POST", "/api/invites/nosuchtoken/accept"],
  ["a workspace by name", "GET", "/api/w/nosuchplace"],
  ["an open route with dots after it", "GET", "/api/profile/../workspaces"],
];

async function held(c: Client, who: string) {
  let r = await call(c, "GET", "/api/profile");
  expect(r.status === 200 && r.body.mustTwoStep === true && r.body.twoStep === false, `${who} reads their own profile, and it says a second step is owed (${r.status} ${r.body?.mustTwoStep})`);
  r = await call(c, "GET", "/api/me");
  expect(r.status === 200 && r.body.userId === c.id, `${who} is signed in (${r.status})`);
  r = await call(c, "GET", "/api/instance");
  expect(r.status === 200 && r.body.requireTwoStep === policy, `and may read why from the instance (${r.status})`);
  const wrong: string[] = [];
  for (const [what, method, path, body] of closed) {
    r = await call(c, method, path, body);
    // a dotted path may be redirected to its clean form before anything answers: followed, it is refused there
    if (r.status >= 300 && r.status < 400 && r.location) r = await call(c, method, r.location, body);
    if (r.status !== 403 || !/second step/.test(r.body?.error ?? "")) wrong.push(`${what}: ${r.status}`);
  }
  expect(wrong.length === 0, `everything else is closed to ${who} with a 403 that says a second step is asked (${wrong.join(", ") || closed.length + " routes"})`);
  const code = await closedWith(c, `user:${c.id}`);
  expect(code === 4403, `and no socket is opened, not even on their own topic (${code})`);
  for (const page of ["/app", "/settings", "/admin", "/w/nosuchplace"]) {
    r = await call(c, "GET", page);
    expect(r.status >= 300 && r.status < 400 && r.location === `/two-step?next=${encodeURIComponent(page)}`, `${page} leads ${who} to the page that sets it up (${r.status} ${r.location})`);
  }
  r = await call(c, "GET", "/two-step?next=%2Fsettings");
  expect(r.status === 200 && typeof r.body === "string" && r.body.includes("two-step"), `which is served (${r.status})`);
  for (const page of ["/about", "/privacy", "/login"]) {
    r = await call(c, "GET", page);
    expect(r.status < 400, `${page} still answers ${who} (${r.status})`);
  }
}

async function free(c: Client, who: string) {
  let r = await call(c, "GET", "/api/profile");
  expect(r.status === 200 && r.body.mustTwoStep === false, `${who} is not told a second step is owed (${r.status} ${r.body?.mustTwoStep})`);
  r = await call(c, "GET", "/api/workspaces");
  expect(r.status === 200, `the api answers ${who} (${r.status})`);
  r = await call(c, "GET", "/app");
  expect(r.status === 200, `and so do the pages (${r.status})`);
  r = await call(c, "GET", "/two-step");
  expect(r.status >= 300 && r.status < 400 && !(r.location ?? "").startsWith("/two-step"), `the page that sets a second step up sends ${who} on (${r.status} ${r.location})`);
  const s = socket(c, `user:${c.id}`);
  expect(await s.opened, `and a socket opens for ${who}`);
  s.ws.close();
}

// an instance admin by INSTANCE_ADMINS, the same account on every run
async function namedAdmin(): Promise<Client> {
  const c: Client = { cookies: new Map(), name: "admin", id: 0, username: "owedadmin" };
  await call(c, "GET", "/login");
  let r = await call(c, "POST", "/api/signup", { email: "owedadmin@example.test", username: c.username, displayName: "Admin", password });
  if (r.status === 409) r = await call(c, "POST", "/api/login", { username: c.username, password });
  if (r.status >= 300) throw new Error(`owedadmin: ${r.status} ${JSON.stringify(r.body)} - if it says a code is wanted, an earlier run left it with a second step: take it off first`);
  c.id = r.body.userId;
  return c;
}

// --- who is held -------------------------------------------------------------------
const ada = await user("ada"); // signs up, and so signs in, with a password alone
const admin = await namedAdmin();
let r = await call(admin, "GET", "/api/profile");
expect(r.body.instanceAdmin === true, "INSTANCE_ADMINS names an admin");
if (policy === "everyone") {
  await held(ada, "a new account");
  await held(admin, "an admin");
} else {
  await free(ada, "an account that is no admin");
  await held(admin, "an admin");
}

// --- setting it up is what opens the door ---------------------------------------------
const owing = policy === "everyone" ? ada : admin;
r = await call(owing, "POST", "/api/profile/two-step/confirm", { code: "123456" });
expect(r.status === 409, `the two routes that set it up answer: nothing is confirmed that was not begun (${r.status})`);
const step = await enrol(owing);
expect(step.codes.length === 10 && step.uri.startsWith("otpauth://totp/piazza:") && step.uri.includes(`secret=${step.secret}`), "it is begun and confirmed like any second step, and gives its ten codes");
await free(owing, "the same account with its second step on");
r = await call(owing, "GET", "/two-step?next=%2Fsettings");
expect(r.status >= 300 && r.status < 400 && r.location === "/settings", `the page that held them now leads where they were going (${r.location})`);

// signing in again: the code is asked at the door, and nothing is owed behind it
const door = await browser();
r = await call(door, "POST", "/api/login", { username: owing.username, password });
expect(r.status === 401 && r.body.field === "code", `the password alone no longer signs them in (${r.status})`);
r = await call(door, "POST", "/api/login", { username: owing.username, password, code: totp(step.secret) });
expect(r.status === 200, `password and code do (${r.status})`);
door.id = owing.id;
await free(door, "a browser signed in with both");
const lost = await browser();
r = await call(lost, "POST", "/api/login", { username: owing.username, password, code: step.codes[0] });
expect(r.status === 200, `and so does a code kept for a lost phone (${r.status})`);
r = await call(lost, "GET", "/api/workspaces");
expect(r.status === 200, `which is held nowhere either (${r.status})`);

// leaving is always open
const leaving = await user("leaver");
if (policy === "everyone") {
  r = await call(leaving, "POST", "/api/logout");
  expect(r.status < 300, `an account that owes a second step can still sign out (${r.status})`);
  r = await call(leaving, "GET", "/api/me");
  expect(r.status === 401, `and is then nobody (${r.status})`);
}

// --- off again is owed again -----------------------------------------------------------
const hearing = socket(owing, `user:${owing.id}`);
expect(await hearing.opened, "a socket is open while the second step is on");
const dropped = new Promise<number>((resolve) => hearing.ws.addEventListener("close", (e) => resolve((e as CloseEvent).code)));
r = await call(owing, "POST", "/api/profile/two-step/off", { password });
expect(r.status === 200, `the second step is turned off with the password (${r.status})`);
const droppedCode = await Promise.race([dropped, Bun.sleep(5_000).then(() => 0)]);
expect(droppedCode !== 0, `the socket that was open is sent back to ask again (code ${droppedCode})`);
await held(owing, "the same account with its second step off again");
r = await call(door, "GET", "/api/workspaces");
expect(r.status === 403, `in every browser it is signed in with (${r.status})`);

// --- the admin page says what is in force ------------------------------------------------
if (policy === "admins") {
  // an admin sees the admin api only from behind their own second step
  const again = await enrol(admin);
  r = await call(admin, "GET", "/api/admin/overview");
  expect(r.status === 200 && r.body.requireTwoStep === "admins" && typeof r.body.withoutTwoStep === "number" && r.body.withoutTwoStep >= 1, `the admin api says who is asked, and how many accounts have no second step (${r.status} ${r.body?.withoutTwoStep})`);
  expect(r.body.ssoSecondStep === info.ssoSecondStep && r.body.sso === info.sso, "and whose the second step is after the provider, if there is one");
  // made an admin today, asked today
  r = await call(admin, "POST", `/api/admin/users/${ada.id}/admin`, { admin: true });
  expect(r.status === 200, `an account is made an instance admin (${r.status})`);
  await held(ada, "an account made admin a moment ago");
  r = await call(admin, "POST", `/api/admin/users/${ada.id}/admin`, { admin: false });
  await free(ada, "and no longer an admin");
  // owedadmin is left as it was found
  r = await call(admin, "POST", "/api/profile/two-step/off", { password });
  expect(r.status === 200 && again.codes.length === 10, `the named admin is left without a second step, for the next run (${r.status})`);
}

// --- through the identity provider ---------------------------------------------------------
if (info.sso) {
  const provider = await startProvider();
  const after = info.ssoSecondStep as string;
  expect(after === "provider" || after === "piazza", `the server says whose the second step is after the provider (${after})`);
  // an instance admin in "admins" needs a name in INSTANCE_ADMINS: the provider's people are checked under "everyone"
  if (policy === "everyone") {
    const nora = await browser();
    const claims = { sub: `owed-${run}-nora`, email: `nora.owed.${run}@example.test`, email_verified: true, name: "Nora" };
    let w = await provider.walk(nora, claims);
    r = await call(nora, "GET", "/api/me");
    expect(w.end.location === "/app" && r.status === 200, `somebody new comes back from the provider signed in (${w.end.location} ${r.status})`);
    nora.id = r.body.userId;
    nora.username = r.body.username;
    if (after === "provider") {
      await free(nora, "somebody the provider signed in, where the second step is the provider's");
      // the same person by a password is asked what a password sign-in is asked
      const leo = await user("leo");
      const through = await browser();
      w = await provider.walk(through, { sub: `owed-${run}-leo`, email: `${leo.username}@example.test`, email_verified: true });
      r = await call(through, "GET", "/api/me");
      through.id = leo.id;
      expect(r.body.userId === leo.id, "an account with a password, signed in through the provider");
      await free(through, "that browser");
      await held(leo, "the same account in the browser that used its password");
    } else {
      await held(nora, "somebody the provider signed in, where the second step is piazza's");
      const mine = await enrol(nora);
      await free(nora, "the same person with a second step set up");
      const back = await browser();
      w = await provider.walk(back, claims);
      expect(w.end.location === "/login/code" && !back.cookies.has("borgo_session"), `and the next time the provider sends them back, piazza asks for its code (${w.end.location})`);
      r = await call(back, "POST", "/api/sso/second-step", { code: totp(mine.secret) });
      expect(r.status === 200 && back.cookies.has("borgo_session"), `which signs them in (${r.status})`);
      back.id = nora.id;
      await free(back, "that browser");
    }
  } else {
    console.log(`skip the provider's people under REQUIRE_TWO_STEP=admins: run with everyone to check SSO_SECOND_STEP=${after}`);
  }
  provider.stop();
} else {
  console.log("skip the provider: this server signs nobody in through one");
}

console.log(`checked against ${base} with REQUIRE_TWO_STEP=${policy}`);
done();
