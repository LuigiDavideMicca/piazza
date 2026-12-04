// everything a workspace does past its first message, checked against a
// running piazza:  bun probes/square.ts http://localhost:5100
// invites and roles, what a guest may see, direct conversations, unread and
// mentions, edits, reactions, files on messages, search, presence, and the
// two topics that keep the frame of a page current
const base = process.argv[2] ?? "http://localhost:3000";
const origin = new URL(base).origin;
const run = Date.now().toString(36);

type Client = { cookies: Map<string, string>; name: string; id: number; username: string };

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
  const text = await res.text();
  let parsed: any = text;
  try {
    parsed = JSON.parse(text);
  } catch {}
  return { status: res.status, location: res.headers.get("location"), body: parsed };
}

async function user(name: string): Promise<Client> {
  const c: Client = { cookies: new Map(), name, id: 0, username: `${name}${run}` };
  await call(c, "GET", "/login"); // a rendered page mints the csrf cookie; the landing is served from the shared cache and mints none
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

function socket(c: Client, topic: string) {
  const url = `${base.replace(/^http/, "ws")}/ws?topics=${encodeURIComponent(topic)}`;
  const ws = new WebSocket(url, { headers: { cookie: cookieHeader(c), origin } } as never);
  const events: { topic: string; event: string; data: any }[] = [];
  const closed = new Promise<number>((resolve) => ws.addEventListener("close", (e) => resolve(e.code)));
  const opened = new Promise<boolean>((resolve) => {
    ws.addEventListener("open", () => resolve(true));
    ws.addEventListener("close", () => resolve(false));
  });
  ws.addEventListener("message", (e) => events.push(JSON.parse(String(e.data))));
  const heard = (event: string) => events.filter((e) => e.event === event);
  return { ws, events, closed, opened, heard };
}

const failures: string[] = [];
const expect = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
};
const settle = () => Bun.sleep(400);

const owner = await user("olga");
const member = await user("marco");
const guest = await user("gina");
const stranger = await user("sam");
const slug = `sq-${run}`;
const W = `/api/w/${slug}`;

await call(owner, "POST", "/api/workspaces", { slug, name: "The Square" });

// --- invites ---------------------------------------------------------------
let r = await call(owner, "POST", `${W}/invites`, { role: "member" });
expect(r.status === 201 && r.body.token?.length === 48, `an owner writes an invite (${r.status})`);
const memberInvite = r.body.token;
r = await call(owner, "POST", `${W}/invites`, { role: "owner" });
expect(r.status === 400, `nobody is invited as an owner (${r.status})`);
r = await call(stranger, "GET", `/api/invites/${memberInvite}`);
expect(r.status === 200 && r.body.workspace === "The Square" && r.body.role === "member", `the link says what it opens (${r.status})`);
r = await call(member, "POST", `/api/invites/${memberInvite}/accept`);
expect(r.status === 200 && r.body.role === "member", `the invited person joins as a member (${r.status})`);
r = await call(stranger, "POST", `/api/invites/${memberInvite}/accept`);
expect(r.status === 404, `a used link opens nothing (${r.status})`);
r = await call(member, "POST", `${W}/invites`, { role: "guest" });
expect(r.status === 403, `a member cannot invite (${r.status})`);
const guestInvite = (await call(owner, "POST", `${W}/invites`, { role: "guest" })).body.token;
await call(guest, "POST", `/api/invites/${guestInvite}/accept`);
const revoked = (await call(owner, "POST", `${W}/invites`, { role: "member" })).body.token;
await call(owner, "DELETE", `${W}/invites/${revoked}`);
r = await call(stranger, "POST", `/api/invites/${revoked}/accept`);
expect(r.status === 404, `a revoked link opens nothing (${r.status})`);

// --- what each role sees -----------------------------------------------------
let view = (await call(owner, "GET", W)).body;
const general = view.channels.find((c: any) => c.slug === "general");
expect(view.members.length === 3 && !!general, `the owner sees three people and #general (${view.members?.length})`);
view = (await call(guest, "GET", W)).body;
expect(view.channels.length === 0 && view.members.length === 1, `a guest starts with no room and nobody (${view.channels?.length} rooms, ${view.members?.length} people)`);
r = await call(guest, "GET", `${W}/channels/${general.id}/messages`);
expect(r.status === 404, `a guest cannot read a public channel they were not added to (${r.status})`);
r = await call(member, "POST", `${W}/channels`, { slug: "board", kind: "private" });
expect(r.status === 403, `a member cannot open a private channel (${r.status})`);
const board = (await call(owner, "POST", `${W}/channels`, { slug: "board", kind: "private", topic: "numbers" })).body;
r = await call(member, "GET", `${W}/channels/${board.id}`);
expect(r.status === 404, `a private channel does not exist for who is not in it (${r.status})`);
r = await call(owner, "POST", `${W}/channels/${general.id}/members`, { userId: guest.id });
expect(r.status === 200, `an admin adds the guest to #general (${r.status})`);
view = (await call(guest, "GET", W)).body;
expect(view.channels.length === 1 && view.members.length === 3, `the guest now has one room, and sees who reads it (${view.channels?.length} rooms, ${view.members?.length} people)`);
r = await call(guest, "POST", `${W}/dms`, { userId: owner.id });
expect(r.status === 403, `a guest cannot open a direct conversation (${r.status})`);

// --- one workspace's role is not another's ------------------------------------
const other = `ot-${run}`;
await call(stranger, "POST", "/api/workspaces", { slug: other, name: "Elsewhere" });
const elsewhere = (await call(stranger, "GET", `/api/w/${other}`)).body.channels[0];
const strangerInvite = (await call(stranger, "POST", `/api/w/${other}/invites`, { role: "guest" })).body.token;
await call(owner, "POST", `/api/invites/${strangerInvite}/accept`);
r = await call(owner, "GET", `${W}/channels/${elsewhere.id}/messages`);
expect(r.status === 404, `an owner here, a guest there: the channel there is not read through here (${r.status})`);

// --- realtime frames -----------------------------------------------------------
const memberUser = socket(member, `user:${member.id}`);
const memberSpace = socket(member, `workspace:${view.workspace.id}`);
expect((await memberUser.opened) && (await memberSpace.opened), "a member holds their own topic and the workspace's");
const spy = socket(stranger, `user:${member.id}`);
expect((await Promise.race([spy.closed, Bun.sleep(4000).then(() => 0)])) === 4403, "nobody else holds user:<id>");
const outsider = socket(stranger, `workspace:${view.workspace.id}`);
expect((await Promise.race([outsider.closed, Bun.sleep(4000).then(() => 0)])) === 4403, "a non-member does not hold the workspace's topic");

// --- messages: mentions, unread, edit, react, delete -----------------------------
const M = `${W}/channels/${general.id}/messages`;
r = await call(owner, "POST", M, { body: `ciao @${member.username}. and @${stranger.username}` });
expect(r.status === 201 && r.body.attachments.length === 0, `the owner posts (${r.status})`);
const first = r.body;
await settle();
const activity = memberUser.heard("activity")[0];
expect(activity?.data.channelId === general.id && activity?.data.mention === true, `the mentioned member hears it on their own topic, as a mention (${JSON.stringify(activity?.data)})`);
view = (await call(member, "GET", W)).body;
let mine = view.channels.find((c: any) => c.id === general.id);
expect(mine.unread === 1 && mine.mentions === 1, `one unread, one mention for the member (${mine.unread}/${mine.mentions})`);
view = (await call(owner, "GET", W)).body;
expect(view.channels.find((c: any) => c.id === general.id).unread === 0, "the author has nothing unread");
r = await call(member, "POST", `${W}/channels/${general.id}/read`);
await settle();
expect(r.status === 200 && memberUser.heard("read").length === 1, "marking read reaches the member's other tabs");
mine = (await call(member, "GET", W)).body.channels.find((c: any) => c.id === general.id);
expect(mine.unread === 0 && mine.mentions === 0, `and the count is gone (${mine.unread}/${mine.mentions})`);

const room = socket(member, `channel:${general.id}`);
await room.opened;
r = await call(member, "PATCH", `${M}/${first.id}`, { body: "rewritten by somebody else" });
expect(r.status === 403, `nobody edits another person's message (${r.status})`);
r = await call(owner, "PATCH", `${M}/${first.id}`, { body: "ciao a tutti" });
expect(r.status === 200 && r.body.editedAt && r.body.body === "ciao a tutti", `its author edits it (${r.status})`);
r = await call(member, "POST", `${M}/${first.id}/reactions`, { emoji: "🍷" });
expect(r.status === 200 && r.body.reactions[0]?.userIds[0] === member.id, `a reaction goes on (${r.status})`);
r = await call(member, "POST", `${M}/${first.id}/reactions`, { emoji: "<script>" });
expect(r.status === 400, `a reaction is an emoji, not markup (${r.status})`);
r = await call(member, "POST", `${M}/${first.id}/reactions`, { emoji: "🍷" });
expect(r.status === 200 && r.body.reactions.length === 0, "the same click takes it off");
await call(member, "POST", `${W}/channels/${general.id}/typing`);
await settle();
expect(room.heard("message-edited").length === 1 && room.heard("message-reactions").length === 2, "the room hears the edit and both reactions");
expect(room.heard("typing")[0]?.data.displayName === "marco", "typing carries the name from the session");

// --- files on messages -------------------------------------------------------------
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const upload = async (c: Client, channel: number) => {
  const form = new FormData();
  form.append("file", new File([png], "piazza.png", { type: "image/png" }));
  return call(c, "POST", `${W}/channels/${channel}/attachments`, form);
};
const file = (await upload(owner, general.id)).body;
r = await call(member, "POST", M, { body: "mine now", attachments: [file.id] });
expect(r.status === 400, `somebody else's upload cannot be attached (${r.status})`);
r = await call(owner, "POST", M, { body: "", attachments: [file.id] });
expect(r.status === 201 && r.body.attachments[0]?.id === file.id, `a message can be only a file (${r.status})`);
const withFile = r.body;
r = await call(owner, "POST", M, { body: "again", attachments: [file.id] });
expect(r.status === 400, `a file rides one message (${r.status})`);
const loose = (await upload(owner, general.id)).body;
r = await call(member, "DELETE", `/api/attachments/${loose.id}`);
expect(r.status === 404, `only the uploader discards an unsent file (${r.status})`);
r = await call(owner, "DELETE", `/api/attachments/${loose.id}`);
expect(r.status === 200, `the uploader does (${r.status})`);
r = await call(guest, "DELETE", `${M}/${withFile.id}`);
expect(r.status === 403, `a guest cannot delete another's message (${r.status})`);
r = await call(owner, "DELETE", `${M}/${withFile.id}`);
expect(r.status === 200, `its author deletes it (${r.status})`);
r = await call(owner, "GET", file.url);
expect(r.status === 404, `and the file goes with it (${r.status})`);
await settle();
expect(room.heard("message-deleted")[0]?.data.id === withFile.id, "the room hears the deletion");

// --- history, and the tab that slept -----------------------------------------------
for (let i = 0; i < 5; i++) await call(owner, "POST", M, { body: `line ${i}` });
r = await call(member, "GET", `${M}?limit=3`);
expect(r.body.messages.length === 3 && r.body.hasMore === true && r.body.messages[2].body === "line 4", "the newest page, oldest first, and more behind it");
const oldest = r.body.messages[0].id;
r = await call(member, "GET", `${M}?limit=50&before=${oldest}`);
expect(r.body.hasMore === false && r.body.messages.at(-1).body === "line 1", "the page before it reaches the start");
r = await call(member, "GET", `${M}?after=${oldest}`);
expect(r.body.messages.length === 2, `after=<id> is what was missed (${r.body.messages?.length})`);

// --- direct conversations --------------------------------------------------------------
r = await call(member, "POST", `${W}/dms`, { userId: owner.id });
expect(r.status === 200 && r.body.kind === "dm" && r.body.peerId === owner.id, `a member opens a conversation with the owner (${r.status})`);
const dm = r.body;
r = await call(owner, "POST", `${W}/dms`, { userId: member.id });
expect(r.body.id === dm.id, "and the owner finds the same one");
await call(member, "POST", `${W}/channels/${dm.id}/messages`, { body: "between us: zafferano" });
r = await call(guest, "GET", `${W}/channels/${dm.id}/messages`);
expect(r.status === 404, `nobody else reads it (${r.status})`);
r = await call(owner, "DELETE", `${W}/channels/${dm.id}/messages/${(await call(member, "GET", `${W}/channels/${dm.id}/messages`)).body.messages[0].id}`);
expect(r.status === 403, `not even an owner deletes the other side of a conversation (${r.status})`);

// --- search reads what the searcher may read ---------------------------------------------
await call(owner, "POST", `${W}/channels/${board.id}/messages`, { body: "the zafferano budget is 100%_real" });
r = await call(owner, "GET", `${W}/search?q=zafferano`);
expect(r.body.hits.length === 2, `the owner finds the board's message and their dm (${r.body.hits?.length})`);
r = await call(member, "GET", `${W}/search?q=zafferano`);
expect(r.body.hits.length === 1 && r.body.hits[0].channelKind === "dm", `the member finds only the dm (${r.body.hits?.length})`);
r = await call(guest, "GET", `${W}/search?q=zafferano`);
expect(r.body.hits.length === 0, `the guest finds nothing (${r.body.hits?.length})`);
r = await call(owner, "GET", `${W}/search?q=${encodeURIComponent("100%_r")}`);
expect(r.body.hits.length === 1, `a percent sign is a percent sign (${r.body.hits?.length})`);
r = await call(owner, "GET", `${W}/search?q=${encodeURIComponent("%%")}`);
expect(r.body.hits.length === 0, `and not a wildcard (${r.body.hits?.length})`);

// --- presence --------------------------------------------------------------------------------
r = await call(owner, "POST", `${W}/presence`);
expect(r.status === 200 && r.body.online.includes(owner.id), "a heartbeat puts the owner in the square");
await settle();
expect(memberSpace.heard("presence").at(-1)?.data.online.includes(owner.id), "and the workspace hears who arrived");

// --- roles and the door ------------------------------------------------------------------------
r = await call(owner, "POST", `${W}/members/role`, { username: owner.username, role: "member" });
expect(r.status === 409, `the last owner cannot step down (${r.status})`);
r = await call(owner, "DELETE", `${W}/members/${owner.id}`);
expect(r.status === 409, `nor leave (${r.status})`);
r = await call(member, "DELETE", `${W}/members/${guest.id}`);
expect(r.status === 403, `a member removes nobody (${r.status})`);
r = await call(owner, "PATCH", `${W}/channels/${general.id}`, { archived: true });
expect(r.status === 200 && r.body.archived === true, `an admin archives a channel (${r.status})`);
r = await call(member, "POST", M, { body: "too late" });
expect(r.status === 403, `an archived channel takes no message (${r.status})`);
await call(owner, "PATCH", `${W}/channels/${general.id}`, { archived: false });
r = await call(member, "GET", M);
expect(r.status === 200, `a member who posted in #general reads it (${r.status})`);
await call(owner, "POST", `${W}/members/role`, { username: member.username, role: "guest" });
r = await call(member, "GET", M);
expect(r.status === 404, `made a guest, they lose the public rooms nobody let them into (${r.status})`);
r = await call(member, "GET", `${W}/channels/${dm.id}/messages`);
expect(r.status === 200, `and keep the conversation they were in (${r.status})`);
r = await call(owner, "GET", `${W}/channels/${general.id}`);
expect(r.body.members.length === 1 && r.body.members[0].id === guest.id, `a public room lists the guests let in, not everyone who read it (${r.body.members?.length})`);
await call(owner, "POST", `${W}/members/role`, { username: member.username, role: "member" });
await call(owner, "POST", `${W}/channels/${board.id}/members`, { userId: member.id });
r = await call(owner, "DELETE", `${W}/members/${member.id}`);
await settle();
expect(r.status === 200 && memberUser.heard("changed").length > 0, `the owner removes the member, who is told (${r.status})`);
r = await call(member, "GET", W);
expect(r.status === 404, `removed is out (${r.status})`);
const again = (await call(owner, "POST", `${W}/invites`, { role: "member" })).body.token;
await call(member, "POST", `/api/invites/${again}/accept`);
r = await call(member, "GET", `${W}/channels/${board.id}`);
expect(r.status === 404, `invited back, the private room they were once in stays shut (${r.status})`);

for (const s of [memberUser, memberSpace, room]) s.ws.close();
console.log(failures.length ? `\n${failures.length} failed` : "\nall held");
process.exit(failures.length ? 1 : 0);
