// what 0.4 added to talking, checked against a running piazza:
//   bun probes/talk.ts http://localhost:5100
import { base, call, done, expect, settle, socket, user, workspace } from "./kit";

const olga = await user("olga");
const marco = await user("marco");
const nina = await user("nina");
const piero = await user("piero");
const gina = await user("gina");
const sam = await user("sam"); // never joins
const { W, general } = await workspace("tk", "Talk", olga, [[marco, "member"], [nina, "member"], [piero, "member"], [gina, "guest"]]);

// --- a conversation of several ----------------------------------------------
let r = await call(olga, "POST", `${W}/dms`, { userId: 0, userIds: [marco.id, nina.id] });
expect(r.status === 200 && r.body.kind === "dm" && r.body.group === true && r.body.peerName === "marco, nina" && r.body.peerId === 0, `three people open one conversation, named by the others (${r.status} ${r.body.peerName})`);
const trio = r.body.id;
r = await call(nina, "POST", `${W}/dms`, { userId: marco.id, userIds: [olga.id, marco.id, nina.id] });
expect(r.status === 200 && r.body.id === trio && r.body.peerName === "marco, olga", `the same people, in any order and said twice, find the same one (${r.body.id} vs ${trio})`);
r = await call(olga, "POST", `${W}/dms`, { userId: marco.id });
expect(r.status === 200 && r.body.id !== trio && r.body.group === false && r.body.peerId === marco.id, `two of them alone are another conversation (${r.status})`);
r = await call(marco, "POST", `${W}/channels/${trio}/messages`, { body: "all three of us" });
expect(r.status === 201, `one of the three writes in it (${r.status})`);
r = await call(piero, "GET", `${W}/channels/${trio}/messages`);
expect(r.status === 404, `a member who is not one of them cannot read it (${r.status})`);
r = await call(nina, "GET", W);
const seen = (r.body.channels as any[]).find((c) => c.id === trio);
expect(seen?.group === true && seen.peerName === "marco, olga" && seen.unread === 1, `it is listed for each of them under the others' names, with what is unread (${seen?.peerName} ${seen?.unread})`);
r = await call(nina, "GET", `${W}/channels/${trio}`);
expect(r.status === 200 && r.body.channel.group === true && r.body.channel.peerName === "marco, olga" && r.body.members.length === 3, `and opened, it says the same (${r.body.channel?.peerName})`);
r = await call(olga, "POST", `${W}/dms`, { userId: 0, userIds: [marco.id, sam.id] });
expect(r.status === 404, `nobody outside the workspace is written to (${r.status})`);
r = await call(olga, "POST", `${W}/dms`, { userId: 0, userIds: [olga.id] });
expect(r.status === 400, `a conversation with oneself is none (${r.status})`);
r = await call(olga, "POST", `${W}/dms`, { userId: 0, userIds: Array.from({ length: 9 }, (_, i) => 900000 + i) });
expect(r.status === 400 && r.body.field === "userIds", `nine others is one too many (${r.status})`);
r = await call(gina, "POST", `${W}/dms`, { userId: 0, userIds: [marco.id, nina.id] });
expect(r.status === 403, `a guest opens none (${r.status})`);

// --- kept for later -----------------------------------------------------------
const G = `${W}/channels/${general.id}`;
const first = (await call(olga, "POST", `${G}/messages`, { body: "the plan for friday" })).body;
const second = (await call(marco, "POST", `${G}/messages`, { body: "the numbers, attached later" })).body;
r = await call(nina, "POST", `${G}/messages/${first.id}/save`, { saved: true });
expect(r.status === 200 && r.body.saved === true, `a message is kept for later (${r.status})`);
await call(nina, "POST", `${G}/messages/${first.id}/save`, { saved: true });
r = await call(nina, "GET", `${G}/messages`);
expect(JSON.stringify(r.body.saved) === JSON.stringify([first.id]), `the room says which of its messages she kept, once (${JSON.stringify(r.body.saved)})`);
r = await call(marco, "GET", `${G}/messages`);
expect(r.body.saved.length === 0, `and to somebody else, none (${r.body.saved.length})`);
r = await call(nina, "GET", `${W}/saved`);
expect(r.status === 200 && r.body.items.length === 1 && r.body.items[0].message.id === first.id && r.body.items[0].channelName === "general", `what she kept is listed with its room (${r.body.items?.length})`);
const privateRoom = (await call(olga, "POST", `${W}/channels`, { slug: "board", name: "board", kind: "private", topic: "" })).body;
const P = `${W}/channels/${privateRoom.id}`;
await call(olga, "POST", `${P}/members`, { userId: nina.id });
const secret = (await call(olga, "POST", `${P}/messages`, { body: "the offer is 40" })).body;
await call(nina, "POST", `${P}/messages/${secret.id}/save`, { saved: true });
await call(olga, "DELETE", `${P}/members/${nina.id}`);
r = await call(nina, "GET", `${W}/saved`);
expect(r.body.items.length === 1 && r.body.items[0].message.id === first.id, `what was kept in a room she is no longer in is not shown to her (${r.body.items.length})`);
r = await call(piero, "POST", `${P}/messages/${secret.id}/save`, { saved: true });
expect(r.status === 404, `nobody keeps a message of a room they cannot read (${r.status})`);
r = await call(nina, "POST", `${G}/messages/${first.id}/save`, { saved: false });
r = await call(nina, "GET", `${W}/saved`);
expect(r.body.items.length === 0, `and let go, it is gone from the list (${r.body.items.length})`);

// --- back among the unread ----------------------------------------------------
await call(nina, "POST", `${G}/read`);
const ninaFrame = socket(nina, `user:${nina.id}`);
await ninaFrame.opened;
r = await call(nina, "POST", `${G}/messages/${first.id}/unread`);
expect(r.status === 200, `a room is put back among the unread from a message on (${r.status})`);
await settle();
r = await call(nina, "GET", W);
const again = (r.body.channels as any[]).find((c) => c.id === general.id);
expect(again.unread === 2, `that message and what came after it count again (${again.unread})`);
expect(ninaFrame.heard("changed").length > 0, "her other tabs are told the frame changed");
ninaFrame.ws.close();

// --- what waits, in one place ---------------------------------------------------
await call(nina, "POST", `${G}/read`);
r = await call(nina, "GET", `${W}/inbox`);
expect(r.status === 200 && r.body.items.length === 0, `with everything read, nothing waits (${r.body.items?.length})`);
const naming = (await call(marco, "POST", `${G}/messages`, { body: `@${nina.username} can you look?` })).body;
await call(marco, "POST", `${W}/channels/${trio}/messages`, { body: `@${nina.username} and here too` });
await call(marco, "POST", `${G}/messages`, { body: "nothing to do with her" });
r = await call(nina, "GET", `${W}/inbox`);
expect(r.body.items.length === 2 && r.body.items.every((i: any) => i.message.body.includes(nina.username)), `where she was named waits for her, across rooms, and nothing else (${r.body.items.length})`);
await call(nina, "POST", `${G}/read`);
r = await call(nina, "GET", `${W}/inbox`);
expect(r.body.items.length === 1 && r.body.items[0].channelKind === "dm", `a room read takes its own out of the list (${r.body.items.length})`);
r = await call(sam, "GET", `${W}/inbox`);
expect(r.status === 404, `a stranger has no inbox here (${r.status})`);

// --- carried to another room ---------------------------------------------------
r = await call(olga, "POST", `${P}/messages/${secret.id}/forward`, { channelId: general.id, body: "for everyone, then" });
expect(r.status === 201 && r.body.channelId === general.id && r.body.forward?.body === "the offer is 40" && r.body.forward.author === "olga" && r.body.forward.room === "#board" && r.body.body === "for everyone, then", `a message is carried into another room with who said it and where (${r.status})`);
const carried = r.body;
await call(olga, "PATCH", `${P}/messages/${secret.id}`, { body: "the offer is 45" });
r = await call(marco, "GET", `${G}/messages`);
expect((r.body.messages as any[]).find((x) => x.id === carried.id)?.forward.body === "the offer is 40", "it is a copy: an edit where it came from does not reach it");
r = await call(marco, "POST", `${G}/messages/${carried.id}/forward`, { channelId: privateRoom.id, body: "" });
expect(r.status === 404, `nothing is carried into a room one cannot read (${r.status})`);
r = await call(piero, "POST", `${P}/messages/${secret.id}/forward`, { channelId: general.id, body: "" });
expect(r.status === 404, `nor out of one (${r.status})`);
r = await call(marco, "POST", `${G}/messages/${carried.id}/forward`, { channelId: trio, body: "" });
expect(r.status === 201 && r.body.forward.body === "for everyone, then" && r.body.forward.author === "olga" && r.body.forward.room === "#general", `carried on, it is what was said there (${r.status})`);
r = await call(marco, "POST", `${G}/messages/${first.id}/forward`, { channelId: trio, body: "" });
expect(r.status === 201 && r.body.body === "" && r.body.forward.body === "the plan for friday", `a message may be carried with nothing added (${r.status})`);

// --- what it said before ---------------------------------------------------------
r = await call(nina, "GET", `${G}/messages/${second.id}/edits`);
expect(r.status === 200 && r.body.edits.length === 0, `a message never edited has no past (${r.body.edits?.length})`);
await call(marco, "PATCH", `${G}/messages/${second.id}`, { body: "the numbers: 12, 14" });
await call(marco, "PATCH", `${G}/messages/${second.id}`, { body: "the numbers: 12, 15" });
r = await call(nina, "GET", `${G}/messages/${second.id}/edits`);
expect(r.body.edits.length === 2 && r.body.edits[0].body === "the numbers, attached later" && r.body.edits[1].body === "the numbers: 12, 14", `each edit keeps what it replaced, oldest first (${r.body.edits.length})`);
r = await call(gina, "GET", `${G}/messages/${second.id}/edits`);
expect(r.status === 404, `whoever cannot read the room cannot read its past (${r.status})`);

// --- hearing of the answers ------------------------------------------------------
await call(olga, "POST", `${G}/read`);
await call(nina, "POST", `${G}/read`);
await call(piero, "POST", `${G}/read`);
const topic = (await call(olga, "POST", `${G}/messages`, { body: "where do we eat?" })).body;
await call(nina, "POST", `${G}/messages`, { body: "the usual place", replyTo: topic.id });
const waiting = async (who: typeof olga) => ((await call(who, "GET", `${W}/inbox`)).body.items as any[]).map((i) => i.message.body);
expect((await waiting(olga)).includes("the usual place"), "whoever started a conversation hears of its first answer");
expect(!(await waiting(piero)).includes("the usual place"), "and whoever only read it does not");
await call(olga, "POST", `${G}/read`);
const reply = (await call(marco, "POST", `${G}/messages`, { body: "too far", replyTo: topic.id })).body;
expect((await waiting(nina)).includes("too far") && (await waiting(olga)).includes("too far"), "whoever answered hears of the next answer, and so does whoever started it");
r = await call(piero, "POST", `${G}/messages/${reply.id}/follow`, { following: true });
expect(r.status === 200 && r.body.following === true, `a reader asks to follow, from any message of it (${r.status})`);
r = await call(nina, "POST", `${G}/messages/${topic.id}/follow`, { following: false });
await call(nina, "POST", `${G}/read`);
await call(olga, "POST", `${G}/messages`, { body: "the new one then", replyTo: reply.id });
expect((await waiting(piero)).includes("the new one then"), "and then hears, of an answer to an answer too");
expect(!(await waiting(nina)).includes("the new one then"), "whoever stopped following hears no more, even having answered");
r = await call(piero, "GET", `${G}/messages/${topic.id}/thread`);
expect(r.body.following === true && r.body.answers.length === 3, `the conversation says whether one follows it (${r.body.following})`);
r = await call(nina, "GET", `${G}/messages/${topic.id}/thread`);
expect(r.body.following === false, `to each their own answer (${r.body.following})`);
r = await call(gina, "POST", `${G}/messages/${topic.id}/follow`, { following: true });
expect(r.status === 404, `nobody follows a conversation in a room they cannot read (${r.status})`);

// --- the workspace's own emoji ---------------------------------------------------
// the smallest png there is: one transparent pixel
const pixel = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="), (c) => c.charCodeAt(0));
const picture = (name: string, bytes: Uint8Array = pixel, type = "image/png") => {
  const form = new FormData();
  form.set("name", name);
  form.set("file", new File([bytes as BlobPart], "p.png", { type }));
  return form;
};
r = await call(olga, "POST", `${W}/emoji`, picture("shipit"));
expect(r.status === 201 && r.body.name === "shipit" && r.body.url.startsWith("/api/emoji/"), `an owner adds a picture under a name (${r.status})`);
const shipit = r.body.url;
r = await call(marco, "POST", `${W}/emoji`, picture("mine"));
expect(r.status === 403, `a member does not (${r.status})`);
r = await call(olga, "POST", `${W}/emoji`, picture("shipit"));
expect(r.status === 409 && r.body.field === "name", `a name is taken once (${r.status})`);
for (const bad of ["a", "Ship It", "ship:it", "x".repeat(31), "-lead"]) {
  r = await call(olga, "POST", `${W}/emoji`, picture(bad));
  expect(r.status === 400 && r.body.field === "name", `"${bad.slice(0, 12)}" is not a name (${r.status})`);
}
r = await call(olga, "POST", `${W}/emoji`, picture("script", new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"), "image/png"));
expect(r.status === 415, `what is not a picture is not taken, whatever it calls itself (${r.status})`);
r = await call(olga, "POST", `${W}/emoji`, picture("heavy", new Uint8Array(300 * 1024)));
expect(r.status === 413, `nor one over the weight (${r.status})`);
r = await call(marco, "GET", W);
expect(r.body.emoji.length === 1 && r.body.emoji[0].name === "shipit" && r.body.emoji[0].url === shipit, `the workspace's view carries them (${r.body.emoji?.length})`);
r = await call(gina, "GET", shipit);
expect(r.status === 200 && r.headers.get("content-type") === "image/png", `whoever is in the workspace is served the picture, a guest too (${r.status})`);
r = await call(sam, "GET", shipit);
expect(r.status === 404, `and nobody outside it (${r.status})`);
r = await call(marco, "DELETE", `${W}/emoji/shipit`);
expect(r.status === 403, `a member removes none (${r.status})`);
r = await call(olga, "DELETE", `${W}/emoji/shipit`);
expect(r.status === 200, `an owner does (${r.status})`);
r = await call(marco, "GET", shipit);
expect(r.status === 404, `and the picture is gone with its name (${r.status})`);

// --- the card under a link ---------------------------------------------------------
// this server is asked to read addresses a member typed: the ones that name
// this machine or a private network are never read, so no card comes of them
const inside = [
  `${new URL(base).origin}/login`,
  "http://127.0.0.1:5101/api/instance",
  "http://localhost:5101/api/stats",
  "http://[::1]:5101/",
  "http://169.254.169.254/latest/meta-data/",
  "http://10.0.0.1/",
];
const knocks: number[] = [];
for (const address of inside) knocks.push((await call(olga, "POST", `${G}/messages`, { body: `look at ${address}` })).body.id);
await Bun.sleep(4000);
r = await call(olga, "GET", `${G}/messages`);
const carded = (r.body.messages as any[]).filter((m) => knocks.includes(m.id) && (m.previews ?? []).length > 0);
expect(carded.length === 0, `a link to this machine or a private network gets no card (${carded.map((m) => m.body).join(" | ")})`);
expect((r.body.messages as any[]).every((m) => Array.isArray(m.previews)), "every message says what cards it has, none included");

done();
