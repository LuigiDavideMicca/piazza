// signing in through a SAML 2.0 identity provider, checked against a running
// piazza. The provider is probes/samlidp (Go), started first; it writes its
// metadata to a file the app is started with:
//   go run ./probes/samlidp -sp http://localhost:3000 -metadata idp.xml &
//   SAML_IDP_METADATA_FILE=idp.xml SAML_SP_KEY_FILE=sp.key SAML_SP_CERT_FILE=sp.crt
//   SAML_GROUPS_ATTRIBUTE=groups PUBLIC_URL=http://localhost:3000 SIGNUP_DOMAINS=example.test RATE_LIMITS=0
//   bun probes/saml.ts http://localhost:3000
// The answers are posted to the app the way a browser posts them from the
// provider's page: a form, from another origin. PROBE_SAML_IDP moves the provider.
import { base, browser, call, done, expect, run, user, type Client } from "./kit";

const idp = process.env.PROBE_SAML_IDP ?? "http://127.0.0.1:5191";

let r = await call(await browser(), "GET", "/api/instance");
expect(typeof r.body.saml === "string" && r.body.saml.length > 0, `the server says it signs people in through a SAML provider (${r.body.saml})`);

r = await call(await browser(), "GET", "/api/saml/metadata");
const metadata = String(r.body);
expect(
  r.status === 200 && metadata.includes(`entityID="${base}/api/saml/metadata"`) && metadata.includes(`Location="${base}/api/saml/acs"`) && metadata.includes('WantAssertionsSigned="true"'),
  "its metadata names it, where answers go, and that it wants them signed",
);
expect(metadata.includes('use="encryption"'), "and the certificate a provider may encrypt to");

// a sign-in begun in browser c, as far as the provider: the ID of its request
async function begin(c: Client, next = "/app") {
  const start = await call(c, "GET", `/api/saml/start?next=${encodeURIComponent(next)}`);
  const to = new URL(start.location ?? "http://nowhere.invalid");
  const asked = await (await fetch(to)).json().catch(() => ({}));
  return { start, to, request: asked.request as string, signed: asked.signed as boolean };
}

// the provider's answer, posted as its page posts it: from its own origin
async function answer(c: Client, request: string, who: Record<string, unknown>, mode = "ok") {
  const made = await fetch(`${idp}/answer`, { method: "POST", body: JSON.stringify({ request, mode, ...who }) });
  const { SAMLResponse } = await made.json();
  const res = await fetch(`${base}/api/saml/acs`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: idp, "sec-fetch-site": "cross-site", cookie: "" },
    body: new URLSearchParams({ SAMLResponse, RelayState: "" }),
  });
  return { status: res.status, location: res.headers.get("location"), posted: SAMLResponse as string };
}

// the way back to piazza, in browser c
const finish = (c: Client, location: string | null) => call(c, "GET", location ?? "/api/saml/finish?t=none");

// --- somebody new --------------------------------------------------------------
const nora = { nameId: `nora.${run}@example.test`, attributes: { email: [`Nora.${run}@Example.Test`], displayName: ["Nora S."], groups: ["staff"] } };
const first = await browser();
let b = await begin(first, "/app");
expect(b.start.status === 303 && b.to.origin === idp && Boolean(b.request), `the browser is sent to the provider with a request (${b.start.status})`);
expect(b.signed === true && b.to.searchParams.get("SigAlg") === "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256", "signed by SHA-256, with the server's key");
let a = await answer(first, b.request, nora);
expect(a.status === 303 && (a.location ?? "").startsWith("/api/saml/finish?t="), `the provider's answer is taken, posted from its own page (${a.status} ${a.location})`);
let end = await finish(first, a.location);
expect(end.status === 303 && end.location === "/app" && first.cookies.has("borgo_session"), `and the browser that asked comes back signed in (${end.status} ${end.location})`);
r = await call(first, "GET", "/api/profile");
expect(r.status === 200 && r.body.email === `nora.${run}@example.test` && r.body.displayName === "Nora S." && r.body.emailVerified === true, `as a new account, with the provider's name and address (${r.body.username})`);
const noraId = r.body.userId;

// --- the same person, encrypted to the server's key ---------------------------------
const second = await browser();
b = await begin(second);
a = await answer(second, b.request, { ...nora, attributes: { email: [`nora.moved.${run}@example.test`] } }, "encrypted");
end = await finish(second, a.location);
r = await call(second, "GET", "/api/me");
expect(end.location === "/app" && r.body.userId === noraId, `an encrypted assertion is opened, and finds the same person whatever address they carry (${end.location})`);
const third = await browser();
b = await begin(third);
a = await answer(third, b.request, nora, "response-signed");
end = await finish(third, a.location);
expect(end.location === "/app" && third.cookies.has("borgo_session"), `a signed Response around its assertion is taken as well (${end.location})`);

// --- what signs nobody in -----------------------------------------------------------
for (const [what, mode] of [
  ["an assertion nobody signed", "unsigned"],
  ["an assertion signed by another key", "other-key"],
  ["a signature by SHA-1", "sha1"],
  ["an assertion for another service", "audience"],
  ["an answer for another address", "recipient"],
  ["an assertion past its time", "expired"],
  ["a signed assertion with an unsigned one before it (signature wrapping)", "wrapped"],
  ["a signed assertion with an unsigned one after it", "two"],
] as const) {
  const c = await browser();
  const begun = await begin(c);
  const out = await answer(c, begun.request, nora, mode);
  const back = out.location?.startsWith("/api/saml/finish") ? await finish(c, out.location) : out;
  expect(back.status === 303 && back.location === "/login?note=sso-failed" && !c.cookies.has("borgo_session"), `${what} signs nobody in (${back.location})`);
}

// an answer for a request nobody made, and one the provider began by itself
{
  const c = await browser();
  await begin(c);
  const out = await answer(c, "_never-asked", nora);
  const back = await finish(c, out.location);
  expect(back.location === "/login?note=sso-failed" && !c.cookies.has("borgo_session"), `an answer to a request this browser never made signs nobody in (${back.location})`);
  const unasked = await answer(c, "", nora);
  expect(unasked.location === "/login?note=sso-failed", `a sign-in the provider began is refused while SAML_IDP_INITIATED is off (${unasked.location})`);
}

// the attacker's own answer, finished in the victim's browser: login CSRF
{
  const attacker = await browser();
  const mine = await begin(attacker);
  const out = await answer(attacker, mine.request, { nameId: `mallory.${run}@example.test`, attributes: { email: [`mallory.${run}@example.test`] } });
  const victim = await browser();
  await begin(victim);
  const back = await finish(victim, out.location);
  expect(back.location === "/login?note=sso-failed" && !victim.cookies.has("borgo_session"), `an answer finished in a browser that did not ask for it signs nobody in (${back.location})`);
}

// replayed: the same answer posted again
{
  const c = await browser();
  const begun = await begin(c);
  const out = await answer(c, begun.request, nora);
  await finish(c, out.location);
  const again = await fetch(`${base}/api/saml/acs`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: idp },
    body: new URLSearchParams({ SAMLResponse: out.posted }),
  });
  expect(again.status === 303 && again.headers.get("location") === "/login?note=sso-failed", `an answer used once is refused the second time (${again.headers.get("location")})`);
}

// A1: an account whose address was never confirmed is not linked
{
  const ada = await user("samlada");
  const c = await browser();
  const begun = await begin(c);
  const out = await answer(c, begun.request, { nameId: `${ada.username}@example.test`, attributes: { email: [`${ada.username}@example.test`] } });
  const back = await finish(c, out.location);
  expect(back.location === "/login?note=sso-unconfirmed" && !c.cookies.has("borgo_session"), `an account whose address was never confirmed is not linked to the provider's person (${back.location})`);
}

// an address at a domain this server does not take
{
  const c = await browser();
  const begun = await begin(c);
  const out = await answer(c, begun.request, { nameId: `eve.${run}@evil.test`, attributes: { email: [`eve.${run}@evil.test`] } });
  const back = await finish(c, out.location);
  expect(back.location === "/login?note=sso-domain", `an address at another domain signs nobody in (${back.location})`);
}

// the address the answer came back to is the server's own, and only a path of it is followed
{
  const c = await browser();
  const begun = await begin(c, "//evil.test/x");
  const out = await answer(c, begun.request, nora);
  const back = await finish(c, out.location);
  expect(back.location === "/app", `where to go afterwards is a path of this server, or the front page (${back.location})`);
}

done();
