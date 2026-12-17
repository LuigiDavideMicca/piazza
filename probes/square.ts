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
  // a busy room's messages come a few at a time ("messages", api/fanout.go):
  // heard one by one, as a page takes them
  ws.addEventListener("message", (e) => {
    const f = JSON.parse(String(e.data));
    if (f.event === "messages") for (const m of f.data.messages) events.push({ topic: f.topic, event: "message", data: m });
    else events.push(f);
  });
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

// --- landing on a message that is not on the newest page ----------------------------------
const lines = (await call(member, "GET", `${M}?limit=5`)).body.messages;
const bodies = (page: any) => page.messages.map((m: any) => m.body).join(",");
r = await call(member, "GET", `${M}?around=${lines[2].id}&limit=2`);
expect(bodies(r.body) === "line 2,line 3" && r.body.hasMore === true && r.body.hasNewer === true, `around=<id> is the message and what follows, with more on both sides (${bodies(r.body)})`);
r = await call(member, "GET", `${M}?around=${lines[2].id}&limit=4`);
expect(bodies(r.body) === "line 1,line 2,line 3,line 4" && r.body.hasMore === true && r.body.hasNewer === false, `a wider page reaches the end of the room and says so (${bodies(r.body)})`);
r = await call(member, "GET", `${M}?around=${lines[0].id}&limit=200`);
expect(r.body.hasNewer === false && r.body.messages.at(-1).body === "line 4" && r.body.messages.some((m: any) => m.id === lines[0].id), "and a page wide enough is the whole room");
r = await call(member, "GET", `${M}?around=${withFile.id}&limit=4`);
expect(r.status === 200 && r.body.messages.length > 0 && !r.body.messages.some((m: any) => m.id === withFile.id), `around a message that was deleted, its neighbours and not itself (${r.status})`);
r = await call(member, "GET", `${M}?after=${lines[0].id}&limit=2`);
expect(bodies(r.body) === "line 1,line 2" && r.body.hasNewer === true, `after=<id> says when there is more after its page (${bodies(r.body)})`);
r = await call(member, "GET", `${M}?after=${lines[2].id}&limit=2`);
expect(bodies(r.body) === "line 3,line 4" && r.body.hasNewer === false, "and when there is not");
r = await call(member, "GET", `${M}?around=${lines[2].id}&before=${lines[4].id}`);
expect(r.status === 400, `around and before together are refused (${r.status})`);
r = await call(member, "GET", `${M}?around=nothing`);
expect(r.status === 400, `and so is an id that is not one (${r.status})`);
r = await call(stranger, "GET", `${M}?around=${lines[2].id}`);
expect(r.status === 404, `a stranger lands nowhere (${r.status})`);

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

// --- search comes a page at a time ---------------------------------------------------------
// newest first, which is asked for since the best match became the order of a search: probes/find.ts pages that one
for (let i = 0; i < 45; i++) await call(owner, "POST", `${W}/channels/${board.id}/messages`, { body: `risotto ${i}` });
r = await call(owner, "GET", `${W}/search?q=risotto+sort:new`);
const firstPage: number[] = r.body.hits.map((h: { message: { id: number } }) => h.message.id);
expect(firstPage.length === 40 && r.body.hasMore === true, `forty at a time, and it says there are more (${firstPage.length}, ${r.body.hasMore})`);
expect(r.body.hits[0].message.body === "risotto 44", `newest first (${r.body.hits[0]?.message.body})`);
r = await call(owner, "GET", `${W}/search?q=risotto+sort:new&before=${firstPage[39]}`);
const secondPage: number[] = r.body.hits.map((h: { message: { id: number } }) => h.message.id);
expect(secondPage.length === 5 && r.body.hasMore === false, `the next page holds the rest and says it is the last (${secondPage.length}, ${r.body.hasMore})`);
expect(secondPage.every((id) => id < firstPage[39]) && r.body.hits[4].message.body === "risotto 0", "older than the page before, down to the first");
r = await call(member, "GET", `${W}/search?q=risotto+sort:new&before=${firstPage[39]}`);
expect(r.body.hits.length === 0, `paging does not walk past what the searcher may read (${r.body.hits?.length})`);
r = await call(owner, "GET", `${W}/search?q=risotto+sort:new&before=soon`);
expect(r.status === 400, `a page that is not an id is refused (${r.status})`);

// --- calling the room ---------------------------------------------------------------------
const mentionsOf = async (c: Client, channel: number) => (await call(c, "GET", W)).body.channels.find((x: { id: number }) => x.id === channel)?.mentions ?? 0;
let was = await mentionsOf(member, general.id);
await call(owner, "POST", `${W}/channels/${general.id}/messages`, { body: "@channel the kitchen is closed tomorrow" });
expect((await mentionsOf(member, general.id)) === was + 1, "@channel is a mention for everybody who reads the room");
was = await mentionsOf(member, general.id);
const guestWas = await mentionsOf(owner, general.id);
await call(guest, "POST", `${W}/channels/${general.id}/messages`, { body: "@channel look at me" });
expect((await mentionsOf(member, general.id)) === was && (await mentionsOf(owner, general.id)) === guestWas, "a guest calls nobody");
await call(member, "POST", `${W}/presence`);
const ownerWas = await mentionsOf(owner, general.id);
was = await mentionsOf(member, general.id);
await call(guest, "POST", `${W}/channels/${general.id}/read`);
await call(owner, "POST", `${W}/channels/${general.id}/messages`, { body: "@here lunch?" });
expect((await mentionsOf(member, general.id)) === was + 1, "@here is a mention for whoever is around");
expect((await mentionsOf(owner, general.id)) === ownerWas, "and not for whoever said it");

// --- a room is archived, and only then deleted --------------------------------------------
const doomed = (await call(owner, "POST", `${W}/channels`, { slug: "doomed", name: "doomed", kind: "public" })).body;
await call(owner, "POST", `${W}/channels/${doomed.id}/messages`, { body: "said in a room that will go" });
r = await call(owner, "DELETE", `${W}/channels/${doomed.id}`);
expect(r.status === 409, `a room that is open is not deleted (${r.status})`);
await call(owner, "PATCH", `${W}/channels/${doomed.id}`, { archived: true });
r = await call(member, "DELETE", `${W}/channels/${doomed.id}`);
expect(r.status === 403, `a member deletes no room (${r.status})`);
r = await call(owner, "DELETE", `${W}/channels/${doomed.id}`);
expect(r.status === 200, `an archived room is deleted by an owner (${r.status})`);
r = await call(owner, "GET", `${W}/channels/${doomed.id}/messages`);
expect(r.status === 404, `and what was said in it is gone (${r.status})`);
r = await call(owner, "GET", `${W}/search?q=${encodeURIComponent("room that will go")}`);
expect(r.body.hits.length === 0, "from search too");
expect(!(await call(owner, "GET", W)).body.channels.some((x: { id: number }) => x.id === doomed.id), "and the room is off everybody's list");

// --- a thread is a message and the answers under it, one level deep -----------------------
const say = async (body: string, replyTo?: number) => (await call(owner, "POST", `${W}/channels/${board.id}/messages`, { body, replyTo })).body.id as number;
const root = await say("where do we eat");
const a1 = await say("the usual place", root);
const a2 = await say("it is closed on mondays", a1);
const b1 = await say("or mine", root);
await say("unrelated, about the budget");
const T = (id: number) => `${W}/channels/${board.id}/messages/${id}/thread`;
const ids = (list: { id: number }[]) => JSON.stringify(list.map((m) => m.id));
r = await call(owner, "GET", T(a2));
expect(r.status === 200 && r.body.root.id === root, "asked of an answer to an answer, the thread starts where the talk started");
expect(ids(r.body.answers) === JSON.stringify([a1, a2, b1]), "and holds every answer, in the order they were said");
expect(r.body.root.answers === 3 && r.body.answers.every((m: { answers: number; threadRoot: number }) => m.answers === 0 && m.threadRoot === root), "the message it hangs under counts them all: an answer to an answer is one more answer");
r = await call(owner, "GET", `${W}/channels/${board.id}/messages`);
expect(r.body.messages.find((m: { id: number }) => m.id === root)?.answers === 3, "the room's page carries the count too");
expect(!r.body.messages.some((m: { id: number }) => [a1, a2, b1].includes(m.id)), "and not the answers: they are read in the thread");
r = await call(member, "GET", T(root));
expect(r.status === 404 || r.status === 403, "a room somebody cannot read has no threads for them");
r = await call(owner, "GET", `${W}/channels/${general.id}/messages/${root}/thread`);
expect(r.status === 404, "and a message is not found through another room");
await call(owner, "DELETE", `${W}/channels/${board.id}/messages/${a1}`);
r = await call(owner, "GET", T(a2));
expect(r.body.root.id === root && ids(r.body.answers) === JSON.stringify([a2, b1]), "a deleted answer leaves the thread, and what answered it stays in it");
r = await call(owner, "GET", T(a1));
expect(r.status === 404, `and is nowhere to ask a thread of (${r.status})`);
r = await call(owner, "GET", T(root));
expect(r.body.root.answers === 2, "nor counted under what it answered");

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
r = await call(member, "POST", `${M}/${first.id}/reactions`, { emoji: "🍷" });
expect(r.status === 403 && (await call(member, "GET", M)).body.messages.find((m: any) => m.id === first.id).reactions.length === 0, `nor a reaction (${r.status})`);
r = await call(member, "POST", `${W}/channels/${general.id}/typing`);
expect(r.status === 403, `and nobody is writing in it (${r.status})`);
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

// --- an admin's reach stops below their own rank ---------------------------------------------
const role = (by: Client, who: Client, to: string) => call(by, "POST", `${W}/members/role`, { username: who.username, role: to });
const walkIn = async (who: Client, by = owner) =>
  call(who, "POST", `/api/invites/${(await call(by, "POST", `${W}/invites`, { role: "member" })).body.token}/accept`);
const alba = await user("alba");
const bruno = await user("bruno");
const nino = await user("nino");
for (const who of [alba, bruno, nino]) await walkIn(who);
await role(owner, alba, "admin");
await role(owner, bruno, "admin");
const roleOf = async (who: Client) => (await call(owner, "GET", W)).body.members.find((m: any) => m.id === who.id)?.role;
r = await role(alba, bruno, "member");
expect(r.status === 403 && (await roleOf(bruno)) === "admin", `an admin does not demote another admin (${r.status})`);
r = await role(alba, bruno, "guest");
expect(r.status === 403 && (await roleOf(bruno)) === "admin", `not to a guest either (${r.status})`);
r = await call(alba, "DELETE", `${W}/members/${bruno.id}`);
expect(r.status === 403 && (await roleOf(bruno)) === "admin", `nor show them the door (${r.status})`);
r = await role(alba, nino, "admin");
expect(r.status === 403 && (await roleOf(nino)) === "member", `an admin names no admin (${r.status})`);
r = await role(alba, nino, "owner");
expect(r.status === 403 && (await roleOf(nino)) === "member", `and no owner (${r.status})`);
r = await role(alba, owner, "member");
expect(r.status === 403 && (await roleOf(owner)) === "owner", `an admin does not touch the owner (${r.status})`);
r = await role(alba, nino, "guest");
expect(r.status === 200 && (await roleOf(nino)) === "guest", `an admin makes a member a guest (${r.status})`);
r = await role(alba, nino, "member");
expect(r.status === 200 && (await roleOf(nino)) === "member", `and a member again (${r.status})`);
r = await role(alba, alba, "member");
expect(r.status === 200 && (await roleOf(alba)) === "member", `an admin steps down on their own (${r.status})`);
r = await role(owner, bruno, "member");
expect(r.status === 200 && (await roleOf(bruno)) === "member", `the owner demotes an admin (${r.status})`);

// --- two owners leaving at once: one of them stays ---------------------------------------------
// each alone would be allowed; together they would leave the workspace to nobody
let keeper = owner;
let rival = bruno;
let held = 0;
for (; held < 12; held++) {
  await role(keeper, rival, "owner");
  const stepDown = held % 2 === 0;
  const leave = (who: Client) => (stepDown ? role(who, who, "member") : call(who, "DELETE", `${W}/members/${who.id}`));
  const [a, b] = await Promise.all([leave(keeper), leave(rival)]);
  const owning = (await call(nino, "GET", W)).body.members.filter((m: any) => m.role === "owner").length;
  if (owning !== 1 || [a.status, b.status].sort().join() !== "200,409") break;
  if (a.status === 200) [keeper, rival] = [rival, keeper];
  if (!stepDown) await walkIn(rival, keeper);
}
expect(held === 12, `twelve times over, two owners leave at once, and each time one is refused (${held} held)`);

// --- a role is what it is now, not what it was when the request arrived -------------------------
// demoted while their own requests are in flight, an owner does not write themselves back
let stayedDown = 0;
for (; stayedDown < 10; stayedDown++) {
  await role(keeper, rival, "owner");
  const [down] = await Promise.all([role(keeper, rival, "member"), ...Array.from({ length: 8 }, () => role(rival, rival, "owner"))]);
  if (down.status !== 200 || (await roleOf(rival)) !== "member") break;
}
expect(stayedDown === 10, `ten times over, an owner demoted mid-request stays demoted (${stayedDown} held)`);

// --- an invite for an admin is an owner's, start to finish ---------------------------------------
await role(keeper, alba, "admin");
await role(keeper, rival, "owner");
const adminInvite = (await call(rival, "POST", `${W}/invites`, { role: "admin" })).body;
const adminLink = adminInvite.token;
r = await call(alba, "GET", `${W}/invites`);
expect(r.status === 200 && !r.body.invites.some((i: any) => i.role === "admin"), `an admin is not shown an owner's invite for an admin (${r.status})`);
r = await call(keeper, "GET", `${W}/invites`);
// since 0.6 the list holds an invite by its number: the secret is shown once, to its writer
expect(r.body.invites.some((i: any) => i.id === adminInvite.id && !i.token), "an owner is, and without its secret");
const newcomer = await user("nora");
r = await call(newcomer, "GET", `/api/invites/${adminLink}`);
expect(r.status === 200 && r.body.role === "admin", `while its writer owns the workspace, the invite stands (${r.status})`);
await role(keeper, rival, "member");
r = await call(newcomer, "GET", `/api/invites/${adminLink}`);
expect(r.status === 404, `its writer demoted, it reads as gone (${r.status})`);
r = await call(newcomer, "POST", `/api/invites/${adminLink}/accept`);
expect(r.status === 404 && (await roleOf(newcomer)) === undefined, `and makes nobody an admin (${r.status})`);
r = await call(keeper, "GET", `${W}/invites`);
expect(!r.body.invites.some((i: any) => i.id === adminInvite.id), "nor is it listed as waiting");

// --- an owner demoted while closing the workspace closes nothing -------------------------------
// a workspace a round: when the closing arrives first it is an owner's, and the workspace goes
let kept = 0;
for (; kept < 12; kept++) {
  const place = `cl${kept}-${run}`;
  await call(keeper, "POST", "/api/workspaces", { slug: place, name: "Closing" });
  const link = (await call(keeper, "POST", `/api/w/${place}/invites`, { role: "member" })).body.token;
  await call(nino, "POST", `/api/invites/${link}/accept`);
  await call(keeper, "POST", `/api/w/${place}/members/role`, { username: nino.username, role: "owner" });
  const [down, closed] = await Promise.all([
    call(keeper, "POST", `/api/w/${place}/members/role`, { username: nino.username, role: "member" }),
    call(nino, "DELETE", `/api/w/${place}`, { confirm: place }),
  ]);
  const there = (await call(keeper, "GET", `/api/w/${place}`)).status === 200;
  if ((down.status === 200) !== there || (closed.status === 200) === there) break;
  if (there) await call(keeper, "DELETE", `/api/w/${place}`, { confirm: place });
}
expect(kept === 12, `twelve times over, a demotion and a closing race, and only an owner's closing closes (${kept} held)`);

for (const s of [memberUser, memberSpace, room]) s.ws.close();
console.log(failures.length ? `\n${failures.length} failed` : "\nall held");
process.exit(failures.length ? 1 : 0);
