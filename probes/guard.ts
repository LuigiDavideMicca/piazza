// the second step at sign-in and the browsers signed in, checked against a
// running piazza:  bun probes/guard.ts http://localhost:5100
import { createHmac } from "node:crypto";
import { call, done, expect, run, user, workspace, type Client } from "./kit";

// the six digits an authenticator would show: RFC 6238, as the server does
function totp(secret: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secret.replace(/=+$/, "")) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const mac = createHmac("sha1", key).update(counter).digest();
  const o = mac[mac.length - 1] & 0xf;
  return String((mac.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
const fresh = async (): Promise<Client> => {
  const c: Client = { cookies: new Map(), name: "", id: 0, username: "" };
  await call(c, "GET", "/login");
  return c;
};
const password = "correct horse battery staple";

// --- the browsers signed in ---------------------------------------------------------
const ada = await user("ada");
let r = await call(ada, "GET", "/api/profile/sessions");
expect(r.status === 200 && r.body.sessions.length === 1 && r.body.sessions[0].current === true, `the browser one signed up with is listed, and marked as this one (${r.body.sessions?.length})`);
const phone = await fresh();
r = await call(phone, "POST", "/api/login", { username: ada.username, password }, { "user-agent": "A Phone/1.0" });
expect(r.status === 200, `a second browser signs in (${r.status})`);
await call(phone, "GET", "/api/me");
r = await call(ada, "GET", "/api/profile/sessions");
const other = (r.body.sessions as any[]).find((s) => !s.current);
expect(r.body.sessions.length === 2 && other?.userAgent === "A Phone/1.0" && typeof other.ip === "string", `both are listed, each with what it says it is (${r.body.sessions.length})`);
const eve = await user("eve");
r = await call(eve, "DELETE", `/api/profile/sessions/${other.id}`);
expect(r.status === 404, `nobody closes another person's browser (${r.status})`);
r = await call(ada, "DELETE", `/api/profile/sessions/${(r = await call(ada, "GET", "/api/profile/sessions")).body.sessions.find((s: any) => s.current).id}`);
expect(r.status === 400, `this browser is not closed from the list (${r.status})`);
r = await call(ada, "DELETE", `/api/profile/sessions/${other.id}`);
expect(r.status === 200, `the other one is (${r.status})`);
r = await call(phone, "GET", "/api/me");
expect(r.status === 401, `and from its next request it is nobody (${r.status})`);
r = await call(ada, "GET", "/api/me");
expect(r.status === 200, `this one stays (${r.status})`);
r = await call(ada, "GET", "/api/profile/sessions");
expect(r.body.sessions.length === 1, `the list says so (${r.body.sessions.length})`);
r = await call(ada, "DELETE", `/api/profile/sessions/${other.id}`);
expect(r.status === 404, `closed twice is closed once (${r.status})`);

// --- the second step ------------------------------------------------------------------
r = await call(ada, "POST", "/api/profile/two-step/confirm", { code: "123456" });
expect(r.status === 409, `nothing is confirmed that was not begun (${r.status})`);
r = await call(ada, "POST", "/api/profile/two-step/begin", { password: "not it" });
expect(r.status === 403 && r.body.field === "password", `a browser left open, without the password, sets no second step of its own (${r.status})`);
r = await call(ada, "POST", "/api/profile/two-step/begin", { password });
expect(r.status === 200 && /^[A-Z2-7]{32}$/.test(r.body.secret) && r.body.uri.startsWith("otpauth://totp/piazza:"), `a secret is given to put in the app (${r.status})`);
const secret = r.body.secret as string;
r = await call(await fresh(), "POST", "/api/login", { username: ada.username, password });
expect(r.status === 200, `until it is confirmed the password alone still opens (${r.status})`);
r = await call(ada, "POST", "/api/profile/two-step/confirm", { code: "000000" });
expect(r.status === 400 && r.body.field === "code", `a wrong code confirms nothing (${r.status})`);
const laptop = await fresh();
await call(laptop, "POST", "/api/login", { username: ada.username, password });
// a browser is signed in for longer than a second before its person turns
// the second step on: the list of browsers once forgot it when it was
await Bun.sleep(1200);
r = await call(ada, "POST", "/api/profile/two-step/confirm", { code: totp(secret) });
expect(r.status === 200 && r.body.codes.length === 10 && /^[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/.test(r.body.codes[0]), `the right one turns it on and gives ten codes for a lost phone (${r.status})`);
const recovery = r.body.codes as string[];
r = await call(laptop, "GET", "/api/me");
expect(r.status === 401, `browsers signed in with the password alone are signed out (${r.status})`);
r = await call(ada, "GET", "/api/profile");
expect(r.status === 200 && r.body.twoStep === true, `this one stays, and the profile says a second step is on (${r.status})`);
r = await call(ada, "GET", "/api/profile/sessions");
expect(r.body.sessions.length === 1 && r.body.sessions[0].current === true, `and it is on its own list of browsers, alone: the ones signed out are not (${r.body.sessions?.length})`);
const turnedOn = r.body.sessions[0]?.id as string;
r = await call(ada, "POST", "/api/profile/two-step/begin", { password });
expect(r.status === 409, `a second secret is not written over one in use (${r.status})`);

// --- what is kept sealed is not handed back -------------------------------------------
// a secret is shown once, when it is made. After that the server keeps it
// sealed (sealed/) and reads it only to check a code or to sign a post:
// nothing it answers carries it, an export least of all. The sign-in further
// down is the other half - sealed, the secret still checks a code
const carries = (res: { body: unknown }, what: string) => (typeof res.body === "string" ? res.body : JSON.stringify(res.body)).includes(what);
for (const [path, must] of [
  ["/api/me", 200],
  ["/api/profile", 200],
  ["/api/profile/sessions", 200],
  ["/api/profile/export", 200],
  // an instance admin's list of everybody, when ada is one
  ["/api/admin/users", 0],
] as const) {
  r = await call(ada, "GET", path);
  expect((must === 0 || r.status === must) && !carries(r, secret), `${path} does not carry the authenticator's secret (${r.status})`);
}
r = await call(ada, "GET", "/api/profile/export");
expect(r.status === 200 && recovery.every((c) => !carries(r, c)), `nor does the export carry the codes kept for a lost phone (${r.status})`);
let sealedHook: Awaited<ReturnType<typeof workspace>> | null = null;
try {
  sealedHook = await workspace("sealed", "Sealed", ada);
} catch (err) {
  console.log(`(no workspace for ada here, so no outgoing webhook is made: ${err})`);
}
if (sealedHook && (await call(ada, "GET", `${sealedHook.W}/integrations`)).body.outgoingTo !== "off") {
  const { W, general } = sealedHook;
  // a word nobody says in this probe: the hook is made, and posts nowhere
  r = await call(ada, "POST", `${W}/outgoing`, { name: "Signed", channelId: general.id, url: "https://example.com/piazza-probe", trigger: "/never-said" });
  expect(r.status === 201 && r.body.secret.length === 48, `an outgoing webhook is made, and its secret shown once (${r.status})`);
  const signing = String(r.body.secret ?? "never made");
  for (const path of [`${W}/integrations`, `${W}/export`, W, `${W}/actions`, "/api/profile/export"]) {
    r = await call(ada, "GET", path);
    expect(r.status === 200 && !carries(r, signing) && !carries(r, secret), `${path} carries neither the hook's secret nor the authenticator's (${r.status})`);
  }
  r = await call(ada, "GET", `${W}/integrations`);
  expect((r.body.outgoing as any[]).some((o) => o.name === "Signed") && !("secret" in r.body.outgoing[0]), "the hook is listed, without a secret");
}

const door = await fresh();
r = await call(door, "POST", "/api/login", { username: ada.username, password });
expect(r.status === 401 && r.body.field === "code" && !door.cookies.has("borgo_session"), `the password alone is told a code is wanted, and is handed no session (${r.status})`);
r = await call(door, "GET", "/api/me");
expect(r.status === 401, `it is signed in to nothing (${r.status})`);
r = await call(door, "POST", "/api/login", { username: ada.username, password: "not the password", code: totp(secret) });
expect(r.status === 401 && r.body.field !== "code", `a right code with a wrong password is a wrong password (${r.status})`);
r = await call(door, "POST", "/api/login", { username: ada.username, password, code: "000000" });
expect(r.status === 401 && r.body.field === "code" && !door.cookies.has("borgo_session"), `a wrong code opens nothing (${r.status})`);
// wait for a thirty seconds the server has not seen a code of yet
let code = totp(secret);
r = await call(door, "POST", "/api/login", { username: ada.username, password, code });
if (r.status !== 200) {
  await Bun.sleep(31_000);
  code = totp(secret);
  r = await call(door, "POST", "/api/login", { username: ada.username, password, code });
}
expect(r.status === 200 && door.cookies.has("borgo_session"), `password and code sign in (${r.status})`);
r = await call(door, "GET", "/api/me");
expect(r.status === 200 && r.body.userId === ada.id, `as herself (${r.status})`);
r = await call(door, "GET", "/api/profile/sessions");
expect(r.body.sessions.length === 2 && (r.body.sessions as any[]).some((s) => s.id === turnedOn && !s.current) && (r.body.sessions as any[]).some((s) => s.current), `the browser that turned the second step on is listed to the one that signed in after it (${r.body.sessions?.length})`);
const replay = await fresh();
r = await call(replay, "POST", "/api/login", { username: ada.username, password, code });
expect(r.status === 401 && r.body.field === "code", `the same six digits are not taken twice (${r.status})`);
const lost = await fresh();
r = await call(lost, "POST", "/api/login", { username: ada.username, password, code: recovery[0].toLowerCase() });
expect(r.status === 200, `a code kept for a lost phone signs in, however it is typed (${r.status})`);
r = await call(await fresh(), "POST", "/api/login", { username: ada.username, password, code: recovery[0] });
expect(r.status === 401, `once (${r.status})`);

// six tries at the code, then a wait - whatever is typed
const guesser = await fresh();
let last = 0;
for (let i = 0; i < 8; i++) last = (await call(guesser, "POST", "/api/login", { username: ada.username, password, code: String(100000 + i) })).status;
expect(last === 429, `guessing at the six digits is stopped after a handful (${last})`);

// --- off again ---------------------------------------------------------------------------
r = await call(ada, "POST", "/api/profile/two-step/off", { password: "not it" });
expect(r.status === 403, `it is not turned off without the password (${r.status})`);
r = await call(ada, "POST", "/api/profile/two-step/off", { password });
expect(r.status === 200, `with it, it is (${r.status})`);
const eveDoor = await fresh();
r = await call(eveDoor, "POST", "/api/login", { username: eve.username, password });
expect(r.status === 200, `an account without a second step signs in as ever (${r.status})`);
r = await call(eve, "POST", `/api/admin/users/${ada.id}/two-step-off`);
expect(r.status === 403 || r.status === 404, `nobody but an instance admin takes another's second step off (${r.status})`);
console.log(`(run ${run})`);
done();
