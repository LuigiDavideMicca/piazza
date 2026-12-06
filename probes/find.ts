// search - its order, its phrases, its filters, the scripts it reads and the
// rooms it keeps out of - and the list of files, checked against a running
// piazza:  bun probes/find.ts http://localhost:5100
import { call, done, expect, user, workspace } from "./kit";

const olga = await user("olga");
const marco = await user("marco");
const gina = await user("gina");
const { W, general } = await workspace("fd", "Find", olga, [[marco, "member"], [gina, "guest"]]);
const G = `${W}/channels/${general.id}`;
const board = (await call(olga, "POST", `${W}/channels`, { slug: "board", name: "The Board", kind: "private", topic: "" })).body;
const B = `${W}/channels/${board.id}`;
const upload = async (who: typeof olga, room: string, name: string, text: string) => {
  const form = new FormData();
  form.set("file", new File([text], name, { type: "text/plain" }));
  return (await call(who, "POST", `${room}/attachments`, form)).body.id as string;
};
await call(olga, "POST", `${G}/messages`, { body: "the budget for march" });
await call(marco, "POST", `${G}/messages`, { body: "the budget is late, see https://example.com/sheet" });
await call(marco, "POST", `${G}/messages`, { body: "the budget, attached", attachments: [await upload(marco, G, "budget-march.txt", "numbers")] });
await call(olga, "POST", `${B}/messages`, { body: "the budget the board must not leak", attachments: [await upload(olga, B, "budget-secret.txt", "40")] });
await call(olga, "POST", `${G}/messages`, { body: "nothing to do with money" });
const find = async (who: typeof olga, q: string) => (await call(who, "GET", `${W}/search?q=${encodeURIComponent(q)}`)).body;
const bodies = (r: any) => (r.hits as any[]).map((h) => h.message.body);

let r = await find(olga, "budget");
expect(r.hits.length === 4, `words alone find every message that has them (${r.hits.length})`);
r = await find(olga, `budget from:${marco.username}`);
expect(r.hits.length === 2 && bodies(r).every((b: string) => b.includes("late") || b.includes("attached")), `from: keeps one person's (${r.hits.length})`);
r = await find(olga, `budget from:@${marco.username.toUpperCase()}`);
expect(r.hits.length === 2, `with or without the @, in any case (${r.hits.length})`);
r = await find(olga, "budget in:board");
expect(r.hits.length === 1 && bodies(r)[0].includes("leak"), `in: keeps one room's, by its address (${r.hits.length})`);
r = await find(olga, "budget in:#general has:file");
expect(r.hits.length === 1 && r.hits[0].message.attachments.length === 1 && r.hits[0].message.attachments[0].filename === "budget-march.txt", `has:file keeps what carries a file, and shows it (${r.hits.length})`);
r = await find(olga, "budget has:link");
expect(r.hits.length === 1 && bodies(r)[0].includes("https://"), `has:link keeps what points somewhere (${r.hits.length})`);
r = await find(olga, "has:file");
expect(r.hits.length === 2, `a filter alone is a search (${r.hits.length})`);
const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
const today = new Date().toISOString().slice(0, 10);
r = await find(olga, `budget after:${tomorrow}`);
expect(r.hits.length === 0, `after: a day that has not come finds nothing (${r.hits.length})`);
r = await find(olga, `budget before:${tomorrow} after:${today}`);
expect(r.hits.length === 4, `between today and tomorrow, everything said today (${r.hits.length})`);
r = await find(olga, "from:the top");
expect(r.hits.length === 0 && !("error" in r), "a filter naming nobody finds nothing, and is no error");
r = await find(olga, "re: budget");
expect(r.hits.length === 0, `what is not a filter is looked for as written (${r.hits.length})`);
r = await find(marco, "budget in:board");
expect(r.hits.length === 0, `a filter is not a way into a room one cannot read (${r.hits.length})`);
r = await find(marco, "budget has:file");
expect(r.hits.length === 1, `nor to its files (${r.hits.length})`);

// --- people and files beside the messages ---
r = await find(olga, "marco");
expect(r.people.length === 1 && r.people[0].id === marco.id, `a name finds the person (${r.people.length})`);
r = await find(olga, "budget");
expect(r.files.length === 2 && r.files.some((f: any) => f.file.filename === "budget-secret.txt"), `words find files by their name (${r.files.length})`);
r = await find(marco, "budget");
expect(r.files.length === 1 && r.files[0].file.filename === "budget-march.txt", `only where one can read (${r.files.length})`);
r = await find(gina, "olga");
expect(r.people.length === 0, `a guest finds nobody they do not share a room with (${r.people.length})`);

// --- the best match first ---
const say = async (who: typeof olga, room: string, body: string) => (await call(who, "POST", `${room}/messages`, { body })).body.id as number;
const ids = (r: any) => (r.hits as any[]).map((h) => h.message.id as number);
const scattered = await say(olga, G, "quarterly numbers were sent, and the report is final");
const inARow = await say(marco, G, "about the quarterly report, it is final");
const later = await say(olga, G, "report: nothing is quarterly here, and nothing is final");
r = await find(olga, "quarterly report");
expect(r.hits.length === 3 && r.sort === "relevance", `every word, in any order, finds a message (${r.hits.length}, ${r.sort})`);
expect(ids(r)[0] === inARow, `the words in a row come before the same words scattered in a newer message (${bodies(r)[0]})`);
expect(JSON.stringify(r.terms) === JSON.stringify(["quarterly", "report"]), `the answer says the terms it looked for (${JSON.stringify(r.terms)})`);
r = await find(olga, "REPORT Quarterly");
expect(r.hits.length === 3, `in any case (${r.hits.length})`);
r = await find(olga, "quarterly report missing");
expect(r.hits.length === 0, `a word that is nowhere finds nothing, whatever the others find (${r.hits.length})`);
r = await find(olga, '"quarterly report"');
expect(r.hits.length === 1 && ids(r)[0] === inARow && r.terms[0] === "quarterly report", `between quotes, only the words in a row (${r.hits.length})`);
r = await find(olga, "“quarterly report” final");
expect(r.hits.length === 1 && ids(r)[0] === inARow, `with the quotes a phone writes, and a word beside them (${r.hits.length})`);
r = await find(olga, '"report quarterly"');
expect(r.hits.length === 0, `in the order they were typed (${r.hits.length})`);
r = await find(olga, '"from:olga"');
expect(r.hits.length === 0, `between quotes a filter is words (${r.hits.length})`);
r = await find(olga, "quarterly report sort:new");
expect(r.sort === "new" && JSON.stringify(ids(r)) === JSON.stringify([later, inARow, scattered]), `sort:new puts the newest first (${ids(r)})`);
r = await find(olga, "quarterly sort:new report sort:relevance");
expect(r.sort === "relevance" && ids(r)[0] === inARow, `and sort:relevance the best (${r.sort})`);
r = await find(olga, "has:file");
expect(r.sort === "new", `a filter alone has nothing to weigh by, and is newest first (${r.sort})`);

const older = await say(olga, G, "zebra crossing ahead");
const newer = await say(marco, G, "zebra crossing ahead");
r = await find(olga, "zebra");
expect(JSON.stringify(ids(r)) === JSON.stringify([newer, older]), `of two that match alike, the newer comes first (${ids(r)})`);
r = await find(olga, "ＺＥＢＲＡ");
expect(r.hits.length === 2 && r.terms[0] === "zebra", `wide letters are the letters (${r.hits.length}, ${r.terms[0]})`);
const whole = await say(olga, G, "the voucher came this morning");
const part = await say(olga, G, "vouchers are many this morning");
r = await find(olga, "voucher");
expect(JSON.stringify(ids(r)) === JSON.stringify([whole, part]), `a word of its own comes before a part of a longer one, and both are found (${ids(r)})`);
const short = await say(olga, G, "kumquat");
await say(olga, G, "somebody said a kumquat is a small fruit that looks like an orange and is eaten whole, peel and all");
r = await find(olga, "kumquat");
expect(ids(r)[0] === short && r.hits.length === 2, `a message that is the word comes before one that mentions it (${ids(r)})`);
await say(olga, G, "anna karenina");
r = await find(olga, "nana");
expect(r.hits.length === 0, `letters that are all there, and not in that order, are not the word (${r.hits.length})`);
await say(olga, G, "the first line ends with alpha\nbeta starts the second");
r = await find(olga, '"alpha beta"');
expect(r.hits.length === 1, `a line break is a space (${r.hits.length})`);
r = await find(olga, "c++");
expect(r.hits.length === 0 && !("error" in r), "signs are looked for as signs");
await say(olga, G, "is it c++ or c#?");
r = await find(olga, "c++");
expect(r.hits.length === 1, `and found (${r.hits.length})`);

// --- scripts that put no space between words, and questions of one character ---
const zh = await say(olga, G, "明天的预算会议改到三点");
await say(olga, G, "我们需要新的计划");
const ja = await say(olga, G, "今日の会議は予算の話です");
await say(olga, G, "リリースは明日です");
const ko = await say(olga, G, "내일 회의 예산 보고서 확인 부탁드립니다");
const mixed = await say(olga, G, "release リリース v2 の予算 budget2026 确认");
const wide = await say(olga, G, "ＡＢＣ商事 の ｶﾞｲﾄﾞ");
r = await find(olga, "预算");
expect(r.hits.length === 1 && ids(r)[0] === zh, `two characters of Chinese find the message they are in (${r.hits.length})`);
r = await find(olga, "算");
expect(r.hits.length === 3 && ids(r).includes(zh) && ids(r).includes(ja) && ids(r).includes(mixed), `one character finds every message that has it (${r.hits.length})`);
r = await find(olga, "の");
expect(r.hits.length === 3 && ids(r).includes(ja) && ids(r).includes(mixed) && ids(r).includes(wide), `one character of Japanese (${r.hits.length})`);
r = await find(olga, "予算の話");
expect(r.hits.length === 1 && ids(r)[0] === ja, `a piece of a sentence, found where it stands whole (${r.hits.length})`);
r = await find(olga, "予算　会議");
expect(r.hits.length === 1 && ids(r)[0] === ja && r.terms.length === 2, `the wide space parts two terms (${r.hits.length}, ${r.terms.length})`);
r = await find(olga, "会議予算");
expect(r.hits.length === 0, `and without it they are one, which is nowhere (${r.hits.length})`);
r = await find(olga, "리리");
expect(r.hits.length === 0, `characters that are not there find nothing (${r.hits.length})`);
r = await find(olga, "회의");
expect(r.hits.length === 1 && ids(r)[0] === ko, `a word of Korean (${r.hits.length})`);
r = await find(olga, "보고");
expect(r.hits.length === 1 && ids(r)[0] === ko, `and a part of one (${r.hits.length})`);
r = await find(olga, "release 予算");
expect(r.hits.length === 1 && ids(r)[0] === mixed, `a word of one script and a word of another (${r.hits.length})`);
r = await find(olga, "リリース");
expect(r.hits.length === 2 && ids(r).includes(mixed), `katakana (${r.hits.length})`);
r = await find(olga, "ﾘﾘｰｽ");
expect(r.hits.length === 2 && r.terms[0] === "リリース", `typed narrow, found wide (${r.hits.length})`);
r = await find(olga, "abc商事");
expect(r.hits.length === 1 && ids(r)[0] === wide, `written wide, found narrow (${r.hits.length})`);
r = await find(olga, "ガイド");
expect(r.hits.length === 1 && ids(r)[0] === wide, `and the narrow katakana by the wide (${r.hits.length})`);
r = await find(olga, "budget2026 确认 sort:new");
expect(r.hits.length === 1 && ids(r)[0] === mixed, `newest first reads them the same (${r.hits.length})`);
r = await find(olga, "😀");
expect(r.hits.length === 0 && !("error" in r), "a face nobody sent finds nothing");
await say(olga, G, "done 😀 and 😃");
r = await find(olga, "😀");
expect(r.hits.length === 1, `and one that was sent is found, alone (${r.hits.length})`);
r = await find(olga, "z");
expect(r.hits.length === 2 && bodies(r).every((b: string) => b.includes("zebra")), `one letter is a search (${r.hits.length})`);

// --- a page at a time, in either order ---
const many: number[] = [];
for (let i = 0; i < 45; i++) many.push(await say(i % 2 ? olga : marco, G, `pagination ${"filler ".repeat(i % 7)}item`));
let first = await find(olga, "pagination");
expect(first.hits.length === 40 && first.hasMore && typeof first.next === "string" && first.next.length > 0, `forty of the best, and where the rest starts (${first.hits.length})`);
await say(olga, G, "pagination");
let second = (await call(olga, "GET", `${W}/search?q=pagination&from=${encodeURIComponent(first.next)}`)).body;
let seen = new Set([...ids(first), ...ids(second)]);
expect(second.hits.length === 5 && !second.hasMore && seen.size === 45 && many.every((id) => seen.has(id)), `the second page is the rest: none twice, none missing, whatever was said meanwhile (${second.hits.length}, ${seen.size})`);
r = await call(olga, "GET", `${W}/search?q=pagination&from=nonsense`);
expect(r.status === 400, `a place to start that is none is refused (${r.status})`);
first = await find(olga, "pagination sort:new");
second = (await call(olga, "GET", `${W}/search?q=${encodeURIComponent("pagination sort:new")}&before=${ids(first)[39]}`)).body;
seen = new Set([...ids(first), ...ids(second)]);
expect(first.hits.length === 40 && first.next === "" && second.hits.length === 6 && seen.size === 46, `newest first pages by the last id (${first.hits.length}, ${second.hits.length})`);
second = (await call(olga, "GET", `${W}/search?q=pagination&before=${ids(first)[39]}`)).body;
expect(second.sort === "new" && second.hits.length === 6, `and a page asked by an id is newest first, as it was before there was another order (${second.sort})`);

// --- nobody finds what they may not read ---
await say(olga, B, "zanzibar is where the board meets, quarterly");
await say(olga, B, "机密预算 董事会");
for (const q of ["zanzibar", "zanzibar sort:new", '"the board meets"', "zanzi", "z", "机密", "密", "董事会 机密", "quarterly in:board", "from:" + olga.username + " zanzibar", "zanzibar has:link", "in:board"]) {
  r = await find(marco, q);
  expect(!bodies(r).some((b: string) => b.includes("zanzibar") || b.includes("机密")), `a member outside a private room does not find it with ${q}`);
}
r = await find(olga, "zanzibar");
expect(r.hits.length === 1, `its members do (${r.hits.length})`);
r = await find(olga, "机密");
expect(r.hits.length === 1, `in any script (${r.hits.length})`);
r = await find(marco, "quarterly");
expect(r.hits.length === 3, `and the member finds the rest (${r.hits.length})`);
for (const q of ["quarterly", "zebra sort:new", "算", "の", "z", '"quarterly report"', "has:file", "in:general", "pagination"]) {
  r = await find(gina, q);
  expect(r.hits.length === 0 && r.files.length === 0, `a guest in no room finds nothing with ${q} (${r.hits.length})`);
}
const lobby = (await call(olga, "POST", `${W}/channels`, { slug: "lobby", name: "Lobby", kind: "public", topic: "" })).body;
await call(olga, "POST", `${W}/channels/${lobby.id}/members`, { userId: gina.id });
const forGuests = await say(olga, `${W}/channels/${lobby.id}`, "the quarterly visit is on monday 预算");
for (const q of ["quarterly", "quarterly sort:new", "预算", "算", "q"]) {
  r = await find(gina, q);
  expect(r.hits.length === 1 && ids(r)[0] === forGuests, `a guest finds only what is in their rooms with ${q} (${r.hits.length})`);
}
r = await find(gina, "zanzibar");
expect(r.hits.length === 0, `and nothing of a private one (${r.hits.length})`);
const dm = (await call(olga, "POST", `${W}/dms`, { userId: marco.id })).body;
await say(olga, `${W}/channels/${dm.id}`, "between us: zucchini 预算");
r = await find(marco, "zucchini");
expect(r.hits.length === 1 && r.hits[0].channelKind === "dm", `a conversation is found by the two who are in it (${r.hits.length})`);
r = await find(gina, "zucchini");
expect(r.hits.length === 0, `and by nobody else (${r.hits.length})`);
const other = await workspace("fe", "Elsewhere", marco);
await call(marco, "POST", `${other.W}/channels/${other.general.id}/messages`, { body: "zucchini quarterly, in another workspace 预算" });
r = await find(olga, "zucchini");
expect(r.hits.length === 1 && r.hits[0].channelKind === "dm", `a search stays in its workspace (${r.hits.length})`);
r = await call(olga, "GET", `${other.W}/search?q=zucchini`);
expect(r.status === 403 || r.status === 404, `and a workspace one is not in is not searched (${r.status})`);
const gone = await say(olga, G, "zeppelin overhead");
await call(olga, "DELETE", `${G}/messages/${gone}`);
r = await find(olga, "zeppelin");
expect(r.hits.length === 0, `a message that was deleted is not found (${r.hits.length})`);
const edited = await say(olga, G, "zinnia in the garden");
await call(olga, "PATCH", `${G}/messages/${edited}`, { body: "dahlia in the garden" });
r = await find(olga, "zinnia");
const now = await find(olga, "dahlia");
expect(r.hits.length === 0 && now.hits.length === 1, `one that was edited is found by what it says now (${r.hits.length}, ${now.hits.length})`);

// --- the list of files ---
r = (await call(olga, "GET", `${W}/files`)).body;
expect(r.files.length === 2 && r.files[0].by === "olga" && r.files[0].channelName === "The Board" && r.files[0].messageId > 0, `the files of a workspace, newest first, with who said them and where (${r.files.length})`);
r = (await call(olga, "GET", `${W}/files?channel=${general.id}`)).body;
expect(r.files.length === 1 && r.files[0].file.filename === "budget-march.txt", `or of one room (${r.files.length})`);
r = (await call(marco, "GET", `${W}/files`)).body;
expect(r.files.length === 1, `to each what they can read (${r.files.length})`);
r = (await call(marco, "GET", `${W}/files?channel=${board.id}`)).body;
expect(r.files.length === 0, `asking for a room one cannot read lists nothing (${r.files.length})`);
r = (await call(gina, "GET", `${W}/files`)).body;
expect(r.files.length === 0, `a guest in no room sees none (${r.files.length})`);
const waiting = await upload(marco, G, "never-sent.txt", "x");
r = (await call(marco, "GET", `${W}/files`)).body;
expect(!r.files.some((f: any) => f.file.id === waiting), "a file uploaded and not yet sent is not listed");
done();
