// the stream of events a token listens on, checked against a running piazza
// from outside: a token hears what its account may read as it happens, and
// nothing else - not a room it was never let into, not a room it was put out
// of while listening, not another workspace - and its stream ends when the
// token stops opening anything.
//   bun probes/stream.ts http://localhost:5100
import { base, call, done, expect, settle, user, workspace } from "./kit";

const olga = await user("olga");
const marco = await user("marco");
const sam = await user("sam");
const { W, general, slug } = await workspace("st", "Streams", olga, [[marco, "member"], [sam, "member"]]);
const G = `${W}/channels/${general.id}`;

type Frame = { event: string; data: any };

// a stream as a script holds one: fetch with the token, read frame by frame
function listen(token: string, path = `${W}/events`) {
  const frames: Frame[] = [];
  const aborter = new AbortController();
  let status = 0;
  let ended = false;
  const opened = fetch(base + path, { headers: { authorization: `Bearer ${token}` }, signal: aborter.signal }).then(async (res) => {
    status = res.status;
    if (res.status !== 200 || !res.body) return res.text().catch(() => "");
    const reader = res.body.getReader();
    const text = new TextDecoder();
    let held = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        held += text.decode(value, { stream: true });
        let cut: number;
        while ((cut = held.indexOf("\n\n")) >= 0) {
          const block = held.slice(0, cut);
          held = held.slice(cut + 2);
          const event = /^event: (.*)$/m.exec(block)?.[1];
          const data = /^data: (.*)$/m.exec(block)?.[1];
          if (event && data) frames.push({ event, data: JSON.parse(data) });
        }
      }
    } catch {}
    ended = true;
    return "";
  });
  const until = async (ok: (f: Frame[]) => boolean, ms = 5000) => {
    const end = Date.now() + ms;
    while (Date.now() < end && !ok(frames)) await Bun.sleep(50);
    return ok(frames);
  };
  return {
    frames,
    until,
    status: () => status,
    ended: () => ended,
    opened,
    close: () => aborter.abort(),
    said: (body: string) => frames.some((f) => f.event === "message" && f.data.data?.body === body),
  };
}

// --- who may open one -------------------------------------------------------------------
let r = await call(olga, "POST", `${W}/bots`, { name: "Listener" });
const botId = r.body.id as number;
let botToken = r.body.secret as string;
r = await call(marco, "POST", `${W}/tokens`, { name: "my ears", scopes: ["read"], days: 7 });
const marcoToken = r.body.secret as string;
const marcoTokenId = r.body.token.id as number;
r = await call(marco, "POST", `${W}/tokens`, { name: "my hands", scopes: ["write"], days: 7 });
const writeOnly = r.body.secret as string;

r = await call(olga, "GET", `${W}/events`);
expect(r.status === 403, `a person in a browser opens no stream: the page has its socket (${r.status})`);
let res = await fetch(`${base}${W}/events`);
expect(res.status === 401, `nobody opens one without a key (${res.status})`);
res = await fetch(`${base}${W}/events`, { headers: { authorization: `Bearer ${writeOnly}` } });
expect(res.status === 403, `a token that only writes does not listen (${res.status})`);
res = await fetch(`${base}${W}/events`, { headers: { authorization: `Bearer pz_${"0".repeat(48)}` } });
expect(res.status === 401, `a token nobody made opens nothing (${res.status})`);
const other = await workspace("st2", "Elsewhere", marco, [[olga, "member"]]);
res = await fetch(`${base}${other.W}/events`, { headers: { authorization: `Bearer ${marcoToken}` } });
expect(res.status === 404, `a token is of one workspace: another's stream is not there for it (${res.status})`);
res = await fetch(`${base}${W}/events?events=voice-signal`, { headers: { authorization: `Bearer ${marcoToken}` } });
expect(res.status === 400, `a stream sends no call: asking for one is refused (${res.status})`);

// --- what it hears ------------------------------------------------------------------------
const bot = listen(botToken);
const ears = listen(marcoToken, `${W}/events?events=message,message-edited,message-deleted,message-reactions,thread,activity,read,changed,typing`);
expect(
  (await bot.until((f) => f[0]?.event === "ready")) && bot.frames[0].data.workspace === slug && bot.frames[0].data.userId === botId,
  "a stream begins by saying whose it is and of which workspace",
);
expect(await ears.until((f) => f[0]?.event === "ready"), "a person's token opens one too");
expect(!bot.frames[0].data.events.includes("typing") && ears.frames[0].data.events.includes("typing"), "typing is sent only to a stream that asks for it");
// one after the other: two opened together race for the last place, and
// either may be the one told no
const third = listen(marcoToken);
expect(await third.until((f) => f[0]?.event === "ready"), "a token's second stream opens");
const fourth = listen(marcoToken);
await Promise.race([fourth.opened, settle(2000)]);
expect(fourth.status() === 429, `a token holds two streams at once, not three (${fourth.status()})`);
third.close();

let m = (await call(olga, "POST", `${G}/messages`, { body: "good morning" })).body;
expect(await bot.until(() => bot.said("good morning")), "the bot hears a message of a public room as it is said");
const heard = bot.frames.find((f) => f.event === "message")!;
expect(heard.data.topic === `channel:${general.id}` && heard.data.data.id === m.id, "with the topic it was said on and the message as a page sees it");
expect(await ears.until(() => ears.said("good morning")), "and so does a person's token");
await call(olga, "POST", `${G}/messages/${m.id}/reactions`, { emoji: "👍" });
expect(await bot.until((f) => f.some((x) => x.event === "message-reactions" && x.data.data.id === m.id)), "it hears a reaction");
await call(olga, "POST", `${G}/messages`, { body: "an answer, in its thread", replyTo: m.id });
expect(await bot.until(() => bot.said("an answer, in its thread")), "and an answer that stays in its thread");
expect(
  bot.frames.filter((f) => f.event === "message-reactions" && f.data.data.id === m.id).length === 1,
  "a room's message is heard once, on its room, not again on its own thread",
);
await call(sam, "POST", `${G}/typing`);
expect(await ears.until((f) => f.some((x) => x.event === "typing")), "the stream that asked hears somebody typing");
await settle();
expect(!bot.frames.some((f) => f.event === "typing"), "the one that did not, does not");

// a private room: only who is in it hears it, and only while they are
r = await call(olga, "POST", `${W}/channels`, { slug: `board-${Date.now() % 10000}`, name: "board", kind: "private", topic: "" });
const board = r.body.id as number;
const B = `${W}/channels/${board}`;
await call(olga, "POST", `${B}/messages`, { body: "the numbers, before anybody" });
await call(olga, "POST", `${G}/messages`, { body: "marker one" });
await bot.until(() => bot.said("marker one"));
await ears.until(() => ears.said("marker one"));
expect(!bot.said("the numbers, before anybody") && !ears.said("the numbers, before anybody"), "a private room nobody let them into is not heard");
r = await call(olga, "POST", `${B}/members`, { userId: marco.id });
expect(r.status < 300, `marco is let into the board (${r.status})`);
await call(olga, "POST", `${B}/messages`, { body: "the numbers, for marco" });
expect(await ears.until(() => ears.said("the numbers, for marco")), "let in while listening, his token hears the room at once");
expect(!bot.said("the numbers, for marco"), "and the bot, still outside, does not");
r = await call(olga, "DELETE", `${B}/members/${marco.id}`);
expect(r.status < 300, `marco is put out of the board (${r.status})`);
await call(olga, "POST", `${B}/messages`, { body: "the numbers, after marco" });
const question = (await call(olga, "POST", `${B}/messages`, { body: "a question, after marco" })).body;
await call(olga, "POST", `${B}/messages`, { body: "an answer, after marco", replyTo: question.id });
await call(olga, "POST", `${G}/messages`, { body: "marker two" });
expect(await ears.until(() => ears.said("marker two")), "put out while listening, his token still hears the rooms he is in");
expect(!ears.said("the numbers, after marco") && !ears.said("a question, after marco") && !ears.said("an answer, after marco"), "and nothing more of the room he was put out of, nor of its threads");
await call(marco, "PUT", `${G}/draft`, { body: "half a thought" });
await settle();
expect(!ears.frames.some((f) => /draft/.test(f.event)), "what he half wrote is not on the stream");

// another workspace of his: his token is of this one
await call(olga, "POST", `${other.W}/channels/${other.general.id}/messages`, { body: `@${marco.username} elsewhere` });
await call(olga, "POST", `${G}/messages`, { body: "marker three" });
await ears.until(() => ears.said("marker three"));
expect(
  !ears.frames.some((f) => JSON.stringify(f.data).includes(other.slug) || f.data.topic === `channel:${other.general.id}`),
  "nothing of another workspace he is in reaches a token of this one",
);

// --- and when the key stops opening anything ---------------------------------------------
r = await call(marco, "DELETE", `${W}/tokens/${marcoTokenId}`);
expect(r.status === 200, `marco withdraws his token (${r.status})`);
expect(await ears.until((f) => f.at(-1)?.event === "closed", 5000), "its stream is told it is closed, without waiting for anything to be said");
await call(olga, "POST", `${G}/messages`, { body: "after the withdrawal" });
await settle(800);
expect(!ears.said("after the withdrawal") && (await ears.until(() => ears.ended(), 3000)), "and ends, hearing nothing more");
res = await fetch(`${base}${W}/events`, { headers: { authorization: `Bearer ${marcoToken}` } });
expect(res.status === 401, `the withdrawn token opens no new one (${res.status})`);

r = await call(olga, "POST", `${W}/bots/${botId}/token`);
expect(r.status === 200, `the bot's token is cut again (${r.status})`);
expect(await bot.until((f) => f.at(-1)?.event === "closed", 5000), "and the stream of the old one is closed at once");
botToken = r.body.secret;

// a person shown out of the workspace: their token's stream ends with them
r = await call(sam, "POST", `${W}/tokens`, { name: "sam's ears", scopes: ["read"], days: 7 });
const samEars = listen(r.body.secret);
await samEars.until((f) => f[0]?.event === "ready");
r = await call(olga, "DELETE", `${W}/members/${sam.id}`);
expect(r.status === 200, `sam is shown out (${r.status})`);
expect(await samEars.until((f) => f.at(-1)?.event === "closed", 5000), "and the stream of his token is closed");

// --- the reference ------------------------------------------------------------------------
res = await fetch(`${base}/api/openapi.json`);
const doc = await res.json().catch(() => null);
expect(res.status === 200 && doc?.openapi === "3.1.0", `the instance serves its api's reference to anybody (${res.status})`);
expect(
  doc?.paths?.["/api/w/{workspace}/events"]?.get?.["x-piazza-token"] === "read" && doc?.paths?.["/api/w/{workspace}/bots"]?.post?.["x-piazza-token"] === "never",
  "and it says which routes a token reaches",
);
expect(!JSON.stringify(doc).includes(slug) && !JSON.stringify(doc).includes(olga.username), "it describes the api and names nothing of this instance's");
const fresh = listen(botToken);
expect(await fresh.until((f) => f[0]?.event === "ready"), "the bot's new token listens");
fresh.close();
done();
