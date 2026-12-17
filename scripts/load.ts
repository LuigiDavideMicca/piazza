// How much a piazza takes: senders writing into one room while readers hold
// a socket on it, step by step, with what each step stored, how long a post
// took, how late a message reached the sockets, and how long reading the
// room took. docs/sizing.md has the method, the figures measured with it,
// and what they do and do not say.
//
// Against a COPY of your server, never the one people use: it signs up
// SENDERS + READERS accounts and fills a workspace. The copy runs with
// RATE_LIMITS=0 and SIGNUPS=open, and with BORGO_MAX_CONNECTIONS_PER_CLIENT
// above READERS + HOLD, since every socket comes from this one machine. Run
// it from another machine than the server, or the figures are partly its own.
//
//   BASE=https://piazza-copy.example SENDERS=60 READERS=200 HOLD=2000 SECS=40 RATES=20,60,110 bun scripts/load.ts
//
// BASE      the copy's address
// SENDERS   accounts writing; each may write 2 messages a second, the app's own limit
// READERS   accounts holding one socket each on the room, whose deliveries are counted
// HOLD      more sockets on the room, opened by the readers again and not counted
// SECS      how long each step lasts
// RATES     the messages a second asked of all senders together, one step each
const BASE = (process.env.BASE ?? "http://127.0.0.1:3000").replace(/\/$/, "");
const SENDERS = Number(process.env.SENDERS ?? 20);
const READERS = Number(process.env.READERS ?? 100);
const HOLD = Number(process.env.HOLD ?? 0);
const SECS = Number(process.env.SECS ?? 30);
const RATES = (process.env.RATES ?? "10,20,40").split(",").map(Number);
const ORIGIN = new URL(BASE).origin;

type Client = { jar: Map<string, string>; id: number };
const cookie = (c: Client) => [...c.jar].map(([k, v]) => `${k}=${v}`).join("; ");

async function call(c: Client, method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { origin: ORIGIN, cookie: cookie(c) };
  const csrf = c.jar.get("borgo_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
  for (const line of res.headers.getSetCookie()) {
    const [pair] = line.split(";");
    const at = pair.indexOf("=");
    c.jar.set(pair.slice(0, at), pair.slice(at + 1));
  }
  const text = await res.text();
  let parsed: any = text;
  try {
    parsed = JSON.parse(text);
  } catch {}
  return { status: res.status, body: parsed };
}

const run = Date.now().toString(36);
async function account(n: number): Promise<Client> {
  const c: Client = { jar: new Map(), id: 0 };
  await call(c, "GET", "/login");
  const name = `load${run}${n}`;
  let res = { status: 0, body: null as any };
  // borgo sheds sign-ups that come all at once with a 503: they wait and come again
  for (let tries = 0; tries < 30; tries++) {
    res = await call(c, "POST", "/api/signup", { email: `${name}@example.test`, username: name, displayName: name, password: "correct horse battery staple" });
    if (res.status !== 503) break;
    await Bun.sleep(200 + Math.random() * 400);
  }
  if (res.status >= 300) throw new Error(`signup: ${res.status} ${JSON.stringify(res.body)}`);
  c.id = res.body.userId;
  return c;
}

const percentile = (values: number[], q: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]) : NaN;
};

const owner = await account(0);
const slug = `load-${run}`;
const W = `/api/w/${slug}`;
const made = await call(owner, "POST", "/api/workspaces", { slug, name: "Load" });
if (made.status >= 300) throw new Error(`workspace: ${made.status} ${JSON.stringify(made.body)}`);
const general = (await call(owner, "GET", W)).body.channels.find((c: any) => c.slug === "general").id;

const people: Client[] = [];
let invite = "";
for (let i = 1; i <= SENDERS + READERS; i += 4) {
  const batch = await Promise.all(Array.from({ length: Math.min(4, SENDERS + READERS - i + 1) }, (_, k) => account(i + k)));
  for (const c of batch) {
    if (people.length % 100 === 0) invite = (await call(owner, "POST", `${W}/invites`, { role: "member", maxUses: 100 })).body.token;
    const joined = await call(c, "POST", `/api/invites/${invite}/accept`, {});
    if (joined.status >= 300) throw new Error(`join: ${joined.status} ${JSON.stringify(joined.body)}`);
    people.push(c);
  }
}
const senders = people.slice(0, SENDERS);
const readers = people.slice(SENDERS);
console.log(`${people.length} accounts in ${slug}`);

let delivered = 0;
const lags: number[] = [];
const sockets: WebSocket[] = [];
const socketURL = `${BASE.replace(/^http/, "ws")}/ws?topics=channel:${general}`;
function open(c: Client): Promise<WebSocket | null> {
  return new Promise((resolve) => {
    const ws = new WebSocket(socketURL, { headers: { cookie: cookie(c), origin: ORIGIN } } as never);
    const timer = setTimeout(() => resolve(null), 15_000);
    ws.addEventListener("open", () => (clearTimeout(timer), resolve(ws)));
    ws.addEventListener("close", () => (clearTimeout(timer), resolve(null)));
    ws.addEventListener("error", () => {});
  });
}
for (let i = 0; i < readers.length; i += 50) {
  for (const ws of await Promise.all(readers.slice(i, i + 50).map(open))) {
    if (!ws) continue;
    sockets.push(ws);
    ws.addEventListener("message", (e) => {
      const frame = JSON.parse(String(e.data));
      if (frame.event !== "message") return;
      delivered++;
      const at = Number(String(frame.data?.body ?? "").split("@")[1] ?? 0);
      if (at) lags.push(Date.now() - at);
    });
  }
}
let idle = 0;
for (let i = 0; i < HOLD; i += 100) {
  for (const ws of await Promise.all(Array.from({ length: Math.min(100, HOLD - i) }, (_, k) => open(readers[(i + k) % readers.length])))) {
    if (ws) (sockets.push(ws), idle++);
  }
}
console.log(`sockets open: ${sockets.length} (${sockets.length - idle} counted, ${idle} idle)`);

for (const rate of RATES) {
  delivered = 0;
  lags.length = 0;
  const posts: number[] = [];
  const codes: Record<number, number> = {};
  const each = rate / senders.length;
  const start = Date.now();
  let stored = 0;
  await Promise.all(
    senders.map(async (c, i) => {
      await Bun.sleep((i / senders.length) * (1000 / each));
      let next = Date.now();
      while (Date.now() - start < SECS * 1000) {
        const t = performance.now();
        try {
          const res = await call(c, "POST", `${W}/channels/${general}/messages`, { body: `load ${rate} @${Date.now()}` });
          codes[res.status] = (codes[res.status] ?? 0) + 1;
          if (res.status === 201) (stored++, posts.push(performance.now() - t));
        } catch {
          codes[0] = (codes[0] ?? 0) + 1;
        }
        next += 1000 / each;
        const wait = next - Date.now();
        if (wait > 0) await Bun.sleep(wait);
      }
    }),
  );
  await Bun.sleep(3000);
  const reads: number[] = [];
  for (let i = 0; i < 20; i++) {
    const t = performance.now();
    await call(readers[i % readers.length], "GET", `${W}/channels/${general}/messages`);
    reads.push(performance.now() - t);
  }
  console.log(
    JSON.stringify({
      asked: rate,
      storedPerSecond: +(stored / SECS).toFixed(1),
      codes,
      postMs: { p50: percentile(posts, 0.5), p95: percentile(posts, 0.95), p99: percentile(posts, 0.99) },
      delivered,
      deliveriesExpected: stored * (sockets.length - idle),
      lagMs: { p50: percentile(lags, 0.5), p95: percentile(lags, 0.95) },
      readRoomMsP95: percentile(reads, 0.95),
    }),
  );
}
for (const ws of sockets) ws.close();
process.exit(0);
