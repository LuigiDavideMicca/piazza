// what 0.4 added to talking, checked against a running piazza:
//   bun probes/talk.ts http://localhost:5100
import { inflateRawSync } from "node:zlib";
import { base, call, cookieHeader, done, expect, settle, socket, user, workspace } from "./kit";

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

// --- answers stay in their thread --------------------------------------------------
// What follows is the whole of a thread from outside: where an answer is and
// is not, who it waits for, what the room and the thread are told of it, and
// that none of it is there for whoever cannot read the room.
const frame = async (who: typeof olga) => (await call(who, "GET", W)).body;
const roomOf = async (who: typeof olga, id = general.id) => ((await frame(who)).channels as any[]).find((c) => c.id === id);
const waiting = async (who: typeof olga) => ((await call(who, "GET", `${W}/inbox`)).body.items as any[]).map((i) => i.message.body);
const threadsOf = async (who: typeof olga) => (await call(who, "GET", `${W}/threads`)).body.threads as any[];
const T = (id: number, room = G) => `${room}/messages/${id}/thread`;
for (const who of [olga, marco, nina, piero]) await call(who, "POST", `${G}/read`);
await call(olga, "POST", `${W}/threads/read`);
const topic = (await call(olga, "POST", `${G}/messages`, { body: "where do we eat?" })).body;
await call(piero, "POST", `${G}/read`);
const pieroRoom = socket(piero, `channel:${general.id}`);
const pieroThread = socket(piero, `thread:${topic.id}`);
const olgaFrame = socket(olga, `user:${olga.id}`);
const pieroFrame = socket(piero, `user:${piero.id}`);
await Promise.all([pieroRoom.opened, pieroThread.opened, olgaFrame.opened, pieroFrame.opened]);
r = await call(nina, "POST", `${G}/messages`, { body: "the usual place", replyTo: topic.id });
const usual = r.body;
expect(r.status === 201 && usual.threadRoot === topic.id && usual.alsoInRoom === false && usual.replyTo?.id === topic.id, `an answer is written into the thread of what it answers (${r.status} ${usual.threadRoot})`);
await settle();
r = await call(piero, "GET", `${G}/messages`);
const shown = (r.body.messages as any[]).find((m) => m.id === topic.id);
expect(!(r.body.messages as any[]).some((m) => m.id === usual.id), "and is not in the room's flow");
expect(shown?.answers === 1 && Boolean(shown.lastAnswerAt) && shown.faces?.length === 1 && shown.faces[0].userId === nina.id, `the message it hangs under says how many answers, when the last, and whose (${shown?.answers} ${JSON.stringify(shown?.faces)})`);
r = await call(piero, "GET", `${G}/messages?after=${topic.id}`);
expect(r.body.messages.length === 0, "nor in what a tab that slept asks for when it wakes");
r = await call(piero, "GET", `${G}/messages?around=${usual.id}`);
expect(!(r.body.messages as any[]).some((m) => m.id === usual.id), "nor in the page around it");
r = await call(piero, "GET", T(topic.id));
expect(r.status === 200 && r.body.root.id === topic.id && r.body.answers.length === 1 && r.body.answers[0].id === usual.id, `it is read in the thread, by whoever reads the room (${r.status})`);
expect(pieroThread.heard("message").some((e) => e.data.id === usual.id && e.data.body === "the usual place"), "whoever has the thread open hears the answer");
const mark = pieroRoom.heard("thread").find((e) => e.data.rootId === topic.id);
expect(mark?.data.answers === 1 && mark.data.faces.length === 1 && Boolean(mark.data.lastAnswerAt), `the room hears that the count moved (${JSON.stringify(mark?.data)})`);
// (a socket opened within a busy room's tenth of a second may also hear the message just
// before it, in the batch it joins; what matters is that the answer never reaches the room)
expect(!pieroRoom.heard("message").some((e) => e.data.id === usual.id) && !JSON.stringify(pieroRoom.events).includes("the usual place"), "and not what was said");

// who it waits for
let o = await frame(olga);
expect(o.threads.unread === 1 && o.threads.mentions === 0, `whoever said a message follows its thread from the first answer: it waits among her threads (${JSON.stringify(o.threads)})`);
expect(o.channels.find((c: any) => c.id === general.id).unread === 0, "and the room has nothing unread for her");
expect(!(await waiting(olga)).includes("the usual place"), "nor is it where she is named: it names nobody");
expect(olgaFrame.heard("thread-activity").some((e) => e.data.rootId === topic.id && e.data.channelId === general.id && e.data.mention === false) && olgaFrame.heard("activity").length === 0, "her open tabs are told of the thread, not of the room");
let p = await frame(piero);
expect(p.threads.unread === 0 && p.channels.find((c: any) => c.id === general.id).unread === 0, `whoever only reads the room has nothing unread: not the thread, not the room (${JSON.stringify(p.threads)} ${p.channels.find((c: any) => c.id === general.id).unread})`);
expect(pieroFrame.heard("thread-activity").length === 0 && pieroFrame.heard("activity").length === 0, "and is told nothing");
let mine = await threadsOf(olga);
expect(mine[0]?.root.id === topic.id && mine[0].unread === 1 && mine[0].last.length === 1 && mine[0].last[0].body === "the usual place" && mine[0].channelName === "general", `the page of threads lists it, unread, with its last answer (${JSON.stringify(mine.map((x) => [x.root.id, x.unread]))})`);
expect(!(await threadsOf(piero)).some((x) => x.root.id === topic.id), "and not for whoever does not follow it");
r = await call(olga, "GET", `${G}/messages`);
expect((r.body.unread as any[]).some((u) => u.rootId === topic.id && u.unread === 1), `the room's page says which of its threads wait for the reader (${JSON.stringify(r.body.unread)})`);
r = await call(piero, "GET", `${G}/messages`);
expect(r.body.unread.length === 0, "to each their own");
r = await call(olga, "GET", T(topic.id));
expect(r.body.following === true && r.body.unread === 1 && r.body.firstUnread === usual.id, `opened, the thread says where the unread begin (${r.body.unread} ${r.body.firstUnread})`);
r = await call(olga, "POST", `${T(usual.id)}/read`);
await settle();
o = await frame(olga);
mine = await threadsOf(olga);
expect(r.status === 200 && o.threads.unread === 0 && mine.find((x) => x.root.id === topic.id)?.unread === 0, `read, nothing waits in it, and it stays on the page (${r.status} ${o.threads.unread})`);
expect(olgaFrame.heard("thread-read").some((e) => e.data.rootId === topic.id), "her other tabs are told");

// one level deep, and following
const far = (await call(marco, "POST", `${G}/messages`, { body: "too far", replyTo: usual.id })).body;
expect(far.threadRoot === topic.id && far.replyTo?.id === usual.id, `an answer to an answer is one more answer in the same thread, quoting what it answers (${far.threadRoot})`);
expect((await frame(nina)).threads.unread === 1 && (await frame(olga)).threads.unread === 1, "whoever answered hears of the next answer, and so does whoever started it");
r = await call(piero, "POST", `${G}/messages/${far.id}/follow`, { following: true });
expect(r.status === 200 && r.body.following === true, `a reader asks to follow, from any message of it (${r.status})`);
expect((await frame(piero)).threads.unread === 0, "what was said before they asked does not wait for them");
r = await call(nina, "POST", `${G}/messages/${topic.id}/follow`, { following: false });
await call(olga, "POST", `${G}/messages`, { body: "the new one then", replyTo: far.id });
expect((await frame(piero)).threads.unread === 1, "and then hears, of an answer to an answer too");
expect((await frame(nina)).threads.unread === 0 && !(await threadsOf(nina)).some((x) => x.root.id === topic.id), "whoever stopped following hears no more, even having answered");
await call(nina, "POST", `${G}/messages`, { body: "still not following", replyTo: topic.id });
r = await call(nina, "GET", T(topic.id));
expect(r.body.following === false && r.body.unread === 0, `and writing again does not undo what she chose (${r.body.following})`);
r = await call(piero, "GET", T(topic.id));
expect(r.body.following === true && r.body.answers.length === 4, `the thread says whether one follows it (${r.body.following} ${r.body.answers.length})`);
r = await call(gina, "POST", `${G}/messages/${topic.id}/follow`, { following: true });
expect(r.status === 404, `nobody follows a thread in a room they cannot read (${r.status})`);

// said in the room as well
for (const who of [olga, marco, nina, piero]) await call(who, "POST", `${G}/read`);
r = await call(marco, "POST", `${G}/messages`, { body: "settled: the usual place", replyTo: topic.id, alsoInRoom: true });
const loud = r.body;
expect(r.status === 201 && loud.alsoInRoom === true && loud.threadRoot === topic.id, `an answer may be said in the room as well (${r.status})`);
await settle();
r = await call(piero, "GET", `${G}/messages`);
const inFlow = (r.body.messages as any[]).find((m) => m.id === loud.id);
expect(inFlow?.replyTo?.id === topic.id && inFlow.threadRoot === topic.id, "it is in the room's flow, with what it answers");
expect((r.body.messages as any[]).find((m) => m.id === topic.id)?.answers === 5, "and counted in its thread");
r = await call(piero, "GET", T(topic.id));
expect((r.body.answers as any[]).some((m) => m.id === loud.id), "where it is read too");
expect(pieroRoom.heard("message").some((e) => e.data.id === loud.id), "the room hears it as it hears anything said in it");
expect((await roomOf(nina)).unread === 1, "and it is unread in the room for whoever reads the room");

// a name in a thread
const rita = await user("rita");
await call(rita, "POST", `/api/invites/${(await call(olga, "POST", `${W}/invites`, { role: "member" })).body.token}/accept`);
await call(rita, "POST", `${G}/read`);
const ritaFrame = socket(rita, `user:${rita.id}`);
await ritaFrame.opened;
const named = (await call(marco, "POST", `${G}/messages`, { body: `@${rita.username} what do you think?`, replyTo: topic.id })).body;
await settle();
expect((await waiting(rita)).includes(named.body), "a name in a thread waits for its person where names do");
let ri = await frame(rita);
expect(ri.threads.mentions === 1 && ri.threads.unread === 0, `counted once: as a name, not among the threads (${JSON.stringify(ri.threads)})`);
expect(ri.channels.find((c: any) => c.id === general.id).mentions === 0 && ri.channels.find((c: any) => c.id === general.id).unread === 0, "and not in the room's own counts");
expect(ritaFrame.heard("thread-activity").some((e) => e.data.rootId === topic.id && e.data.mention === true), "her open tabs hear it as a name");
r = await call(rita, "GET", T(topic.id));
expect(r.body.following === true && r.body.unread === 1 && r.body.firstUnread === named.id, `it makes her a follower, from that answer on (${r.body.following} ${r.body.unread})`);
await call(rita, "POST", `${G}/read`);
expect((await waiting(rita)).includes(named.body), "reading the room does not read the thread");
await call(rita, "POST", `${T(topic.id)}/read`);
ri = await frame(rita);
expect(!(await waiting(rita)).includes(named.body) && ri.threads.mentions === 0, "opening the thread does");
await call(olga, "POST", `${G}/messages`, { body: "rita hears this now", replyTo: topic.id });
expect((await frame(rita)).threads.unread === 1, "and the next answer waits among her threads");

// the words that call a room, in a thread
for (const who of [olga, marco, nina, piero, rita]) await call(who, "POST", `${G}/read`);
const ninaFrame2 = socket(nina, `user:${nina.id}`);
await ninaFrame2.opened;
const before = { olga: olgaFrame.heard("thread-activity").length, nina: (await frame(nina)).threads };
const called = (await call(marco, "POST", `${G}/messages`, { body: "@channel @here lunch at one", replyTo: topic.id })).body;
await settle();
expect(ninaFrame2.events.filter((e) => e.event === "activity" || e.event === "thread-activity").length === 0, "@channel in a thread tells nobody who does not follow it");
const ninaRoom = await roomOf(nina);
expect(ninaRoom.unread === 0 && ninaRoom.mentions === 0 && !(await waiting(nina)).includes(called.body) && JSON.stringify((await frame(nina)).threads) === JSON.stringify(before.nina), "for them nothing is unread, and nobody is named");
const heardCall = olgaFrame.heard("thread-activity").slice(before.olga);
expect(heardCall.length === 1 && heardCall[0].data.mention === false && !(await waiting(olga)).includes(called.body), "whoever follows the thread hears an answer, not a call");
r = await call(marco, "POST", `${G}/messages`, { body: "@channel and in the room", replyTo: topic.id, alsoInRoom: true });
await settle();
expect((await waiting(nina)).includes("@channel and in the room"), "said in the room as well, the call is a call");
ninaFrame2.ws.close();

// face to face, an answer is for the others: everybody in a direct conversation follows its threads
const D = `${W}/channels/${trio}`;
for (const who of [olga, marco, nina]) await call(who, "POST", `${D}/read`);
await call(nina, "POST", `${W}/threads/read`);
const aside = (await call(marco, "POST", `${D}/messages`, { body: "one more thing" })).body;
await call(nina, "POST", `${D}/read`);
await call(marco, "POST", `${D}/messages`, { body: "said to myself, under my own message", replyTo: aside.id });
const ninaDm = await frame(nina);
expect(ninaDm.threads.unread === 1 && ninaDm.channels.find((c: any) => c.id === trio).unread === 0, `in a direct conversation an answer waits for the others, whoever started the thread (${JSON.stringify(ninaDm.threads)})`);
expect((await threadsOf(nina)).some((x) => x.root.id === aside.id && x.channelKind === "dm"), "and is among their threads");
expect((await call(piero, "GET", T(aside.id, D))).status === 404, "which nobody outside the conversation opens");

// what is done to an answer is done in its thread
const seenInRoom = pieroRoom.events.length;
r = await call(nina, "PATCH", `${G}/messages/${usual.id}`, { body: "the usual place, at one" });
expect(r.status === 200 && r.body.threadRoot === topic.id, `an answer is edited where it is (${r.status})`);
r = await call(olga, "POST", `${G}/messages/${usual.id}/reactions`, { emoji: "👍" });
expect(r.status === 200 && r.body.reactions.length === 1, `and reacted to (${r.status})`);
r = await call(olga, "POST", `${G}/messages/${usual.id}/pin`, { pinned: true });
expect(r.status === 200 && r.body.pinned === true, `and pinned (${r.status})`);
r = await call(piero, "GET", `${G}/pins`);
expect((r.body.messages as any[]).some((m) => m.id === usual.id && m.threadRoot === topic.id), "a pinned answer is among the room's pins, saying which thread it is in");
await call(olga, "POST", `${G}/messages/${usual.id}/pin`, { pinned: false });
r = await call(piero, "GET", `${G}/messages/${usual.id}/edits`);
expect(r.body.edits.length === 1 && r.body.edits[0].body === "the usual place", "what it said before is kept");
r = await call(piero, "POST", `${G}/messages/${usual.id}/save`, { saved: true });
r = await call(piero, "GET", `${W}/saved`);
expect((r.body.items as any[]).some((i) => i.message.id === usual.id && i.message.threadRoot === topic.id), "an answer is kept for later like any message");
r = await call(piero, "GET", `${W}/search?q=${encodeURIComponent("usual place, at one")}`);
expect((r.body.hits as any[]).some((h) => h.message.id === usual.id && h.message.threadRoot === topic.id), "and found, with the thread it opens");
await settle();
expect(pieroThread.heard("message-edited").some((e) => e.data.id === usual.id) && pieroThread.heard("message-reactions").some((e) => e.data.id === usual.id), "the thread hears the edit and the reaction");
expect(!JSON.stringify(pieroRoom.events.slice(seenInRoom)).includes("at one"), "and the room does not");
await call(olga, "POST", `${G}/read`);
r = await call(olga, "POST", `${G}/messages/${usual.id}/unread`);
expect(r.status === 200 && (await frame(olga)).threads.unread > 0 && (await roomOf(olga)).unread === 0, `unread from an answer on puts the thread back among the unread, not the room (${r.status})`);
r = await call(olga, "POST", `${W}/threads/read`);
expect(r.status === 200 && (await frame(olga)).threads.unread === 0 && (await threadsOf(olga)).every((x) => x.unread === 0), `every thread is marked read at once (${r.status})`);

// a long thread is read in pages
const long = (await call(olga, "POST", `${G}/messages`, { body: "count with me" })).body;
const counted: number[] = [];
for (let k = 1; k <= 60; k++) counted.push((await call(k % 2 ? marco : olga, "POST", `${G}/messages`, { body: `${k}`, replyTo: long.id })).body.id);
r = await call(piero, "GET", T(long.id));
expect(r.body.answers.length === 50 && r.body.hasMore === true && r.body.hasNewer === false && r.body.answers.at(-1).id === counted[59], `a long thread opens at its end, a page of it (${r.body.answers.length})`);
r = await call(piero, "GET", `${T(long.id)}?before=${r.body.answers[0].id}`);
expect(r.body.answers.length === 10 && r.body.hasMore === false && r.body.answers[0].id === counted[0], `and goes back by pages (${r.body.answers.length})`);
r = await call(piero, "GET", `${T(long.id)}?around=${counted[4]}`);
expect((r.body.answers as any[]).some((m) => m.id === counted[4]) && r.body.hasNewer === true && r.body.hasMore === false, "a link to an answer lands on the page it is on");
r = await call(piero, "GET", `${T(long.id)}?after=${counted[57]}`);
expect(r.body.answers.length === 2 && r.body.hasNewer === false, "and what was said since is asked for from the last one read");
await call(olga, "POST", `${T(long.id)}/read`);
for (let k = 61; k <= 63; k++) counted.push((await call(marco, "POST", `${G}/messages`, { body: `${k}`, replyTo: long.id })).body.id);
r = await call(olga, "GET", T(long.id));
expect(r.body.unread === 3 && r.body.firstUnread === counted[60] && (r.body.answers as any[]).some((m) => m.id === counted[60]) && (r.body.answers as any[]).some((m) => m.id === counted[59]), `with answers unread it opens around the first of them (${r.body.unread})`);

// --- a thread is as private as its room -----------------------------------------------
// board is a private room of olga and nina. piero is a member who is not in
// it, gina a guest, sam a stranger to the workspace.
await call(olga, "POST", `${W}/threads/read`);
await call(olga, "POST", `${P}/members`, { userId: nina.id });
const price = (await call(olga, "POST", `${P}/messages`, { body: "the price, between us" })).body;
// a search says back the words it was asked for: what is looked at is what it found
const found = (body: any) => JSON.stringify(body && typeof body === "object" && "terms" in body ? { ...body, terms: [] } : body);
const high = (await call(nina, "POST", `${P}/messages`, { body: "sevenfigures is too high", replyTo: price.id })).body;
await call(olga, "POST", `${P}/messages`, { body: `@${nina.username} @${piero.username} sevenfigures stays`, replyTo: price.id });
r = await call(nina, "GET", T(price.id, P));
expect(r.status === 200 && r.body.answers.length === 2, `whoever is in a private room reads its threads (${r.status})`);
const pieroBefore = (await frame(piero)).threads;
for (const [who, name, gone] of [[piero, "a member who is not in the room", 404], [gina, "a guest", 404], [sam, "a stranger", 404]] as const) {
  const tried: Array<[string, number]> = [
    ["read the thread from its first message", (await call(who, "GET", T(price.id, P))).status],
    ["read it from an answer", (await call(who, "GET", T(high.id, P))).status],
    ["read it through a room they can read", (await call(who, "GET", T(high.id))).status],
    ["page through it", (await call(who, "GET", `${T(price.id, P)}?after=1`)).status],
    ["mark it read", (await call(who, "POST", `${T(price.id, P)}/read`)).status],
    ["follow it", (await call(who, "POST", `${P}/messages/${high.id}/follow`, { following: true })).status],
    ["answer in it", (await call(who, "POST", `${P}/messages`, { body: "me too", replyTo: price.id })).status],
    ["edit an answer", (await call(who, "PATCH", `${P}/messages/${high.id}`, { body: "x" })).status],
    ["delete an answer", (await call(who, "DELETE", `${P}/messages/${high.id}`)).status],
    ["react to an answer", (await call(who, "POST", `${P}/messages/${high.id}/reactions`, { emoji: "👍" })).status],
    ["pin an answer", (await call(who, "POST", `${P}/messages/${high.id}/pin`, { pinned: true })).status],
    ["keep an answer", (await call(who, "POST", `${P}/messages/${high.id}/save`, { saved: true })).status],
    ["put an answer back among the unread", (await call(who, "POST", `${P}/messages/${high.id}/unread`)).status],
    ["read what an answer said before", (await call(who, "GET", `${P}/messages/${high.id}/edits`)).status],
    ["carry an answer away", (await call(who, "POST", `${P}/messages/${high.id}/forward`, { channelId: general.id, body: "" })).status],
    ["list the room", (await call(who, "GET", `${P}/messages`)).status],
    ["list its pins", (await call(who, "GET", `${P}/pins`)).status],
  ];
  const open = tried.filter(([, status]) => status !== gone);
  expect(open.length === 0, `${name} cannot ${tried.length} things with a private room's thread (${open.map(([what, status]) => `${what}: ${status}`).join(", ") || "all refused"})`);
  // an answer to a message of another room is no answer
  r = await call(who, "POST", `${G}/messages`, { body: "through the wall", replyTo: high.id });
  expect(who === piero ? r.status === 400 : r.status === 404, `${name} does not answer it from another room (${r.status})`);
  for (const topicName of [`thread:${price.id}`, `thread:${high.id}`, `channel:${privateRoom.id}`]) {
    const tap = socket(who, topicName);
    expect(!(await tap.opened) || (await new Promise<boolean>((resolve) => (tap.ws.addEventListener("close", () => resolve(true)), setTimeout(() => resolve(tap.ws.readyState > 1), 600)))), `${name} does not hold ${topicName.split(":")[0]} of it`);
    tap.ws.close();
  }
  if (who === sam) continue;
  const lists = await Promise.all([
    call(who, "GET", `${W}/threads`),
    call(who, "GET", `${W}/inbox`),
    call(who, "GET", `${W}/search?q=sevenfigures`),
    call(who, "GET", `${W}/saved`),
    call(who, "GET", `${W}/files`),
    call(who, "GET", `${W}/reminders`),
    call(who, "GET", W),
  ]);
  expect(lists.every((l) => l.status === 200 && !found(l.body).includes("sevenfigures") && !found(l.body).includes(`"rootId":${price.id}`)), `nothing of it is in ${name}'s threads, inbox, search, saved, files, reminders or frame`);
}
expect(JSON.stringify((await frame(piero)).threads) === JSON.stringify(pieroBefore) && !(await waiting(piero)).some((b) => b.includes("sevenfigures")), "a name written in a room its person cannot read names nobody: nothing waits, nothing is counted");
for (const who of [gina, sam]) {
  r = await call(who, "GET", T(topic.id));
  expect(r.status === 404, `${who.name} reads no thread of a public room either (${r.status})`);
}
r = await call(sam, "GET", `${W}/threads`);
expect(r.status === 404, `a stranger has no page of threads (${r.status})`);
r = await call(sam, "POST", `${W}/threads/read`);
expect(r.status === 404, `and marks nothing read (${r.status})`);

// put out of the room, a follower is no reader
expect((await threadsOf(nina)).some((x) => x.root.id === price.id) && (await waiting(nina)).some((b) => b.includes("sevenfigures stays")), "while she is in the room, its thread is among nina's, and where she is named waits");
const ninaThread = socket(nina, `thread:${price.id}`);
const ninaFrame3 = socket(nina, `user:${nina.id}`);
await Promise.all([ninaThread.opened, ninaFrame3.opened]);
await call(olga, "DELETE", `${P}/members/${nina.id}`);
await settle(800);
await call(olga, "POST", `${P}/messages`, { body: `@${nina.username} sevenfigures after she left`, replyTo: price.id });
await settle();
const ninaLists = await Promise.all([call(nina, "GET", `${W}/threads`), call(nina, "GET", `${W}/inbox`), call(nina, "GET", `${W}/search?q=sevenfigures`), call(nina, "GET", `${W}/saved`), call(nina, "GET", W)]);
expect(ninaLists.every((l) => l.status === 200 && !found(l.body).includes("sevenfigures") && !found(l.body).includes(`"rootId":${price.id}`)), "put out of the room, she has nothing of its thread: not among her threads, not where she is named, not in search or what she kept");
expect((await call(nina, "GET", T(price.id, P))).status === 404 && (await call(nina, "POST", `${T(price.id, P)}/read`)).status === 404, "and does not open it");
expect(!JSON.stringify(ninaThread.events).includes("after she left") && !ninaFrame3.heard("thread-activity").some((e) => e.data.rootId === price.id), "her open sockets hear nothing of what is said there afterwards");
const ninaCounts = (await frame(nina)).threads;
await call(olga, "POST", `${P}/members`, { userId: nina.id });
expect((await threadsOf(nina)).some((x) => x.root.id === price.id), "let in again, what she followed is hers again");
ninaThread.ws.close();
ninaFrame3.ws.close();
void ninaCounts;

// --- deleting the message a thread hangs under ---------------------------------------
const doomedRoot = (await call(olga, "POST", `${G}/messages`, { body: "said, then taken back" })).body;
const stays = (await call(marco, "POST", `${G}/messages`, { body: "but I answered it", replyTo: doomedRoot.id })).body;
await call(olga, "POST", `${G}/messages/${doomedRoot.id}/reactions`, { emoji: "👍" });
const roomEvents = pieroRoom.events.length;
r = await call(olga, "DELETE", `${G}/messages/${doomedRoot.id}`);
await settle();
expect(r.status === 200, `a message with answers under it is deleted (${r.status})`);
r = await call(piero, "GET", `${G}/messages`);
let left = (r.body.messages as any[]).find((m) => m.id === doomedRoot.id);
expect(left?.deleted === true && left.body === "" && left.userId === 0 && left.displayName === "" && left.reactions.length === 0 && left.answers === 1, `what is left of it holds the thread: no words, no author (${JSON.stringify(left && { deleted: left.deleted, body: left.body, userId: left.userId, answers: left.answers })})`);
expect(pieroRoom.events.slice(roomEvents).some((e) => e.event === "message-edited" && e.data.id === doomedRoot.id && e.data.deleted === true && e.data.body === ""), "the room is told it is what is left, not that it is gone");
r = await call(piero, "GET", T(stays.id));
expect(r.status === 200 && r.body.root.deleted === true && r.body.answers.length === 1 && r.body.answers[0].body === "but I answered it", "its answers are read as before");
r = await call(piero, "GET", `${W}/search?q=${encodeURIComponent("then taken back")}`);
expect(r.body.hits.length === 0, "its words are found nowhere");
for (const [what, res] of [["edited", await call(olga, "PATCH", `${G}/messages/${doomedRoot.id}`, { body: "back" })], ["reacted to", await call(piero, "POST", `${G}/messages/${doomedRoot.id}/reactions`, { emoji: "👍" })], ["pinned", await call(olga, "POST", `${G}/messages/${doomedRoot.id}/pin`, { pinned: true })]] as const) {
  expect(res.status === 404, `what is left of a message is not ${what} (${res.status})`);
}
r = await call(nina, "POST", `${G}/messages`, { body: "and I answer it still", replyTo: doomedRoot.id });
expect(r.status === 201 && r.body.threadRoot === doomedRoot.id, `the thread goes on under it (${r.status})`);
await call(nina, "DELETE", `${G}/messages/${r.body.id}`);
await call(marco, "DELETE", `${G}/messages/${stays.id}`);
await settle();
r = await call(piero, "GET", `${G}/messages`);
expect(!(r.body.messages as any[]).some((m) => m.id === doomedRoot.id), "and when its last answer goes, it goes from the room");
expect(pieroRoom.events.slice(roomEvents).some((e) => e.event === "message-deleted" && e.data.id === doomedRoot.id), "which the room is told");
r = await call(piero, "GET", T(doomedRoot.id));
expect(r.status === 404, `nothing is left to open (${r.status})`);
const plain = (await call(olga, "POST", `${G}/messages`, { body: "nobody answered this" })).body;
await call(olga, "DELETE", `${G}/messages/${plain.id}`);
r = await call(piero, "GET", `${G}/messages`);
expect(!(r.body.messages as any[]).some((m) => m.id === plain.id), "a message nobody answered is deleted as it always was");

// --- a bot answers in a thread --------------------------------------------------------
r = await call(olga, "POST", `${W}/bots`, { name: "Minutes" });
const botToken = r.body.secret as string;
const asBot = (method: string, path: string, body?: unknown) =>
  fetch(base + path, { method, headers: { authorization: `Bearer ${botToken}`, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) }).then(async (res) => ({ status: res.status, body: await res.json().catch(() => null) }));
let b = await asBot("POST", `${G}/messages`, { body: "noted in the minutes", replyTo: topic.id });
expect(b.status === 201 && b.body.threadRoot === topic.id && b.body.alsoInRoom === false, `a bot answers in a thread with its token (${b.status})`);
b = await asBot("GET", T(topic.id));
expect(b.status === 200 && (b.body.answers as any[]).some((m) => m.body === "noted in the minutes"), "and reads it there");
b = await asBot("GET", `${G}/messages`);
expect(!(b.body.messages as any[]).some((m: any) => m.body === "noted in the minutes"), "its answer is not in the room");
b = await asBot("POST", `${G}/messages`, { body: "and for everyone", replyTo: topic.id, alsoInRoom: true });
expect(b.status === 201 && b.body.alsoInRoom === true, `unless it says it there as well (${b.status})`);
b = await asBot("GET", T(price.id, P));
expect(b.status === 404, `a bot reads no thread of a room it is not in (${b.status})`);

// --- an export carries the answers with their thread ------------------------------------
// since 0.6 the export is a zip: workspace.json names each room's entry of messages
const zipped = new Uint8Array(await (await fetch(`${base}${W}/export`, { headers: { cookie: cookieHeader(olga) } })).arrayBuffer());
const entries = unzip(zipped);
const book = JSON.parse(entries.get("workspace.json") ?? "{}");
const generalRoom = (book.rooms ?? []).find((room: any) => room.address === "general");
const exported = (entries.get(generalRoom?.messages ?? "") ?? "").split("\n").filter(Boolean).map((line) => JSON.parse(line)) as any[];
const byRef = (id: number) => exported.find((m) => m.ref === id);
expect(byRef(far.id)?.threadRoot === topic.id && byRef(far.id)?.replyTo === usual.id && byRef(loud.id)?.alsoInRoom === true && byRef(topic.id)?.threadRoot === undefined, "the workspace's export says, of each answer, the thread it is in and whether the room heard it");
for (const tap of [pieroRoom, pieroThread, olgaFrame, pieroFrame, ritaFrame]) tap.ws.close();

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

// the entries of a zip, by name, as text: enough for an export's json and jsonl
function unzip(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  const out = new Map<string, string>();
  if (end < 0) return out;
  let at = view.getUint32(end + 16, true);
  const count = view.getUint16(end + 10, true);
  for (let n = 0; n < count; n++) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true);
    const comment = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = bytes.subarray(start, start + size);
    const data = method === 8 ? inflateRawSync(raw) : raw;
    out.set(name, new TextDecoder().decode(data));
    at += 46 + nameLength + extra + comment;
  }
  return out;
}
