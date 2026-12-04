// who may hold a channel's topic, checked against a running piazza:
//   bun probes/realtime.ts http://localhost:5100
// two fresh users; the owner of a private channel hears its messages, the
// stranger is refused at the handshake, and nobody may publish to it
const base = process.argv[2] ?? "http://localhost:3000";
const origin = new URL(base).origin;
const run = Date.now().toString(36);

type Client = { cookies: Map<string, string>; name: string };

function cookieHeader(c: Client) {
  return [...c.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
}

async function call(c: Client, method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { origin, cookie: cookieHeader(c) };
  const csrf = c.cookies.get("borgo_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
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
  return { status: res.status, body: parsed };
}

async function user(name: string): Promise<Client> {
  const c: Client = { cookies: new Map(), name };
  await call(c, "GET", "/login"); // a rendered page mints the csrf cookie; the landing is served from the shared cache and mints none
  const username = `${name}${run}`;
  const res = await call(c, "POST", "/api/signup", {
    email: `${username}@example.test`,
    username,
    displayName: name,
    password: "correct horse battery staple",
  });
  if (res.status >= 300) throw new Error(`signup ${name}: ${res.status} ${JSON.stringify(res.body)}`);
  return c;
}

function socket(c: Client, topic: string) {
  const url = `${base.replace(/^http/, "ws")}/ws?topics=${encodeURIComponent(topic)}`;
  const ws = new WebSocket(url, { headers: { cookie: cookieHeader(c), origin } } as never);
  const events: unknown[] = [];
  const closed = new Promise<number>((resolve) => ws.addEventListener("close", (e) => resolve(e.code)));
  const opened = new Promise<boolean>((resolve) => {
    ws.addEventListener("open", () => resolve(true));
    ws.addEventListener("close", () => resolve(false));
  });
  ws.addEventListener("message", (e) => events.push(JSON.parse(String(e.data))));
  return { ws, events, closed, opened };
}

const failures: string[] = [];
const expect = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
};

const owner = await user("owner");
const stranger = await user("stranger");
const slug = `ws-${run}`;
expect((await call(owner, "POST", "/api/workspaces", { slug, name: "probe" })).status === 201, "the owner creates a workspace");
const created = await call(owner, "POST", `/api/w/${slug}/channels`, { slug: "secret", name: "secret", kind: "private" });
expect(created.status === 201, "the owner creates a private channel");
const topic = `channel:${created.body.id}`;

const mine = socket(owner, topic);
expect(await mine.opened, "the owner's socket opens on the private topic");
const theirs = socket(stranger, topic);
const strangerCode = await Promise.race([theirs.closed, Bun.sleep(5_000).then(() => 0)]);
expect(strangerCode === 4403, `the stranger's socket is refused with 4403 (got ${strangerCode})`);

const posted = await call(owner, "POST", `/api/w/${slug}/channels/${created.body.id}/messages`, { body: "hello" });
expect(posted.status === 201, "the owner posts a message");
await Bun.sleep(500);
expect(JSON.stringify(mine.events).includes('"hello"'), "the owner's socket hears it");

mine.ws.send(JSON.stringify({ topic, event: "message", data: { id: -1, body: "forged" } }));
await Bun.sleep(500);
expect(!JSON.stringify(mine.events).includes("forged"), "a browser's publish to the topic goes nowhere");

mine.ws.close();
console.log(failures.length ? `\n${failures.length} failed` : "\nall held");
process.exit(failures.length ? 1 : 0);
