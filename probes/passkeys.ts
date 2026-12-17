// passkeys, from outside: what somebody who is not the account, a stolen
// session's other browser, a script with a token or a look-alike site can
// get out of them. Checked against a running piazza started with
//   PUBLIC_URL=<the address the probe is given> RATE_LIMITS=0 BORGO_WS_ALLOW_NO_ORIGIN=1
//   bun probes/passkeys.ts http://localhost:5100
// The passkeys are made here, by a device of the probe's own: a P-256 key,
// and the bytes a browser around it would send.
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";
import { base, browser, call, done, expect, origin, user, workspace, type Client } from "./kit";

const password = "correct horse battery staple";
const b64u = (b: Buffer | Uint8Array) => Buffer.from(b).toString("base64url");
const host = new URL(base).hostname;

const info = (await call(await browser(), "GET", "/api/instance")).body;
expect(info?.passkeys === true, `the server makes passkeys (PUBLIC_URL must name ${origin})`);
if (info?.passkeys !== true) done();

class Device {
  key: KeyObject;
  spki: Buffer;
  x: Buffer;
  y: Buffer;
  id = randomBytes(32);
  handle = Buffer.alloc(0);
  count = 0;
  flags = 0x01 | 0x04;
  site = origin;
  constructor() {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    this.key = privateKey;
    this.spki = publicKey.export({ type: "spki", format: "der" });
    const jwk = publicKey.export({ format: "jwk" });
    this.x = Buffer.from(jwk.x!, "base64url");
    this.y = Buffer.from(jwk.y!, "base64url");
  }
  data(attested: boolean, rpId = host) {
    const head = Buffer.concat([createHash("sha256").update(rpId).digest(), Buffer.from([this.flags | (attested ? 0x40 : 0)]), Buffer.alloc(4)]);
    head.writeUInt32BE(this.count, 33);
    if (!attested) return head;
    const len = Buffer.alloc(2);
    len.writeUInt16BE(this.id.length);
    const cose = Buffer.concat([Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]), this.x, Buffer.from([0x22, 0x58, 0x20]), this.y]);
    return Buffer.concat([head, Buffer.alloc(16), len, this.id, cose]);
  }
  client(type: string, challenge: string) {
    return Buffer.from(JSON.stringify({ type, challenge, origin: this.site, crossOrigin: false }));
  }
  make(options: any) {
    this.handle = Buffer.from(options.userId, "base64url");
    return { id: b64u(this.id), clientDataJSON: b64u(this.client("webauthn.create", options.challenge)), authenticatorData: b64u(this.data(true)), publicKey: b64u(this.spki), algorithm: -7, transports: ["internal"] };
  }
  sign(options: any, rpId = host) {
    this.count++;
    const data = this.data(false, rpId);
    const client = this.client("webauthn.get", options.challenge);
    const signature = sign("sha256", Buffer.concat([data, createHash("sha256").update(client).digest()]), { key: this.key, dsaEncoding: "der" });
    return { id: b64u(this.id), clientDataJSON: b64u(client), authenticatorData: b64u(data), signature: b64u(signature), userHandle: b64u(this.handle) };
  }
}

async function addPasskey(c: Client, d: Device) {
  const options = (await call(c, "POST", "/api/profile/passkeys/begin", { password })).body;
  return call(c, "POST", "/api/profile/passkeys", { name: "probe", credential: d.make(options) });
}
const begin = async (c: Client) => (await call(c, "POST", "/api/login/passkey/begin")).body;
const signedInAs = async (c: Client) => (await call(c, "GET", "/api/me")).body?.userId ?? 0;

const victim = await user("pkvictim");
const thief = await user("pkthief");
const victimPhone = new Device();
const thiefPhone = new Device();
let r = await addPasskey(victim, victimPhone);
expect(r.status === 201 && r.body.codes?.length === 10, `the victim makes a passkey, and is given the codes for a lost one (${r.status})`);
r = await addPasskey(thief, thiefPhone);
expect(r.status === 201, `the thief makes one of their own (${r.status})`);

// --- nobody signed in ---------------------------------------------------------
const nobody = await browser();
for (const [method, path, body] of [
  ["GET", "/api/profile/passkeys"],
  ["POST", "/api/profile/passkeys/begin", { password }],
  ["POST", "/api/profile/passkeys", { name: "x", credential: {} }],
  ["PATCH", "/api/profile/passkeys/1", { name: "x" }],
  ["POST", "/api/profile/passkeys/1/remove", { password }],
] as const) {
  r = await call(nobody, method, path, body);
  expect(r.status === 401, `nobody signed in: ${method} ${path} answers 401 (${r.status})`);
}

// the challenge at the door names nobody: no account, no passkey, a PIN asked
let options = await begin(nobody);
expect(options.credentials?.length === 0 && !options.userId && options.userVerification === "required" && options.rpId === host, `the door's challenge names nobody (${JSON.stringify(options).slice(0, 120)})`);
// and is not handed to another site's page
r = await call(nobody, "POST", "/api/login/passkey/begin", undefined, { origin: "https://evil.example" });
expect(r.status === 403, `a challenge asked from another site's page is refused (${r.status})`);

// --- the thief's own key, made to say it is the victim -------------------------
const forged = thiefPhone.sign(options);
forged.userHandle = b64u(victimPhone.handle);
const thiefBrowser = await browser();
r = await call(thiefBrowser, "POST", "/api/login/passkey", { credential: forged });
expect(r.status === 401 && !r.headers.getSetCookie().some((c) => c.startsWith("borgo_session")), `the thief's passkey naming the victim signs nobody in (${r.status})`);

// the victim's credential id, the thief's signature
options = await begin(nobody);
const stolenId = thiefPhone.sign(options);
stolenId.id = b64u(victimPhone.id);
stolenId.userHandle = b64u(victimPhone.handle);
r = await call(thiefBrowser, "POST", "/api/login/passkey", { credential: stolenId });
expect(r.status === 401, `the victim's passkey named, signed by another key, signs nobody in (${r.status})`);

// a look-alike site relays a real answer: the browser wrote where it was asked
options = await begin(nobody);
victimPhone.site = "https://piazza-login.example";
r = await call(thiefBrowser, "POST", "/api/login/passkey", { credential: victimPhone.sign(options) });
expect(r.status === 401, `an answer the victim's browser gave on another site signs nobody in (${r.status})`);
victimPhone.site = origin;
options = await begin(nobody);
r = await call(thiefBrowser, "POST", "/api/login/passkey", { credential: victimPhone.sign(options, "piazza-login.example") });
expect(r.status === 401, `an answer made for another site's name signs nobody in (${r.status})`);

// a real answer, caught and played again
options = await begin(nobody);
const real = victimPhone.sign(options);
const victimBrowser = await browser();
r = await call(victimBrowser, "POST", "/api/login/passkey", { credential: real });
expect(r.status === 200 && (await signedInAs(victimBrowser)) === victim.id, `the victim's own answer signs the victim in (${r.status})`);
r = await call(thiefBrowser, "POST", "/api/login/passkey", { credential: real });
expect(r.status === 401 && (await signedInAs(thiefBrowser)) === 0, `the same answer played again signs nobody in (${r.status})`);

// --- the thief, signed in, and the victim's passkeys -------------------------
const theirs = (await call(victim, "GET", "/api/profile/passkeys")).body.passkeys as Array<{ id: number }>;
r = await call(thief, "PATCH", `/api/profile/passkeys/${theirs[0].id}`, { name: "mine" });
expect(r.status === 404, `another account renames nothing of the victim's (${r.status})`);
r = await call(thief, "POST", `/api/profile/passkeys/${theirs[0].id}/remove`, { password });
expect(r.status === 404, `nor takes it away (${r.status})`);
r = await call(thief, "GET", "/api/profile/passkeys");
expect(r.body.passkeys.every((p: any) => p.id !== theirs[0].id), "the thief's list holds only the thief's");
// a browser left open: a new way in takes the password
r = await call(victim, "POST", "/api/profile/passkeys/begin", { password: "a guess" });
expect(r.status === 403, `a browser left open adds no passkey without the password (${r.status})`);
r = await call(victim, "POST", `/api/profile/passkeys/${theirs[0].id}/remove`, { password: "a guess" });
expect(r.status === 403, `and takes none away without it (${r.status})`);

// --- after the password -------------------------------------------------------
const door = await browser();
r = await call(door, "POST", "/api/login", { username: victim.username, password });
expect(r.status === 401 && r.body.field === "code" && r.body.passkey?.credentials?.length === 1, `the right password is asked for a second step, and handed the challenge for the victim's passkey (${r.status})`);
expect(!r.headers.getSetCookie().some((c) => c.startsWith("borgo_session")), "and no session yet");
r = await call(door, "POST", "/api/login", { username: victim.username, password: "a guess" });
expect(r.status === 401 && !r.body.passkey, `a wrong password is handed no challenge (${r.status})`);
r = await call(door, "POST", "/api/login", { username: victim.username, password });
thiefPhone.handle = Buffer.alloc(0);
r = await call(door, "POST", "/api/login/passkey", { credential: thiefPhone.sign(r.body.passkey) });
expect(r.status === 401 && (await signedInAs(door)) === 0, `another account's passkey does not answer for the victim's second step (${r.status})`);

// --- a script ---------------------------------------------------------------
const { W } = await workspace("pk", "Passkeys", victim);
const token = (await call(victim, "POST", `${W}/bots`, { name: "Robot" })).body.secret as string;
for (const [method, path] of [
  ["GET", "/api/profile/passkeys"],
  ["POST", "/api/profile/passkeys/begin"],
  ["POST", "/api/login/passkey/begin"],
] as const) {
  const res = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: method === "POST" ? "{}" : undefined });
  expect(res.status === 403, `a bot's token: ${method} ${path} answers 403 (${res.status})`);
}

// --- after the identity provider ------------------------------------------------
// where the app signs people in through one and asks piazza's own second step
// after it, started besides with
//   OIDC_ISSUER=http://127.0.0.1:5190 OIDC_CLIENT_ID=piazza OIDC_CLIENT_SECRET=s3cret
//   SIGNUP_DOMAINS=example.test SSO_SECOND_STEP=piazza
if (info.sso && info.ssoSecondStep === "piazza") {
  const { startProvider } = await import("./provider");
  const provider = await startProvider();
  // an account the provider made: its address is the provider's, so it is linked to it
  // (one made with a password here is linked only once its address is confirmed: A1)
  const pk = `pkp${Date.now().toString(36)}`;
  const claims = { sub: `pk-${pk}`, email: `${pk}@example.test`, email_verified: true, name: "Pia Kay" };
  const made = await browser();
  let w = await provider.walk(made, claims);
  expect(made.cookies.has("borgo_session"), `the provider makes the account, which has no second step yet (${w.end.location})`);
  const who = await signedInAs(made);
  // a sign-in through the provider a moment ago stands for a password it does not have (A3)
  const pkPhone = new Device();
  const opts = (await call(made, "POST", "/api/profile/passkeys/begin", {})).body;
  r = await call(made, "POST", "/api/profile/passkeys", { name: "probe", credential: pkPhone.make(opts) });
  expect(r.status === 201, `that account makes a passkey, its only second step (${r.status})`);
  const held = await browser();
  w = await provider.walk(held, claims);
  expect(w.end.location === "/login/code" && !held.cookies.has("borgo_session"), `after the provider, an account whose only second step is a passkey is held for it (${w.end.location})`);
  r = await call(await browser(), "GET", "/api/sso/second-step/passkey");
  expect(r.status === 401, `a browser the provider did not send back is handed no challenge (${r.status})`);
  r = await call(held, "GET", "/api/sso/second-step/passkey");
  expect(r.status === 200 && r.body.credentials?.length === 1, `the held browser is handed the challenge for its own passkey (${r.status})`);
  const challenge = r.body;
  r = await call(held, "POST", "/api/sso/second-step", { code: "", passkey: thiefPhone.sign(challenge) });
  expect(r.status === 401 && !held.cookies.has("borgo_session"), `another account's passkey does not finish it (${r.status})`);
  r = await call(held, "GET", "/api/sso/second-step/passkey");
  const answer = pkPhone.sign(r.body);
  r = await call(await browser(), "POST", "/api/sso/second-step", { code: "", passkey: answer });
  expect(r.status === 401, `its answer, in a browser with no place in the queue, signs nobody in (${r.status})`);
  r = await call(held, "GET", "/api/sso/second-step/passkey");
  r = await call(held, "POST", "/api/sso/second-step", { code: "", passkey: pkPhone.sign(r.body) });
  expect(r.status === 200 && (await signedInAs(held)) === who, `its own passkey finishes the sign-in after the provider (${r.status})`);
  provider.stop();
} else {
  console.log("skip the provider: this server does not ask piazza's second step after one");
}

// --- what the log keeps -------------------------------------------------------
const lines = (await call(victim, "GET", "/api/profile/activity")).body.events as Array<{ kind: string; outcome: string; target: string; reason: string }>;
expect(lines.some((l) => l.kind === "passkey.added" && l.target === "probe"), "the victim's log says a passkey was added, by its name");
expect(lines.some((l) => l.kind === "signin.passkey" && l.outcome === "ok"), "and the sign-in with it");
const kept = JSON.stringify(lines);
expect(![b64u(victimPhone.id), b64u(victimPhone.handle), real.signature].some((s) => kept.includes(s)), "and holds no credential, account handle or signature");

done();
