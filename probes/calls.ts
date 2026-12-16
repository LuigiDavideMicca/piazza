// words that call somebody, and the letter a day, checked against a running
// piazza started as probes/instance.ts asks (mail to 127.0.0.1:2525):
//   bun probes/calls.ts http://localhost:5100
// It keeps the relay itself, and reaches into the database in .env to move
// messages into the past and to confirm an address.
import { sql } from "bun";
import { call, done, expect, user, workspace } from "./kit";

type Letter = { to: string; subject: string; body: string };
const letters: Letter[] = [];
const unquote = (raw: string) =>
  raw.replace(/=\r?\n/g, "").replace(/((?:=[0-9A-F]{2})+)/g, (run) => new TextDecoder().decode(Uint8Array.from(run.split("=").slice(1), (h) => parseInt(h, 16))));
const relay = Bun.listen<{ buffer: string; data: boolean }>({
  hostname: "127.0.0.1",
  port: Number(process.env.SMTP_PORT ?? 2525),
  socket: {
    open(socket) {
      socket.data = { buffer: "", data: false };
      socket.write("220 probe ready\r\n");
    },
    data(socket, chunk) {
      const state = socket.data;
      state.buffer += chunk.toString();
      for (;;) {
        if (state.data) {
          const end = state.buffer.indexOf("\r\n.\r\n");
          if (end < 0) return;
          const raw = state.buffer.slice(0, end);
          state.buffer = state.buffer.slice(end + 5);
          state.data = false;
          const split = raw.indexOf("\r\n\r\n");
          const head = raw.slice(0, split);
          letters.push({ to: /^To: .*?<?([^<>\s]+@[^<>\s]+)>?\s*$/m.exec(head)?.[1] ?? "", subject: /^Subject: (.*)$/m.exec(head)?.[1] ?? "", body: unquote(raw.slice(split + 4)) });
          socket.write("250 kept\r\n");
          continue;
        }
        const line = state.buffer.indexOf("\r\n");
        if (line < 0) return;
        const command = state.buffer.slice(0, line).toUpperCase();
        state.buffer = state.buffer.slice(line + 2);
        if (command.startsWith("EHLO")) socket.write("250 probe\r\n");
        else if (command.startsWith("DATA")) {
          state.data = true;
          socket.write("354 go on\r\n");
        } else if (command.startsWith("QUIT")) {
          socket.write("221 bye\r\n");
          socket.end();
        } else socket.write("250 ok\r\n");
      }
    },
  },
});

const olga = await user("olga");
const marco = await user("marco");
const nina = await user("nina");
// with mail on, an address is confirmed before a workspace is opened: confirmed here, by hand
await sql`update users set email_verified_at = now() where id in (${olga.id}, ${marco.id}, ${nina.id})`;
const { W, general } = await workspace("cl", "Calls", olga, [[marco, "member"], [nina, "member"]]);
const G = `${W}/channels/${general.id}`;
const waits = async (who: typeof olga) => ((await call(who, "GET", `${W}/inbox`)).body.items as any[]).map((i) => i.message.body);

// --- words that call -----------------------------------------------------------------
let r = await call(marco, "PUT", `${W}/keywords`, { words: ["Invoice", " purchase order ", "invoice", ""] });
expect(r.status === 200 && JSON.stringify(r.body.words) === '["invoice","purchase order"]', `words are kept once each, in small letters (${JSON.stringify(r.body.words)})`);
for (const [what, words] of [["two letters", ["ab"]], ["twenty-one", Array.from({ length: 21 }, (_, i) => `word${i}`)], ["a line break", ["two\nlines"]]] as const) {
  r = await call(marco, "PUT", `${W}/keywords`, { words });
  expect(r.status === 400, `not ${what} (${r.status})`);
}
r = await call(nina, "GET", `${W}/keywords`);
expect(r.body.words.length === 0, "they are one person's own");
await call(marco, "POST", `${G}/read`);
await call(olga, "POST", `${G}/messages`, { body: "The INVOICE for March is in" });
await call(olga, "POST", `${G}/messages`, { body: "three invoices are late" });
await call(olga, "POST", `${G}/messages`, { body: "a purchase order came, at last" });
let waiting = await waits(marco);
expect(waiting.includes("The INVOICE for March is in") && waiting.includes("a purchase order came, at last"), "a message that says one of his words waits for him as if it named him");
expect(!waiting.includes("three invoices are late"), "a longer word that only contains his does not");
expect((await waits(nina)).length === 0, "and nobody else is called by them");
await call(marco, "POST", `${G}/read`);
await call(marco, "POST", `${G}/messages`, { body: "my own invoice" });
expect(!(await waits(marco)).includes("my own invoice"), "nobody is called by what they say themselves");
await call(marco, "PUT", `${W}/keywords`, { words: [] });
await call(olga, "POST", `${G}/messages`, { body: "another invoice" });
expect(!(await waits(marco)).includes("another invoice"), "taken away, a word calls no more");

// --- a letter a day ----------------------------------------------------------------------
await call(nina, "POST", `${G}/read`);
await call(marco, "POST", `${G}/read`);
const a = (await call(olga, "POST", `${G}/messages`, { body: "said while nina was away" })).body;
const b = (await call(olga, "POST", `${G}/messages`, { body: "and this too" })).body;
const dm = (await call(olga, "POST", `${W}/dms`, { userId: nina.id })).body;
const c = (await call(olga, "POST", `${W}/channels/${dm.id}/messages`, { body: "a word in private" })).body;
await sql`update messages set created_at = now() - interval '10 minutes' where id in (${a.id}, ${b.id}, ${c.id})`;
await sql`update channel_members set last_read_at = now() - interval '20 minutes' where user_id in (${nina.id}, ${marco.id})`;
r = await call(nina, "GET", "/api/profile");
expect(r.body.digest === false, "nobody is written to who did not ask");
r = await call(nina, "PUT", "/api/profile/digest", { on: true });
expect(r.status === 200 && r.body.on === true, `nina asks for the letter (${r.status})`);
console.log("... waiting for the clock");
let letter: Letter | undefined;
for (let i = 0; i < 300 && !letter; i++) {
  letter = letters.find((l) => l.to === `${nina.username}@example.test` && /waiting for you/.test(l.subject));
  await Bun.sleep(100);
}
expect(letter?.subject === "3 messages are waiting for you", `a letter says how much waits (${letter?.subject})`);
expect(/Calls · #general: 2/.test(letter?.body ?? "") && /Calls · a conversation with you: 1/.test(letter?.body ?? "") && new RegExp(`/w/cl-[a-z0-9]+/c/${general.id}`).test(letter?.body ?? ""), "room by room, with the way there");
expect(!/said while nina was away|a word in private/.test(letter?.body ?? ""), "and nothing of what was said: a mailbox is not a room");
expect(!letters.some((l) => l.to === `${marco.username}@example.test` && /waiting for you/.test(l.subject)), "whoever did not ask got none");
const count = letters.filter((l) => l.to === `${nina.username}@example.test` && /waiting for you/.test(l.subject)).length;
await call(olga, "POST", `${G}/messages`, { body: "more, a moment later" });
await Bun.sleep(17_000);
expect(letters.filter((l) => l.to === `${nina.username}@example.test` && /waiting for you/.test(l.subject)).length === count, "the next one is tomorrow's, whatever is said today");
// with nothing waiting, no letter
r = await call(marco, "POST", `${G}/read`);
await sql`update channel_members set last_read_at = now() where user_id = ${marco.id}`;
await call(marco, "PUT", "/api/profile/digest", { on: true });
await Bun.sleep(17_000);
expect(!letters.some((l) => l.to === `${marco.username}@example.test` && /waiting for you/.test(l.subject)), "somebody who has read everything is not written to");
relay.stop(true);
done();
