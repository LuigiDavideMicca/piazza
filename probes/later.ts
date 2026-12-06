// what is said later, reminders and questions with choices, checked against
// a running piazza:  bun probes/later.ts http://localhost:5100
// It waits for the clock, which looks every fifteen seconds.
import { call, done, expect, settle, socket, user, workspace } from "./kit";

const olga = await user("olga");
const marco = await user("marco");
const nina = await user("nina");
const gina = await user("gina");
const sam = await user("sam");
const { W, general } = await workspace("lt", "Later", olga, [[marco, "member"], [nina, "member"], [gina, "guest"]]);
const G = `${W}/channels/${general.id}`;
const soon = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();

// --- said later ----------------------------------------------------------------
let r = await call(marco, "POST", `${G}/scheduled`, { body: "good morning, all", sendAt: soon(7) });
expect(r.status === 201 && r.body.id > 0 && r.body.channelName === "general", `a message is kept for a time ahead (${r.status})`);
r = await call(marco, "POST", `${G}/scheduled`, { body: "never mind", sendAt: soon(3600) });
const letGo = r.body.id;
const board = (await call(olga, "POST", `${W}/channels`, { slug: "board", name: "board", kind: "private", topic: "" })).body;
await call(olga, "POST", `${W}/channels/${board.id}/members`, { userId: nina.id });
r = await call(nina, "POST", `${W}/channels/${board.id}/scheduled`, { body: "for the board, tomorrow", sendAt: soon(7) });
expect(r.status === 201, `also in a private room one is in (${r.status})`);
await call(olga, "DELETE", `${W}/channels/${board.id}/members/${nina.id}`);
for (const [what, body, at] of [["the past", "x", soon(-60)], ["more than a year ahead", "x", soon(400 * 86400)], ["nothing", "  ", soon(60)]] as const) {
  r = await call(marco, "POST", `${G}/scheduled`, { body, sendAt: at });
  expect(r.status === 400, `not for ${what} (${r.status})`);
}
r = await call(gina, "POST", `${G}/scheduled`, { body: "x", sendAt: soon(60) });
expect(r.status === 404, `nor in a room one cannot read (${r.status})`);
r = await call(marco, "GET", `${W}/scheduled`);
expect(r.body.items.length === 2 && r.body.items[0].body === "good morning, all", `what waits is listed to whoever wrote it, soonest first (${r.body.items?.length})`);
r = await call(olga, "GET", `${W}/scheduled`);
expect(r.body.items.length === 0, `and to nobody else (${r.body.items.length})`);
r = await call(olga, "DELETE", `${W}/scheduled/${letGo}`);
expect(r.status === 404, `nobody lets go of another's (${r.status})`);
r = await call(marco, "DELETE", `${W}/scheduled/${letGo}`);
expect(r.status === 200, `its author does (${r.status})`);

// --- reminders -------------------------------------------------------------------
const noted = (await call(olga, "POST", `${G}/messages`, { body: "the contract is in the drawer" })).body;
r = await call(nina, "POST", `${W}/reminders`, { note: "call the notary", remindAt: soon(7), messageId: 0, channelId: 0 });
expect(r.status === 201, `a reminder about nothing but its note (${r.status})`);
r = await call(nina, "POST", `${W}/reminders`, { note: "", remindAt: soon(3600), messageId: noted.id, channelId: general.id });
expect(r.status === 201, `and one about a message (${r.status})`);
// an answer that stays in its thread is a message to be reminded of like any other
const aside = (await call(olga, "POST", `${G}/messages`, { body: "second drawer from the top", replyTo: noted.id })).body;
r = await call(nina, "POST", `${W}/reminders`, { note: "", remindAt: soon(3600), messageId: aside.id, channelId: general.id });
expect(r.status === 201, `a reminder is set about an answer in a thread (${r.status})`);
r = await call(nina, "GET", `${W}/reminders`);
expect((r.body.items as any[]).some((i) => i.messageId === aside.id && i.excerpt === "second drawer from the top"), "and shows its words");
r = await call(nina, "POST", `${W}/reminders`, { note: "", remindAt: soon(60), messageId: 0, channelId: 0 });
expect(r.status === 400, `one about nothing at all is none (${r.status})`);
const secret = (await call(olga, "POST", `${W}/channels/${board.id}/messages`, { body: "the price is 40" })).body;
r = await call(marco, "POST", `${W}/reminders`, { note: "", remindAt: soon(60), messageId: secret.id, channelId: board.id });
expect(r.status === 404, `nor about a message one cannot read (${r.status})`);
r = await call(sam, "GET", `${W}/reminders`);
expect(r.status === 404, `a stranger keeps none here (${r.status})`);
const bell = socket(nina, `user:${nina.id}`);
await bell.opened;

// --- a question with choices -------------------------------------------------------
r = await call(olga, "POST", `${G}/polls`, { question: "Where do we eat?", options: ["Da Gino", " Il Forno ", "", "At the desk"], multiple: false });
expect(r.status === 201 && r.body.body === "Where do we eat?" && r.body.poll?.options.length === 3 && r.body.poll.options[1].label === "Il Forno" && r.body.poll.multiple === false, `a question is asked with its choices, blank ones dropped (${r.status})`);
const poll = r.body;
const [gino, forno, desk] = poll.options ?? poll.poll.options;
const room = socket(marco, `channel:${general.id}`);
await room.opened;
r = await call(marco, "POST", `${G}/messages/${poll.id}/vote`, { optionId: gino.id, on: true });
expect(r.status === 200 && r.body.poll.options[0].userIds.includes(marco.id), `a choice is made (${r.status})`);
r = await call(marco, "POST", `${G}/messages/${poll.id}/vote`, { optionId: forno.id, on: true });
expect(r.body.poll.options[0].userIds.length === 0 && r.body.poll.options[1].userIds.includes(marco.id), "with one answer allowed, a second choice takes the first away");
await settle();
expect(room.heard("message-edited").some((e) => e.data.id === poll.id && e.data.poll.options[1].userIds.length === 1), "the room sees the count move");
await Promise.all(Array.from({ length: 6 }, (_, i) => call(nina, "POST", `${G}/messages/${poll.id}/vote`, { optionId: [gino, forno, desk][i % 3].id, on: true })));
r = await call(nina, "GET", `${G}/messages`);
const counted = (r.body.messages as any[]).find((m) => m.id === poll.id).poll.options as any[];
expect(counted.filter((o) => o.userIds.includes(nina.id)).length === 1, `six choices sent at once by one person leave one (${counted.map((o) => o.userIds.length).join(",")})`);
r = await call(marco, "POST", `${G}/messages/${poll.id}/vote`, { optionId: forno.id, on: false });
expect(r.body.poll.options[1].userIds.includes(marco.id) === false, "a choice is taken back");
r = await call(marco, "POST", `${G}/messages/${poll.id}/vote`, { optionId: 999999999, on: true });
expect(r.status === 400, `a choice of another question is not one of its (${r.status})`);
r = await call(gina, "POST", `${G}/messages/${poll.id}/vote`, { optionId: gino.id, on: true });
expect(r.status === 404, `whoever cannot read the room does not vote (${r.status})`);
r = await call(marco, "POST", `${G}/messages/${noted.id}/vote`, { optionId: gino.id, on: true });
expect(r.status === 404, `a message that asks nothing takes no vote (${r.status})`);
r = await call(marco, "POST", `${G}/messages/${poll.id}/close`);
expect(r.status === 403, `only whoever asked closes it, or whoever keeps the room (${r.status})`);
r = await call(olga, "POST", `${G}/messages/${poll.id}/close`);
expect(r.status === 200 && r.body.poll.closed === true, `closed (${r.status})`);
r = await call(marco, "POST", `${G}/messages/${poll.id}/vote`, { optionId: gino.id, on: true });
expect(r.status === 403, `and then it takes no more (${r.status})`);
r = await call(olga, "POST", `${G}/polls`, { question: "Which days?", options: ["Mon", "Tue", "Wed"], multiple: true });
const days = r.body;
await call(marco, "POST", `${G}/messages/${days.id}/vote`, { optionId: days.poll.options[0].id, on: true });
r = await call(marco, "POST", `${G}/messages/${days.id}/vote`, { optionId: days.poll.options[2].id, on: true });
expect(r.body.poll.options.filter((o: any) => o.userIds.includes(marco.id)).length === 2, "where several answers are allowed, several are kept");
for (const [what, body] of [["one choice", { question: "q", options: ["a"], multiple: false }], ["eleven", { question: "q", options: Array.from({ length: 11 }, (_, i) => `c${i}`), multiple: false }], ["the same twice", { question: "q", options: ["a", "A"], multiple: false }], ["no question", { question: " ", options: ["a", "b"], multiple: false }]] as const) {
  r = await call(olga, "POST", `${G}/polls`, body);
  expect(r.status === 400, `not with ${what} (${r.status})`);
}

// --- the clock ---------------------------------------------------------------------
console.log("... waiting for the clock");
await Bun.sleep(26_000);
r = await call(olga, "GET", `${G}/messages`);
const morning = (r.body.messages as any[]).filter((m) => m.body === "good morning, all");
expect(morning.length === 1 && morning[0].userId === marco.id, `at its time the message is said, once, in its author's name (${morning.length})`);
r = await call(marco, "GET", `${W}/scheduled`);
expect(r.body.items.length === 0, `and no longer waits (${r.body.items.length})`);
r = await call(olga, "GET", `${W}/channels/${board.id}/messages`);
expect(!(r.body.messages as any[]).some((m) => m.body === "for the board, tomorrow"), "what was planned for a room its author has since left is not said");
r = await call(nina, "GET", `${W}/scheduled`);
expect(r.body.items.length === 1 && r.body.items[0].failed.includes("no longer read"), `and its author is told why (${r.body.items[0]?.failed})`);
expect(bell.heard("reminder").some((e) => e.data.note === "call the notary"), "a reminder rings in its person's open tabs");
r = await call(nina, "GET", `${W}/reminders`);
const rang = (r.body.items as any[]).find((i) => i.note === "call the notary");
const about = (r.body.items as any[]).find((i) => i.messageId === noted.id);
expect(rang?.rang === true && about?.rang === false && about.excerpt === "the contract is in the drawer", `rung, it waits in the list; one about a message shows its words (${r.body.items.length})`);
r = await call(marco, "DELETE", `${W}/reminders/${rang.id}`);
expect(r.status === 404, `nobody puts away another's (${r.status})`);
r = await call(nina, "DELETE", `${W}/reminders/${rang.id}`);
expect(r.status === 200, `its person does (${r.status})`);
bell.ws.close();
room.ws.close();
done();
