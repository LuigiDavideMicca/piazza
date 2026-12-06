// What the newer probes share: a signed-in client, a workspace with people
// in it, a socket, and a way to say what held.
export const base = process.argv[2] ?? "http://localhost:3000";
export const origin = new URL(base).origin;
export const run = Date.now().toString(36);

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
  ws.addEventListener("message", (e) => events.push(JSON.parse(String(e.data))));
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
