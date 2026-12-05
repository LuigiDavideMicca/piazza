// signing in through an identity provider, checked against a running piazza
// started with:
//   OIDC_ISSUER=http://127.0.0.1:5190 OIDC_CLIENT_ID=piazza OIDC_CLIENT_SECRET=s3cret
//   PUBLIC_URL=http://localhost:5100 SIGNUP_DOMAINS=example.test
//   bun probes/sso.ts http://localhost:5100
// The provider is this file: it answers on 127.0.0.1:5190 for as long as the probe runs.
import { call, done, expect, run, user, type Client } from "./kit";

const issuer = "http://127.0.0.1:5190";
const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
const b64 = (data: string | ArrayBuffer) => Buffer.from(typeof data === "string" ? data : new Uint8Array(data)).toString("base64url");
// what the next code stands for
const codes = new Map<string, Record<string, unknown>>();
const sign = async (claims: Record<string, unknown>) => {
  const head = b64(JSON.stringify({ alg: "RS256", kid: "probe", typ: "JWT" }));
  const body = b64(JSON.stringify(claims));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64(sig)}`;
};
const provider = Bun.serve({
  hostname: "127.0.0.1",
  port: 5190,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/.well-known/openid-configuration") {
      return Response.json({ issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/keys` });
    }
    if (url.pathname === "/keys") return Response.json({ keys: [{ ...jwk, kid: "probe", use: "sig", alg: "RS256" }] });
    if (url.pathname === "/token") {
      const form = new URLSearchParams(await req.text());
      const claims = codes.get(form.get("code") ?? "");
      if (!claims || form.get("client_secret") !== "s3cret" || !form.get("code_verifier")) return Response.json({ error: "invalid_grant" }, { status: 400 });
      codes.delete(form.get("code")!);
      return Response.json({ id_token: await sign(claims), access_token: "x", token_type: "Bearer" });
    }
    return new Response("no", { status: 404 });
  },
});

const browser = async (): Promise<Client> => {
  const c: Client = { cookies: new Map(), name: "", id: 0, username: "" };
  await call(c, "GET", "/login");
  return c;
};
// one walk through the provider: who it says the person is, and what comes back
let serial = 0;
async function walk(c: Client, who: Record<string, unknown>, tamper: (q: URLSearchParams) => void = () => {}) {
  const start = await call(c, "GET", "/api/sso/start?next=/app");
  const to = new URL(start.location ?? "http://none");
  const code = `code-${run}-${++serial}`;
  codes.set(code, { iss: issuer, aud: "piazza", exp: Math.floor(Date.now() / 1000) + 300, iat: Math.floor(Date.now() / 1000), nonce: to.searchParams.get("nonce"), ...who });
  const back = new URLSearchParams({ code, state: to.searchParams.get("state") ?? "" });
  tamper(back);
  const end = await call(c, "GET", `/api/sso/callback?${back}`);
  return { start, to, end };
}

let r = await call(await browser(), "GET", "/api/instance");
expect(r.body.sso === "single sign-on" && JSON.stringify(r.body.signupDomains) === '["example.test"]', `the server says it signs people in that way, and for which addresses (${r.body.sso})`);

// --- somebody new ----------------------------------------------------------------
const first = await browser();
let w = await walk(first, { sub: `s-${run}-1`, email: `Nora.${run}@Example.Test`, email_verified: true, name: "Nora B." });
expect(w.start.status === 303 && w.to.origin === issuer && w.to.searchParams.get("code_challenge_method") === "S256" && w.to.searchParams.get("redirect_uri") === "http://localhost:5100/api/sso/callback", `the browser is sent to the provider, with what it needs to send it back (${w.start.status})`);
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

// --- an account that already exists is found by its verified address ---
const ada = await user("ada"); // signed up with a password: ada<run>@example.test
const third = await browser();
w = await walk(third, { sub: `s-${run}-ada`, email: `${ada.username}@example.test`, email_verified: true });
r = await call(third, "GET", "/api/me");
expect(r.body.userId === ada.id, "somebody with a password account signs into it through the provider");
r = await call(await browser(), "POST", "/api/login", { username: ada.username, password: "correct horse battery staple" });
expect(r.status === 200, `and their password still opens it (${r.status})`);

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
const kept = decodeURIComponent((r.headers.getSetCookie().find((c) => c.startsWith("piazza_sso=")) ?? "").split(";")[0].slice(11));
expect(JSON.parse(kept).x === "/app", "where to go afterwards is a path of this server, or the front page");

// --- the domain rule holds for passwords too ---
const outsider: Client = { cookies: new Map(), name: "", id: 0, username: "" };
await call(outsider, "GET", "/login");
r = await call(outsider, "POST", "/api/signup", { email: `out${run}@elsewhere.test`, username: `out${run}`, displayName: "Out", password: "correct horse battery staple" });
expect(r.status === 403 && r.body.field === "email", `an address at another domain makes no account by password either (${r.status})`);

provider.stop(true);
done();
