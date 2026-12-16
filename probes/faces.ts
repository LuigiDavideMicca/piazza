// profiles, answers, pins and gifs, checked against a running piazza:
//   bun probes/faces.ts http://localhost:5100
// the gif checks need the app started against the stand-in this probe runs:
//   GIPHY_API_KEY=stub GIPHY_API_URL=http://127.0.0.1:5199 GIPHY_MEDIA_URL=http://127.0.0.1:5199/media
// (or 9 above PROBE_PORTS, when that is set: kit.ts)
const base = process.argv[2] ?? "http://localhost:3000";
const origin = new URL(base).origin;
const run = Date.now().toString(36);

type Client = { cookies: Map<string, string>; id: number; username: string };
const cookieHeader = (c: Client) => [...c.cookies].map(([k, v]) => `${k}=${v}`).join("; ");

async function call(c: Client, method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { origin, cookie: cookieHeader(c) };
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
  const bytes = new Uint8Array(await res.arrayBuffer());
  let parsed: any = null;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {}
  return { status: res.status, headers: res.headers, bytes, body: parsed };
}

const password = "correct horse battery staple";
async function user(name: string): Promise<Client> {
  const c: Client = { cookies: new Map(), id: 0, username: `${name}${run}` };
  await call(c, "GET", "/login"); // a rendered page mints the csrf cookie; the landing is served from the shared cache and mints none
  const res = await call(c, "POST", "/api/signup", { email: `${c.username}@example.test`, username: c.username, displayName: name, password });
  if (res.status >= 300) throw new Error(`signup ${name}: ${res.status}`);
  c.id = res.body.userId;
  return c;
}

const failures: string[] = [];
const expect = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
};

const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 0xff, 0xff, 0xff, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0, 0x3b]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const asked: string[] = [];
const stub = Bun.serve({
  port: Number(process.env.PROBE_PORTS ?? 5190) + 9,
  hostname: "127.0.0.1",
  fetch(req) {
    const url = new URL(req.url);
    asked.push(url.pathname + url.search);
    if (url.pathname.startsWith("/v1/gifs/")) {
      return Response.json({
        data: [
          { id: "abc123XYZ", title: "a cat", images: { fixed_width: { width: "200", height: "150" } } },
          { id: "../../etc", title: "not an id", images: { fixed_width: { width: "1", height: "1" } } },
        ],
      });
    }
    if (url.pathname === "/media/abc123XYZ/giphy.gif" || url.pathname === "/media/abc123XYZ/200w.gif") return new Response(gif, { headers: { "content-type": "image/gif" } });
    if (url.pathname === "/media/html0001/giphy.gif") return new Response("<script>alert(1)</script>", { headers: { "content-type": "image/gif" } });
    return new Response("no", { status: 404 });
  },
});

const ada = await user("ada");
const bob = await user("bob");
const slug = `fc-${run}`;
const W = `/api/w/${slug}`;
await call(ada, "POST", "/api/workspaces", { slug, name: "Faces" });
const invite = (await call(ada, "POST", `${W}/invites`, { role: "guest" })).body.token;
await call(bob, "POST", `/api/invites/${invite}/accept`);
const general = (await call(ada, "GET", W)).body.channels[0];
await call(ada, "POST", `${W}/channels/${general.id}/members`, { userId: bob.id });
const M = `${W}/channels/${general.id}/messages`;

// --- the profile ----------------------------------------------------------------
let r = await call(ada, "PATCH", "/api/profile", { displayName: "Ada Lovelace", statusEmoji: "☕", statusText: "at the bar", bio: "counts things" });
expect(r.status === 200 && r.body.displayName === "Ada Lovelace" && r.body.statusEmoji === "☕", `a profile is saved (${r.status})`);
r = await call(ada, "GET", "/api/me");
expect(r.body.displayName === "Ada Lovelace", `and the session carries the new name at once (${r.body.displayName})`);
r = await call(ada, "PATCH", "/api/profile", { displayName: "Ada", statusEmoji: "<b>", statusText: "", bio: "" });
expect(r.status === 400 && r.body.field === "statusEmoji", `a status emoji is an emoji (${r.status})`);
r = await call(bob, "GET", W);
const seen = r.body.members.find((m: any) => m.id === ada.id);
expect(seen?.displayName === "Ada Lovelace" && seen?.statusText === "at the bar" && seen?.bio === "counts things", "the people who share a room see it");

let form = new FormData();
form.append("file", new File([png], "me.png", { type: "image/png" }));
r = await call(ada, "POST", "/api/profile/avatar", form);
expect(r.status === 200 && r.body.avatar.startsWith("/api/avatars/"), `a picture becomes the face (${r.status})`);
const first = r.body.avatar;
r = await call(bob, "GET", first);
expect(r.status === 200 && r.headers.get("content-type") === "image/png" && r.headers.get("x-content-type-options") === "nosniff", `anybody signed in sees it, as a picture (${r.status})`);
r = await call({ cookies: new Map(), id: 0, username: "" }, "GET", first);
expect(r.status === 401, `nobody signed out does (${r.status})`);
form = new FormData();
form.append("file", new File(["<svg onload=alert(1)>"], "me.png", { type: "image/png" }));
r = await call(ada, "POST", "/api/profile/avatar", form);
expect(r.status === 415, `markup named .png is not a face (${r.status})`);
form = new FormData();
form.append("file", new File([gif], "me.gif", { type: "image/gif" }));
r = await call(ada, "POST", "/api/profile/avatar", form);
const second = r.body.avatar;
r = await call(bob, "GET", second);
expect(r.headers.get("content-type") === "image/gif", `a gif is served as a gif (${r.headers.get("content-type")})`);
r = await call(bob, "GET", first);
expect(second !== first && r.status === 404, `a new picture takes the old one's place (${r.status})`);
r = await call(ada, "POST", M, { body: "hello" });
expect(r.body.avatar === second, "a message carries its author's face");
const hello = r.body;
r = await call(ada, "DELETE", "/api/profile/avatar");
expect(r.status === 200 && r.body.avatar === "", `and it can be taken down (${r.status})`);

// --- answers, pins, reactions ------------------------------------------------------
r = await call(bob, "POST", M, { body: "answering **you**", replyTo: hello.id });
expect(r.status === 201 && r.body.replyTo?.id === hello.id && r.body.replyTo?.body === "hello", `an answer quotes what it answers (${r.status})`);
const answer = r.body;
r = await call(bob, "POST", M, { body: "to nothing", replyTo: 999999999 });
expect(r.status === 400, `an answer to a message of another room is refused (${r.status})`);
r = await call(bob, "POST", `${M}/${hello.id}/pin`, { pinned: true });
expect(r.status === 403, `a guest pins nothing (${r.status})`);
r = await call(ada, "POST", `${M}/${hello.id}/pin`, { pinned: true });
expect(r.status === 200 && r.body.pinned === true, `a member pins (${r.status})`);
r = await call(bob, "GET", `${W}/channels/${general.id}/pins`);
expect(r.body.messages.length === 1 && r.body.messages[0].id === hello.id, `the room lists its pins (${r.body.messages?.length})`);
await call(ada, "POST", `${M}/${hello.id}/pin`, { pinned: false });
r = await call(bob, "GET", `${W}/channels/${general.id}/pins`);
expect(r.body.messages.length === 0, "unpinned, it is off the list");
await call(ada, "DELETE", `${M}/${hello.id}`);
r = await call(bob, "GET", `${M}/${answer.id}/thread`);
expect(r.body.answers?.find((m: any) => m.id === answer.id)?.replyTo === null && r.body.root.deleted === true && r.body.root.body === "", "an answer outlives what it answered, without the quote, under what is left of it");
for (const emoji of ["🎉", "👍🏽", "🏳️‍🌈", "❤️", "🫶", "☕"]) {
  r = await call(bob, "POST", `${M}/${answer.id}/reactions`, { emoji });
  expect(r.status === 200, `${emoji} is a reaction (${r.status})`);
}
for (const emoji of ["ok", "<i>", "a🎉", " ", "🎉".repeat(20)]) {
  r = await call(bob, "POST", `${M}/${answer.id}/reactions`, { emoji });
  expect(r.status === 400, `${JSON.stringify(emoji).slice(0, 12)} is not (${r.status})`);
}

// --- the workspace's name ---------------------------------------------------------------
r = await call(bob, "PATCH", W, { name: "Mine now" });
expect(r.status === 403, `a guest renames nothing (${r.status})`);
r = await call(ada, "PATCH", W, { name: "Faces & Names" });
expect(r.status === 200 && (await call(bob, "GET", W)).body.workspace.name === "Faces & Names", `its owner does (${r.status})`);

// --- the password, and every other browser -------------------------------------------------
const laptop: Client = { cookies: new Map(), id: ada.id, username: ada.username };
await call(laptop, "GET", "/login"); // a rendered page mints the csrf cookie; the landing is served from the shared cache and mints none
r = await call(laptop, "POST", "/api/login", { username: ada.username, password });
expect(r.status === 200, `ada signs in on a second browser (${r.status})`);
r = await call(ada, "POST", "/api/profile/password", { current: "not it", next: "a brand new password" });
expect(r.status === 403 && r.body.field === "current", `the wrong current password changes nothing (${r.status})`);
r = await call(ada, "POST", "/api/profile/password", { current: password, next: "short" });
expect(r.status === 400, `a short new one neither (${r.status})`);
r = await call(ada, "POST", "/api/profile/password", { current: password, next: "a brand new password" });
expect(r.status === 200, `the right one changes it (${r.status})`);
r = await call(ada, "GET", "/api/me");
expect(r.status === 200, `the browser that changed it stays signed in (${r.status})`);
r = await call(laptop, "GET", "/api/me");
expect(r.status === 401, `the other browser is signed out (${r.status})`);
r = await call(laptop, "GET", "/app");
expect(r.status === 303, `on pages too (${r.status})`);
r = await call(laptop, "POST", "/api/login", { username: ada.username, password });
expect(r.status === 401, `the old password opens nothing (${r.status})`);
r = await call(laptop, "POST", "/api/login", { username: ada.username, password: "a brand new password" });
expect(r.status === 200, `the new one does (${r.status})`);
r = await call(ada, "POST", "/api/profile/sessions/revoke");
r = await call(laptop, "GET", "/api/me");
expect(r.status === 401, `"sign the others out" does (${r.status})`);
r = await call(ada, "GET", "/api/me");
expect(r.status === 200, `and keeps this one (${r.status})`);

// --- gifs, through this server only ----------------------------------------------------------
r = await call(ada, "GET", "/api/gifs?q=cat");
if (r.body?.enabled) {
  expect(r.body.gifs.length === 1 && r.body.gifs[0].preview === "/api/gifs/abc123XYZ/preview", `a search returns this app's own urls, and drops an id that is not one (${r.body.gifs?.length})`);
  expect(asked.some((a) => a.startsWith("/v1/gifs/search") && a.includes("q=cat") && a.includes("api_key=")), "the server asked the service, with its key");
  r = await call(ada, "GET", "/api/gifs/abc123XYZ/full");
  expect(r.status === 200 && r.headers.get("content-type") === "image/gif" && r.bytes.length === gif.length, `a gif comes back through the app (${r.status})`);
  r = await call(ada, "GET", "/api/gifs/html0001/full");
  expect(r.status === 502, `what is not a gif is not passed on, whatever it calls itself (${r.status})`);
  r = await call(ada, "GET", "/api/gifs/abc123XYZ/original");
  expect(r.status === 404, `only the two sizes exist (${r.status})`);
  r = await call(ada, "GET", "/api/gifs/..%2F..%2Fsecret/full");
  expect(r.status === 404 || r.status === 400, `an id is letters and digits (${r.status})`);
  r = await call({ cookies: new Map(), id: 0, username: "" }, "GET", "/api/gifs?q=cat");
  expect(r.status === 401, `signed out, no search (${r.status})`);
  form = new FormData();
  form.append("file", new File([gif], "cat.gif", { type: "image/gif" }));
  const up = await call(ada, "POST", `${W}/channels/${general.id}/attachments`, form);
  r = await call(ada, "POST", M, { body: "", attachments: [up.body.id] });
  expect(r.status === 201 && r.body.attachments[0].mime === "image/gif", `and a picked gif is sent as a file of this app's (${r.status})`);
} else {
  console.log("skip gifs: the app was started without a GIPHY_API_KEY");
  expect(r.status === 200 && r.body.gifs.length === 0, "without a key, search is off and says so");
}

stub.stop(true);
console.log(failures.length ? `\n${failures.length} failed` : "\nall held");
process.exit(failures.length ? 1 : 0);
