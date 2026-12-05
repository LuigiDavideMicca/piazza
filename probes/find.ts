// search with its filters, and the list of files, checked against a running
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
