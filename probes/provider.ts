// An identity provider for the probes that sign in through one: it answers on
// 127.0.0.1:5190 for as long as the probe runs, and says of each person what
// the probe tells it to. The app is started with
//   OIDC_ISSUER=http://127.0.0.1:5190 OIDC_CLIENT_ID=piazza OIDC_CLIENT_SECRET=s3cret
// PROBE_ISSUER moves it, for a machine where that port is somebody else's,
// and so does PROBE_PORTS (kit.ts): the app is then started with the same
// address in OIDC_ISSUER
import { call, probePort, run, type Client } from "./kit";

export const issuer = process.env.PROBE_ISSUER ?? `http://127.0.0.1:${probePort(0)}`;

export async function startProvider() {
  const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const b64 = (data: string | ArrayBuffer) => Buffer.from(typeof data === "string" ? data : new Uint8Array(data)).toString("base64url");
  // what the next code stands for
  const codes = new Map<string, Record<string, unknown>>();
  // a key of this run's own, named so: an app that kept the key of an
  // earlier probe's provider reads the new one, as it would a provider that
  // turned its keys, and two probes run one after the other against one app
  const kid = `probe-${run}-${Math.random().toString(36).slice(2, 8)}`;
  const sign = async (claims: Record<string, unknown>, typ = "JWT") => {
    const head = b64(JSON.stringify({ alg: "RS256", kid, typ }));
    const body = b64(JSON.stringify(claims));
    const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(`${head}.${body}`));
    return `${head}.${body}.${b64(sig)}`;
  };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: Number(new URL(issuer).port),
    async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === "/.well-known/openid-configuration") {
        return Response.json({ issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/keys` });
      }
      if (url.pathname === "/keys") return Response.json({ keys: [{ ...jwk, kid, use: "sig", alg: "RS256" }] });
      if (url.pathname === "/token") {
        const form = new URLSearchParams(await req.text());
        const claims = codes.get(form.get("code") ?? "");
        // the client's secret as the standard's default sends it, in the
        // Authorization header (client_secret_basic), or in the form
        const basic = (req.headers.get("authorization") ?? "").match(/^Basic (.+)$/);
        const [id, secret] = basic ? Buffer.from(basic[1], "base64").toString().split(":").map(decodeURIComponent) : [form.get("client_id"), form.get("client_secret")];
        if (!claims || id !== "piazza" || secret !== "s3cret" || !form.get("code_verifier")) return Response.json({ error: "invalid_grant" }, { status: 400 });
        codes.delete(form.get("code")!);
        return Response.json({ id_token: await sign(claims), access_token: "x", token_type: "Bearer" });
      }
      return new Response("no", { status: 404 });
    },
  });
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
  // a logout token, as the provider posts one to the app's back-channel
  // address when somebody signs out there (OpenID Connect Back-Channel
  // Logout 1.0): who, by sub or sid or both, and a jti of its own
  async function logoutToken(who: { sub?: string; sid?: string }, extra: Record<string, unknown> = {}) {
    const now = Math.floor(Date.now() / 1000);
    return sign(
      { iss: issuer, aud: "piazza", iat: now, exp: now + 120, jti: `jti-${run}-${++serial}`, events: { "http://schemas.openid.net/event/backchannel-logout": {} }, ...who, ...extra },
      "logout+jwt",
    );
  }
  return { codes, walk, logoutToken, stop: () => server.stop(true) };
}
