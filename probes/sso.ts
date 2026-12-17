// signing in through an identity provider, checked against a running piazza
// started with:
//   OIDC_ISSUER=http://127.0.0.1:5190 OIDC_CLIENT_ID=piazza OIDC_CLIENT_SECRET=s3cret
//   PUBLIC_URL=http://localhost:5100 SIGNUP_DOMAINS=example.test RATE_LIMITS=0
//   bun probes/sso.ts http://localhost:5100
// The provider is probes/provider.ts: it answers on 127.0.0.1:5190 for as long as the probe runs.
//
// Run it a second time against the same app started with SSO_SECOND_STEP=piazza
// as well: the last part then checks that piazza's own code is asked after the
// provider. As shipped (SSO_SECOND_STEP unset, or "provider") it checks that
// none is. REQUIRE_TWO_STEP stays off for this probe: probes/owed.ts is the one
// for an instance that asks for a second step.
import { base, browser, call, done, enrol, expect, run, totp, user, type Client } from "./kit";
import { issuer, startProvider } from "./provider";

const provider = await startProvider();
const { codes, walk } = provider;

let r = await call(await browser(), "GET", "/api/instance");
expect(r.body.sso === "single sign-on" && JSON.stringify(r.body.signupDomains) === '["example.test"]', `the server says it signs people in that way, and for which addresses (${r.body.sso})`);

// --- somebody new ----------------------------------------------------------------
const first = await browser();
let w = await walk(first, { sub: `s-${run}-1`, email: `Nora.${run}@Example.Test`, email_verified: true, name: "Nora B." });
expect(w.start.status === 303 && w.to.origin === issuer && w.to.searchParams.get("code_challenge_method") === "S256" && w.to.searchParams.get("redirect_uri") === `${base}/api/sso/callback`, `the browser is sent to the provider, with what it needs to send it back (${w.start.status})`);
expect(w.end.status === 303 && w.end.location === "/app" && first.cookies.has("borgo_session"), `and comes back signed in (${w.end.status} ${w.end.location})`);
r = await call(first, "GET", "/api/profile");
expect(r.status === 200 && r.body.email === `nora.${run}@example.test` && r.body.displayName === "Nora B." && r.body.emailVerified === true, `as a new account with the name and the address the provider vouched for (${r.body.username})`);
const nora = r.body.userId;
r = await call(first, "GET", "/api/profile/sessions");
expect(r.body.sessions.length === 1 && r.body.sessions[0].current, "its browser is listed like any other");

// --- the same person again, and with another address ---
const second = await browser();
w = await walk(second, { sub: `s-${run}-1`, email: `nora.renamed.${run}@example.test`, email_verified: true });
r = await call(second, "GET", "/api/me");
expect(w.end.location === "/app" && r.body.userId === nora, "the same person at the provider is the same account, whatever address they carry now");

// --- an account that already exists is found by its address only once it is confirmed ---
// ada signed up with a password and never opened the letter that confirms
// her address: whoever typed it into the form is not handed the sign-ins of
// the provider's person who has it (attack round A1). The Go tests
// (api/whomay_test.go) link one whose address was confirmed, and sign its
// other browsers out
const ada = await user("ada"); // signed up with a password: ada<run>@example.test
const third = await browser();
w = await walk(third, { sub: `s-${run}-ada`, email: `${ada.username}@example.test`, email_verified: true });
expect(w.end.status === 303 && w.end.location === "/login?note=sso-unconfirmed" && !third.cookies.has("borgo_session"), `an account whose address was never confirmed is not linked to the provider's person (${w.end.location})`);
r = await call(ada, "GET", "/api/me");
expect(r.status === 200 && r.body.userId === ada.id, `and whoever holds it is still signed in to it, and to nothing else (${r.status})`);

// --- what does not sign anybody in ---
for (const [what, who, note, tamper] of [
  ["an address the provider did not verify", { sub: "x1", email: `${ada.username}@example.test`, email_verified: false }, "sso-unverified", undefined],
  ["no address", { sub: "x2" }, "sso-unverified", undefined],
  ["an address at another domain", { sub: "x3", email: "eve@evil.test", email_verified: true }, "sso-domain", undefined],
  ["a token for another application", { sub: "x4", email: "a@example.test", email_verified: true, aud: "another" }, "sso-failed", undefined],
  ["a token from another issuer", { sub: "x5", email: "a@example.test", email_verified: true, iss: "http://127.0.0.1:5191" }, "sso-failed", undefined],
  ["a token for another sign-in", { sub: "x6", email: "a@example.test", email_verified: true, nonce: "not-this-one" }, "sso-failed", undefined],
  ["a token past its time", { sub: "x7", email: "a@example.test", email_verified: true, exp: 1000 }, "sso-failed", undefined],
  ["a state that is not the browser's", { sub: "x8", email: "a@example.test", email_verified: true }, "sso-failed", (q: URLSearchParams) => q.set("state", "f".repeat(32))],
  ["a code the provider never gave", { sub: "x9", email: "a@example.test", email_verified: true }, "sso-failed", (q: URLSearchParams) => q.set("code", "made-up")],
] as const) {
  const c = await browser();
  const out = await walk(c, who, tamper as never);
  expect(out.end.status === 303 && out.end.location === `/login?note=${note}` && !c.cookies.has("borgo_session"), `${what} signs nobody in (${out.end.location})`);
}
// somebody else's finished sign-in, replayed in a browser that did not begin it
const victim = await browser();
const begun = await call(victim, "GET", "/api/sso/start");
const stolenState = new URL(begun.location!).searchParams.get("state")!;
const thief = await browser();
codes.set("stolen", { iss: issuer, aud: "piazza", sub: `s-${run}-1`, email: `nora.${run}@example.test`, email_verified: true, exp: Math.floor(Date.now() / 1000) + 300, nonce: new URL(begun.location!).searchParams.get("nonce") });
r = await call(thief, "GET", `/api/sso/callback?code=stolen&state=${stolenState}`);
expect(r.location === "/login?note=sso-failed" && !thief.cookies.has("borgo_session"), `a callback in a browser that did not begin the sign-in is nobody's (${r.location})`);
r = await call(await browser(), "GET", "/api/sso/start?next=//evil.test/x");
// the half of the sign-in the browser keeps is borgo's oidc.Flow's: JSON, in base64url
const kept = Buffer.from((r.headers.getSetCookie().find((c) => c.startsWith("piazza_sso=")) ?? "").split(";")[0].slice(11), "base64url").toString();
expect(JSON.parse(kept).x === "/app", "where to go afterwards is a path of this server, or the front page");

// --- the domain rule holds for passwords too ---
const outsider: Client = { cookies: new Map(), name: "", id: 0, username: "" };
await call(outsider, "GET", "/login");
r = await call(outsider, "POST", "/api/signup", { email: `out${run}@elsewhere.test`, username: `out${run}`, displayName: "Out", password: "correct horse battery staple" });
expect(r.status === 403 && r.body.field === "email", `an address at another domain makes no account by password either (${r.status})`);

// --- after the provider, whose second step ------------------------------------------
const instance = (await call(await browser(), "GET", "/api/instance")).body;
expect(instance.ssoSecondStep === "provider" || instance.ssoSecondStep === "piazza", `the server says whose the second step is after the provider (${instance.ssoSecondStep})`);
expect(instance.requireTwoStep === "off", `this probe is for a server that asks nobody for a second step: probes/owed.ts is for one that does (${instance.requireTwoStep})`);
// nora, whom the provider made, has a second step now: she has no password,
// and her sign-in of a minute ago is what setting it up asks of her
const { secret, codes: recovery } = await enrol(first);
const adaClaims = { sub: `s-${run}-1`, email: `nora.${run}@example.test`, email_verified: true };
if (instance.ssoSecondStep === "provider") {
  const through = await browser();
  w = await walk(through, adaClaims);
  r = await call(through, "GET", "/api/me");
  expect(w.end.location === "/app" && r.status === 200 && r.body.userId === nora, `the provider's word is the whole sign-in: an account with a second step here is asked no code after it (${w.end.location})`);
  r = await call(through, "GET", "/api/workspaces");
  expect(r.status === 200, `and is held nowhere (${r.status})`);
  r = await call(await browser(), "POST", "/api/sso/second-step", { code: totp(secret) });
  expect(r.status === 401 && r.body.field !== "code", `a code offered with no sign-in waiting signs nobody in (${r.status})`);
} else {
  const held = await browser();
  w = await walk(held, adaClaims);
  expect(w.end.status === 303 && w.end.location === "/login/code" && !held.cookies.has("borgo_session") && !!held.cookies.get("piazza_sso_step"), `after the provider, an account with a second step is sent to be asked for its code, and is not signed in (${w.end.location})`);
  const step = w.end.headers.getSetCookie().find((c) => c.startsWith("piazza_sso_step=")) ?? "";
  expect(/HttpOnly/i.test(step) && /SameSite=Lax/i.test(step) && /Max-Age=300/i.test(step), "its place in the queue is a cookie scripts cannot read, good for five minutes");
  r = await call(held, "GET", "/api/me");
  expect(r.status === 401, `it is nobody yet (${r.status})`);
  r = await call(held, "GET", "/login/code");
  expect(r.status === 200, `the page that asks for the code is there (${r.status})`);
  r = await call(held, "POST", "/api/sso/second-step", { code: "000000" });
  expect(r.status === 401 && r.body.field === "code" && !held.cookies.has("borgo_session"), `a wrong code signs nobody in (${r.status})`);
  r = await call(held, "POST", "/api/sso/second-step", { code: "" });
  expect(r.status === 401 && r.body.field === "code", `nor does none (${r.status})`);
  // somebody else's browser, with a right code and no place in the queue
  r = await call(await browser(), "POST", "/api/sso/second-step", { code: totp(secret) });
  expect(r.status === 401 && r.body.field !== "code", `a right code in a browser the provider did not send back signs nobody in (${r.status})`);
  const place = held.cookies.get("piazza_sso_step")!;
  const code = totp(secret);
  r = await call(held, "POST", "/api/sso/second-step", { code });
  expect(r.status === 200 && r.body.next === "/app" && held.cookies.has("borgo_session"), `the right one finishes the sign-in, and says where they were going (${r.status})`);
  r = await call(held, "GET", "/api/me");
  expect(r.status === 200 && r.body.userId === nora, `as herself (${r.status})`);
  // the place is taken once: the same cookie, with the digits of the next thirty seconds
  const again = await browser();
  again.cookies.set("piazza_sso_step", place);
  r = await call(again, "POST", "/api/sso/second-step", { code: totp(secret, Date.now() + 30_000) });
  expect(r.status === 401 && !again.cookies.has("borgo_session"), `a place in the queue is good for one sign-in (${r.status})`);
  // a code kept for a lost phone, after the provider as after a password
  const lost = await browser();
  w = await walk(lost, adaClaims);
  r = await call(lost, "POST", "/api/sso/second-step", { code: recovery[0].toLowerCase() });
  expect(r.status === 200 && lost.cookies.has("borgo_session"), `a code kept for a lost phone finishes it too (${r.status})`);
  const twice = await browser();
  await walk(twice, adaClaims);
  r = await call(twice, "POST", "/api/sso/second-step", { code: recovery[0] });
  expect(r.status === 401 && r.body.field === "code", `once (${r.status})`);
  // somebody with no second step: the provider's word is still enough
  const plain = await browser();
  w = await walk(plain, { sub: `s-${run}-plain`, email: `plain.${run}@example.test`, email_verified: true });
  expect(w.end.location === "/app" && plain.cookies.has("borgo_session"), `an account with no second step is signed in by the provider alone (${w.end.location})`);
  // the limit on guesses is the account's, shared with the password's door: nora has used five here
  const guesser = await browser();
  await walk(guesser, adaClaims);
  let last = 0;
  for (let i = 0; i < 4; i++) last = (await call(guesser, "POST", "/api/sso/second-step", { code: String(100000 + i) })).status;
  expect(last === 429, `guessing at the six digits after the provider is stopped after a handful (${last})`);
}

// --- signed out at the provider: back-channel logout (0.9) --------------------------------
// the provider's server posts a logout token, with no cookie and no browser
const backChannel = async (token: string) => {
  const res = await fetch(`${base}/api/sso/backchannel`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ logout_token: token }) });
  return { status: res.status, cache: res.headers.get("cache-control"), text: await res.text() };
};
const leaver = { sub: `s-${run}-leaver`, email: `leaver.${run}@example.test`, email_verified: true };
const laptop = await browser();
await walk(laptop, { ...leaver, sid: `sid-${run}-laptop` });
const phone = await browser();
await walk(phone, { ...leaver, sid: `sid-${run}-phone` });
expect(laptop.cookies.has("borgo_session") && phone.cookies.has("borgo_session"), "somebody signed in through the provider in two browsers");
const token = await provider.logoutToken({ sub: leaver.sub, sid: `sid-${run}-laptop` });
let b = await backChannel(token);
expect(b.status === 200 && b.cache === "no-store", `a logout token the provider signed is taken (${b.status} ${b.text})`);
r = await call(laptop, "GET", "/api/me");
const stays = await call(phone, "GET", "/api/me");
expect(r.status === 401 && stays.status === 200, `the browser of that session of the provider's is signed out, and the other is not (${r.status} ${stays.status})`);
b = await backChannel(token);
expect(b.status === 400 && b.text.includes("invalid_request"), `the same token again is refused (${b.status})`);
const [head, body] = (await provider.logoutToken({ sub: leaver.sub })).split(".");
b = await backChannel(`${head}.${body}.${Buffer.from("not the provider's signature").toString("base64url")}`);
expect(b.status === 400, `a token the provider did not sign is refused (${b.status})`);
b = await backChannel(await provider.logoutToken({ sub: leaver.sub }, { nonce: "an id token's" }));
expect(b.status === 400, `an id token is not a logout token (${b.status})`);
r = await call(phone, "GET", "/api/me");
expect(r.status === 200, `and none of them signed anybody out (${r.status})`);
b = await backChannel(await provider.logoutToken({ sub: leaver.sub }));
r = await call(phone, "GET", "/api/me");
expect(b.status === 200 && r.status === 401, `a token naming the person alone signs them out everywhere (${b.status} ${r.status})`);

provider.stop();
done();
