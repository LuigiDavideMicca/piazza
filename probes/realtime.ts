// who may hold a channel's topic, checked against a running piazza:
//   bun probes/realtime.ts http://localhost:5100
// two fresh users; the owner of a private channel hears its messages, the
// stranger is refused at the handshake, and nobody may publish to it
const base = process.argv[2] ?? "http://localhost:3000";
const origin = new URL(base).origin;
const run = Date.now().toString(36);

type Client = { cookies: Map<string, string>; name: string; id?: number };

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
  c.id = res.body.userId;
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

// a thread is a topic of its own, held by whoever may read the room it is in
const threadTopic = `thread:${posted.body.id}`;
const outside = socket(stranger, threadTopic);
const outsideCode = await Promise.race([outside.closed, Bun.sleep(5_000).then(() => 0)]);
expect(outsideCode === 4403, `a stranger's socket on a thread of the private room is refused with 4403 (got ${outsideCode})`);
const myThread = socket(owner, threadTopic);
expect(await myThread.opened, "the owner's socket opens on the thread");
const seenInRoom = mine.events.length;
const answered = await call(owner, "POST", `/api/w/${slug}/channels/${created.body.id}/messages`, { body: "said under hello", replyTo: posted.body.id });
await Bun.sleep(500);
expect(answered.status === 201 && JSON.stringify(myThread.events).includes("said under hello"), "an answer is heard on its thread");
const toRoom = JSON.stringify(mine.events.slice(seenInRoom));
expect(toRoom.includes('"event":"thread"') && toRoom.includes(`"rootId":${posted.body.id}`) && !toRoom.includes("said under hello"), "the room hears that the thread moved, and not what was said");
myThread.ws.send(JSON.stringify({ topic: threadTopic, event: "message", data: { id: -1, body: "forged in the thread" } }));

mine.ws.send(JSON.stringify({ topic, event: "message", data: { id: -1, body: "forged" } }));
await Bun.sleep(500);
expect(!JSON.stringify(mine.events).includes("forged"), "a browser's publish to the topic goes nowhere");
expect(!JSON.stringify(myThread.events).includes("forged"), "nor to a thread's");

// --- a socket outlives the right to hold it --------------------------------
// The topic is granted at the handshake. Whoever is let into the room, opens
// a socket and is then removed must stop hearing it: the socket is sent back
// to ask again, and is refused.
const W = `/api/w/${slug}`;
const room = created.body.id;
const invite = await call(owner, "POST", `${W}/invites`, { role: "member" });
expect((await call(stranger, "POST", `/api/invites/${invite.body.token}/accept`)).status === 200, "the stranger is invited in as a member");
expect((await call(owner, "POST", `${W}/channels/${room}/members`, { userId: stranger.id })).status < 300, "and let into the private room");

const inside = socket(stranger, topic);
expect(await inside.opened, "now their socket opens on the private topic");
await call(owner, "POST", `${W}/channels/${room}/messages`, { body: "for the room" });
await Bun.sleep(400);
expect(JSON.stringify(inside.events).includes("for the room"), "and hears the room");
const insideThread = socket(stranger, threadTopic);
expect(await insideThread.opened, "and their socket opens on a thread of it");
await call(owner, "POST", `${W}/channels/${room}/messages`, { body: "for the thread", replyTo: posted.body.id });
await Bun.sleep(400);
expect(JSON.stringify(insideThread.events).includes("for the thread") && !JSON.stringify(inside.events).includes("for the thread"), "which hears the answer the room does not");

expect((await call(owner, "DELETE", `${W}/channels/${room}/members/${stranger.id}`)).status === 200, "they are put out of the room");
const putOut = await Promise.race([inside.closed, Bun.sleep(5_000).then(() => 0)]);
expect(putOut !== 0, `their open socket is closed, not left listening (code ${putOut})`);
await call(owner, "POST", `${W}/channels/${room}/messages`, { body: "after they left" });
await Bun.sleep(400);
expect(!JSON.stringify(inside.events).includes("after they left"), "what is said afterwards does not reach them");
const threadPutOut = await Promise.race([insideThread.closed, Bun.sleep(5_000).then(() => 0)]);
expect(threadPutOut !== 0, `their socket on the thread is closed with it (code ${threadPutOut})`);
await call(owner, "POST", `${W}/channels/${room}/messages`, { body: "in the thread, after they left", replyTo: posted.body.id });
await Bun.sleep(400);
expect(!JSON.stringify(insideThread.events).includes("after they left"), "and hears no more answers");
const threadAgain = socket(stranger, threadTopic);
const threadAgainCode = await Promise.race([threadAgain.closed, Bun.sleep(5_000).then(() => 0)]);
expect(threadAgainCode === 4403, `dialling the thread again is refused (got ${threadAgainCode})`);
expect(JSON.stringify(myThread.events).includes("in the thread, after they left"), "the owner's socket on the thread was left alone");
const again = socket(stranger, topic);
const againCode = await Promise.race([again.closed, Bun.sleep(5_000).then(() => 0)]);
expect(againCode === 4403, `and dialling again is refused (got ${againCode})`);

// the owner's socket was not theirs to lose: it is still hearing the room
expect(JSON.stringify(mine.events).includes("after they left"), "the owner's socket was left alone");

// removed from the workspace altogether: the workspace topic goes too
const wsTopic = `workspace:${(await call(owner, "GET", W)).body.workspace.id}`;
const around = socket(stranger, wsTopic);
expect(await around.opened, "a member holds the workspace's topic");
expect((await call(owner, "DELETE", `${W}/members/${stranger.id}`)).status === 200, "they are removed from the workspace");
const removed = await Promise.race([around.closed, Bun.sleep(5_000).then(() => 0)]);
expect(removed !== 0, `and that socket is closed too (code ${removed})`);
const back = socket(stranger, wsTopic);
const backCode = await Promise.race([back.closed, Bun.sleep(5_000).then(() => 0)]);
expect(backCode === 4403, `a removed member cannot take the topic back (got ${backCode})`);

mine.ws.close();
myThread.ws.close();
console.log(failures.length ? `\n${failures.length} failed` : "\nall held");
process.exit(failures.length ? 1 : 0);
