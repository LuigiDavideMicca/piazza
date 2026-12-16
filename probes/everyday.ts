// The everyday things of 0.8, checked against a running piazza from outside:
//   bun probes/everyday.ts http://localhost:5100
//
// A workspace's own picture is a reaction in that workspace and in no other,
// and only while the workspace has it; taking one's reaction back works when
// the picture is gone. Every room read at once reads what one may read and
// opens nothing: not a room a guest was not let into, not a private room,
// not another workspace, and only for whoever is signed in, with the token's
// say. Somebody added to a conversation is in a new one, and reads nothing
// of the old. And a word typed without its accents is found with them, in
// the rooms the searcher may read and nowhere else.
import { base, call, cookieHeader, done, expect, settle, socket, user, workspace, type Client } from "./kit";

const olga = await user("olga"); // owner
const marco = await user("marco"); // member
const nina = await user("nina"); // member
const ada = await user("ada"); // member, added later
const gino = await user("gino"); // guest
const sam = await user("sam"); // of another workspace
const { W, general, slug } = await workspace("ev", "Everyday", olga, [[marco, "member"], [nina, "member"], [ada, "member"], [gino, "guest"]]);
const other = await workspace("ev2", "Elsewhere", sam);
const G = `${W}/channels/${general.id}`;
const say = async (c: Client, room: string, body: string) => (await call(c, "POST", `${room}/messages`, { body })).body;
const asToken = (token: string, method: string, path: string, body?: unknown) =>
  fetch(base + path, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(async (res) => ({ status: res.status, body: await res.json().catch(() => null) }));

const pixel = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="), (c) => c.charCodeAt(0));
const picture = (name: string) => {
  const form = new FormData();
  form.set("name", name);
  form.set("file", new File([pixel as BlobPart], "p.png", { type: "image/png" }));
  return form;
};

// --- 1. a workspace's own picture as a reaction ---------------------------------------
let r = await call(olga, "POST", `${W}/emoji`, picture("ourparrot"));
expect(r.status === 201, `the owner adds a picture (${r.status})`);
r = await call(sam, "POST", `${other.W}/emoji`, picture("samsown"));
expect(r.status === 201, `and so does the owner of another workspace (${r.status})`);
const hello = await say(olga, G, "hello everybody");
const M = `${G}/messages/${hello.id}`;
r = await call(marco, "POST", `${M}/reactions`, { emoji: ":ourparrot:" });
expect(r.status === 200 && r.body.reactions.some((x: any) => x.emoji === ":ourparrot:" && x.userIds.includes(marco.id)), `a member reacts with it (${r.status})`);
for (const emoji of [":samsown:", ":nosuchpicture:", ":ourparrot", "ourparrot", ":OURPARROT:", ":our parrot:", "::", `:${"x".repeat(40)}:`]) {
  r = await call(marco, "POST", `${M}/reactions`, { emoji });
  expect(r.status === 400, `${JSON.stringify(emoji).slice(0, 20)} is not one (${r.status})`);
}
r = await call(sam, "POST", `${M}/reactions`, { emoji: ":ourparrot:" });
expect(r.status === 404, `somebody of another workspace reacts to nothing here (${r.status})`);
const vault = (await call(olga, "POST", `${W}/channels`, { slug: "vault", name: "vault", kind: "private", topic: "" })).body;
const V = `${W}/channels/${vault.id}`;
const secret = await say(olga, V, "the vault's own words");
r = await call(gino, "POST", `${V}/messages/${secret.id}/reactions`, { emoji: ":ourparrot:" });
expect(r.status === 404, `a guest reacts to nothing in a room they were not let into (${r.status})`);
r = await call(olga, "DELETE", `${W}/emoji/ourparrot`);
expect(r.status === 200, `the picture is removed (${r.status})`);
r = await call(nina, "POST", `${M}/reactions`, { emoji: ":ourparrot:" });
expect(r.status === 400, `then nobody puts it on (${r.status})`);
r = await call(olga, "GET", `${G}/messages`);
const kept = (r.body.messages as any[]).find((m) => m.id === hello.id);
expect(kept?.reactions.some((x: any) => x.emoji === ":ourparrot:"), "what was put on stays, as its name");
r = await call(marco, "POST", `${M}/reactions`, { emoji: ":ourparrot:" });
expect(r.status === 200 && !r.body.reactions.some((x: any) => x.emoji === ":ourparrot:"), `and its person takes it back (${r.status})`);

// --- 2. every room read at once ---------------------------------------------------------
const news = (await call(olga, "POST", `${W}/channels`, { slug: "news", name: "news", kind: "public", topic: "" })).body;
for (let i = 0; i < 3; i++) {
  await say(olga, G, `general ${i}`);
  await say(olga, `${W}/channels/${news.id}`, `news ${i}`);
  await say(olga, V, `vault ${i}`);
  await say(sam, `${other.W}/channels/${other.general.id}`, `elsewhere ${i}`);
}
await call(olga, "POST", `${W}/channels/${general.id}/members`, { userId: gino.id });
await say(olga, G, "for the guest too");
const unread = async (c: Client, w = W) => Object.fromEntries(((await call(c, "GET", w)).body.channels as any[]).map((x) => [x.slug, x.unread]));
let before = await unread(marco);
expect(before.general > 0 && before.news > 0 && before.vault === undefined, `marco has unread rooms, and no vault (${JSON.stringify(before)})`);

const marcoEar = socket(marco, `user:${marco.id}`);
const ninaEar = socket(nina, `user:${nina.id}`);
await marcoEar.opened;
await ninaEar.opened;
const forged = await fetch(base + `${W}/read`, { method: "POST", headers: { origin: "https://elsewhere.example", cookie: cookieHeader(marco) } });
expect(forged.status === 403, `not from another site, nor without the form's token (${forged.status})`);
r = await call(sam, "POST", `${W}/read`);
expect(r.status === 404, `somebody of another workspace reads nothing here (${r.status})`);
r = await call(marco, "POST", `${W}/read`);
expect(r.status === 200 && r.body.rooms >= 2, `a member reads every room (${r.status}, ${JSON.stringify(r.body)})`);
await settle();
expect(marcoEar.heard("read-all").some((e) => e.data.workspace === slug), "their other tabs are told");
expect(ninaEar.heard("read-all").length === 0, "and nobody else is");
let after = await unread(marco);
expect(Object.values(after).every((n) => n === 0) && after.vault === undefined, `nothing is unread, and no private room was opened (${JSON.stringify(after)})`);
r = await call(marco, "GET", V);
expect(r.status === 404, `the vault is still closed to marco (${r.status})`);
expect((await unread(nina)).general > 0, "nina's rooms are as they were");

r = await call(gino, "POST", `${W}/read`);
expect(r.status === 200, `a guest reads what they were let into (${r.status})`);
r = await call(gino, "GET", `${W}/channels/${news.id}`);
expect(r.status === 404, `and is let into nothing more (${r.status})`);
expect((await unread(gino)).general === 0, "their room is read");

r = await call(sam, "POST", "/api/read");
expect(r.status === 200, `everywhere at once (${r.status})`);
expect((await unread(sam, other.W)).general === 0, "every workspace of theirs is read");
const nobody = await (async () => {
  const c: Client = { cookies: new Map(), name: "", id: 0, username: "" };
  await call(c, "GET", "/login");
  return c;
})();
r = await call(nobody, "POST", "/api/read");
expect(r.status === 401, `nobody signed in reads nothing (${r.status})`);
r = await call(nobody, "POST", `${W}/read`);
expect(r.status === 401, `in no workspace (${r.status})`);

// a token: one that writes reads every room of its workspace; one that only
// reads, and any token for every workspace at once, does not
const writer = (await call(nina, "POST", `${W}/tokens`, { name: "writer", scopes: ["read", "write"], days: 7 })).body?.secret as string | undefined;
const reader = (await call(nina, "POST", `${W}/tokens`, { name: "reader", scopes: ["read"], days: 7 })).body?.secret as string | undefined;
if (writer && reader) {
  let t = await asToken(reader, "POST", `${W}/read`);
  expect(t.status === 403, `a token that only reads marks nothing read (${t.status})`);
  t = await asToken(writer, "POST", "/api/read");
  expect(t.status === 403, `no token reads every workspace at once (${t.status})`);
  t = await asToken(writer, "POST", `${other.W}/read`);
  expect(t.status === 403 || t.status === 404, `nor a workspace not its own (${t.status})`);
  t = await asToken(writer, "POST", `${W}/read`);
  expect(t.status === 200, `a token that writes reads its own workspace's rooms (${t.status})`);
} else {
  console.log("  (personal tokens are off on this server: the token checks are skipped)");
}

// --- 3. somebody added to a conversation ----------------------------------------------------
r = await call(marco, "POST", `${W}/dms`, { userId: nina.id });
const pair = r.body;
const P = `${W}/channels/${pair.id}`;
const whispered = `only between two ${Date.now()}`;
await say(marco, P, whispered);
r = await call(marco, "POST", `${W}/dms`, { userId: 0, userIds: [nina.id, ada.id] });
const three = r.body;
expect(r.status === 200 && three.id !== pair.id && three.group, `adding ada opens a new conversation of three (${r.status})`);
r = await call(ada, "GET", `${P}/messages`);
expect(r.status === 404, `ada reads nothing of the conversation of two (${r.status})`);
r = await call(ada, "GET", `${W}/channels/${three.id}/messages`);
expect(r.status === 200 && !JSON.stringify(r.body).includes(whispered), "nor finds its words in the new one");
r = await call(ada, "GET", `${W}/search?q=${encodeURIComponent("only between two")}`);
expect(r.status === 200 && !JSON.stringify(r.body).includes(whispered), "nor by searching");
r = await call(nina, "POST", `${W}/dms`, { userId: 0, userIds: [ada.id, marco.id] });
expect(r.body.id === three.id, "the same three find the same conversation, whoever adds whom");
r = await call(gino, "POST", `${W}/dms`, { userId: 0, userIds: [marco.id, nina.id] });
expect(r.status === 403, `a guest opens none (${r.status})`);
r = await call(marco, "POST", `${W}/dms`, { userId: 0, userIds: [nina.id, sam.id] });
expect(r.status === 404, `nobody outside the workspace is added (${r.status})`);

// --- 4. a word without its accents --------------------------------------------------------
const word = `perché${Date.now().toString(36)}`;
await say(olga, G, `${word}, così è`);
await say(olga, V, `${word} in the vault`);
r = await call(marco, "GET", `${W}/search?q=${encodeURIComponent(word.replace("é", "e"))}`);
const hits = (r.body.hits ?? []) as any[];
expect(r.status === 200 && hits.length === 1 && hits[0].message.body.startsWith(word), `typed bare, it is found with its accent, in the room marco reads only (${hits.length})`);
r = await call(olga, "GET", `${W}/search?q=${encodeURIComponent(word.replace("é", "e") + " cosi e")}`);
expect((r.body.hits ?? []).length === 1, "and the words around it too");
r = await call(olga, "GET", `${W}/search?q=${encodeURIComponent(word)}`);
expect((r.body.hits ?? []).length === 2, "typed with it, both, for the owner who reads the vault");
r = await call(sam, "GET", `${other.W}/search?q=${encodeURIComponent(word.replace("é", "e"))}`);
expect((r.body.hits ?? []).length === 0, "and nothing in another workspace");

marcoEar.ws.close();
ninaEar.ws.close();
done();
