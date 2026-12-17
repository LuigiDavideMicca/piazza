// What the newer probes share: a signed-in client, a workspace with people
// in it, a socket, and a way to say what held.
import { createHmac } from "node:crypto";

export const base = process.argv[2] ?? "http://localhost:3000";
export const origin = new URL(base).origin;
export const run = Date.now().toString(36);
// the ports of the servers a probe starts beside the app - the provider, the
// addresses webhooks post to, a stand-in for GIPHY - from 5190 up, or from
// PROBE_PORTS, for a machine where those are somebody else's. The provider's
// is the first: the app's OIDC_ISSUER names it
export const probePort = (n: number) => Number(process.env.PROBE_PORTS ?? 5190) + n;

export type Client = { cookies: Map<string, string>; name: string; id: number; username: string };

export const cookieHeader = (c: Client) => [...c.cookies].map(([k, v]) => `${k}=${v}`).join("; ");

export async function call(c: Client, method: string, path: string, body?: unknown, extra: Record<string, string> = {}) {
  const headers: Record<string, string> = { origin, cookie: cookieHeader(c), ...extra };
  const csrf = c.cookies.get("borgo_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(base + path, { method, headers, body: payload, redirect: "manual" });
  for (const line of res.headers.getSetCookie()) {
    const [pair] = line.split(";");
    const at = pair.indexOf("=");
    c.cookies.set(pair.slice(0, at), pair.slice(at + 1));
  }
  const text = await res.text();
  let parsed: any = text;
  try {
    parsed = JSON.parse(text);
  } catch {}
  return { status: res.status, location: res.headers.get("location"), headers: res.headers, body: parsed };
}

export async function user(name: string): Promise<Client> {
  const c: Client = { cookies: new Map(), name, id: 0, username: `${name}${run}` };
  await call(c, "GET", "/login"); // a rendered page mints the csrf cookie
  const res = await call(c, "POST", "/api/signup", {
    email: `${c.username}@example.test`,
    username: c.username,
    displayName: name,
    password: "correct horse battery staple",
  });
  if (res.status >= 300) throw new Error(`signup ${name}: ${res.status} ${JSON.stringify(res.body)}`);
  c.id = res.body.userId;
  return c;
}

// a browser nobody is signed in with yet
export async function browser(): Promise<Client> {
  const c: Client = { cookies: new Map(), name: "", id: 0, username: "" };
  await call(c, "GET", "/login"); // a rendered page mints the csrf cookie
  return c;
}

// the six digits an authenticator would show: RFC 6238, as the server does
export function totp(secret: string, at = Date.now()): string {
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

// A second step turned on for whoever is signed in: its secret, and the ten
// codes for a lost phone. It is confirmed with the digits of the thirty
// seconds before this one, which the server still takes when a second step
// begins: the digits of now, and of the thirty seconds after, are then left
// for two sign-ins without waiting for the clock.
// Setting it up asks for the password - or, of an account the provider
// made, a sign-in of the last ten minutes.
export async function enrol(c: Client, password = "correct horse battery staple") {
  const begun = await call(c, "POST", "/api/profile/two-step/begin", { password });
  if (begun.status !== 200) throw new Error(`two-step begin: ${begun.status} ${JSON.stringify(begun.body)}`);
  const secret = begun.body.secret as string;
  const confirmed = await call(c, "POST", "/api/profile/two-step/confirm", { code: totp(secret, Date.now() - 30_000) });
  if (confirmed.status !== 200) throw new Error(`two-step confirm: ${confirmed.status} ${JSON.stringify(confirmed.body)}`);
  return { secret, uri: begun.body.uri as string, codes: confirmed.body.codes as string[] };
}

// a workspace owned by the first, joined by the rest under the roles given
export async function workspace(prefix: string, name: string, owner: Client, others: Array<[Client, "admin" | "member" | "guest"]> = []) {
  const slug = `${prefix}-${run}`;
  const W = `/api/w/${slug}`;
  const made = await call(owner, "POST", "/api/workspaces", { slug, name });
  if (made.status >= 300) throw new Error(`workspace: ${made.status} ${JSON.stringify(made.body)}`);
  for (const [who, role] of others) {
    const token = (await call(owner, "POST", `${W}/invites`, { role })).body.token;
    const joined = await call(who, "POST", `/api/invites/${token}/accept`);
    if (joined.status >= 300) throw new Error(`join ${who.name}: ${joined.status}`);
  }
  const view = (await call(owner, "GET", W)).body;
  const general = (view.channels as any[]).find((c) => c.slug === "general");
  return { slug, W, view, general: general as { id: number } };
}

export function socket(c: Client, topic: string) {
  const url = `${base.replace(/^http/, "ws")}/ws?topics=${encodeURIComponent(topic)}`;
  const ws = new WebSocket(url, { headers: { cookie: cookieHeader(c), origin } } as never);
  const events: { topic: string; event: string; data: any }[] = [];
  const opened = new Promise<boolean>((resolve) => {
    ws.addEventListener("open", () => resolve(true));
    ws.addEventListener("close", () => resolve(false));
  });
  // the code it was closed with: 4403 is the api refusing the topic
  const closed = new Promise<number>((resolve) => ws.addEventListener("close", (e) => resolve(e.code)));
  // a busy room's messages come a few at a time ("messages", api/fanout.go):
  // heard one by one, as a page takes them
  ws.addEventListener("message", (e) => {
    const f = JSON.parse(String(e.data));
    if (f.event === "messages") for (const m of f.data.messages) events.push({ topic: f.topic, event: "message", data: m });
    else events.push(f);
  });
  const heard = (event: string) => events.filter((e) => e.event === event);
  return { ws, events, opened, closed, heard };
}

const failures: string[] = [];
export const expect = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
};
export const settle = (ms = 400) => Bun.sleep(ms);
export function done(): never {
  console.log(failures.length ? `\n${failures.length} failed` : "\nall held");
  process.exit(failures.length ? 1 : 0);
}
