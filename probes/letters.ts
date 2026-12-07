// What piazza writes to somebody away from the page is written in their
// language, checked against a running piazza:
//   bun probes/letters.ts http://localhost:3000
// the app is started with a mail relay this probe runs itself, on
// 127.0.0.1 and SMTP_PORT (2525 when it is not set):
//   RATE_LIMITS=0 PUBLIC_URL=http://localhost:3000 SMTP_HOST=127.0.0.1 SMTP_PORT=2525 MAIL_FROM=piazza@example.test
// The language is the one the account chose, else the one its browser asked
// for when last heard, else English; an invite to an address with no account
// is in the inviter's. What it may not do: let anybody set another account's
// language, keep a language piazza does not speak, or answer an api client
// in anything but English.
import { tables } from "../locales";
import { base, call, done, expect, run, type Client } from "./kit";

const it = tables.it;
const ja = tables.ja;
const es = tables.es;

// --- a mail relay that keeps what it is handed ---------------------------------
type Letter = { to: string; subject: string; body: string };
const letters: Letter[] = [];
const bytes = (run: string) => new TextDecoder().decode(Uint8Array.from(run.split("=").slice(1), (h) => parseInt(h, 16)));
const unquote = (raw: string) => raw.replace(/=\r?\n/g, "").replace(/((?:=[0-9A-F]{2})+)/g, bytes);
// a subject in another alphabet comes as =?utf-8?q?...?= words
const header = (raw: string) =>
  raw
    .replace(/\?=\s+=\?/g, "?==?")
    .replace(/=\?utf-8\?q\?(.*?)\?=/gi, (_, words: string) => words.replace(/_/g, " ").replace(/((?:=[0-9A-F]{2})+)/g, bytes));

Bun.listen<{ buffer: string; data: boolean }>({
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
          const head = raw.slice(0, split).replace(/\r\n[ \t]+/g, " ");
          letters.push({
            to: /^To: .*?<?([^<>\s]+@[^<>\s]+)>?\s*$/m.exec(head)?.[1] ?? "",
            subject: header(/^Subject: (.*)$/m.exec(head)?.[1] ?? ""),
            body: unquote(raw.slice(split + 4)).replace(/\r\n/g, "\n"),
          });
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

async function letterTo(address: string, after: number) {
  for (let i = 0; i < 100; i++) {
    const found = letters.slice(after).find((l) => l.to === address);
    if (found) return found;
    await Bun.sleep(100);
  }
  return null;
}

// --- people ----------------------------------------------------------------------
type Person = Client & { email: string };
const password = "correct horse battery staple";

// signs up as the page does, with the language the page was asked in, and
// waits for the letter that confirms the address: a letter looked for
// after this one is not taken for it
async function signup(name: string, language?: unknown): Promise<Person & { verify: Letter | null }> {
  const c: Person = { cookies: new Map(), name, id: 0, username: `${name}${run}`, email: `${name}${run}@example.test` };
  await call(c, "GET", "/login");
  const mark = letters.length;
  const res = await call(c, "POST", "/api/signup", { email: c.email, username: c.username, displayName: name, password, ...(language === undefined ? {} : { language }) });
  if (res.status >= 300) throw new Error(`signup ${name}: ${res.status} ${JSON.stringify(res.body)}`);
  c.id = res.body.userId;
  return { ...c, verify: await letterTo(c.email, mark) };
}

// opens the link of that letter, as its owner would
async function confirm(c: Person & { verify: Letter | null }) {
  const token = /\/verify\/([a-f0-9]{48,})/.exec(c.verify?.body ?? "")?.[1] ?? "";
  const nobody: Client = { cookies: new Map(), name: "", id: 0, username: "" };
  await call(nobody, "GET", "/login");
  return call(nobody, "POST", `/api/verify/${token}`);
}

const forgot = (c: Person) => call(c, "POST", "/api/password/forgot", { email: c.email });

const check = await fetch(`${base}/api/instance`).then((r) => r.json());
if (!check.mail) {
  console.log("this probe needs the app started with a mail relay: see the top of the file");
  process.exit(1);
}

// --- the letters of an account that asked in Italian --------------------------------
const ana = await signup("ana", "it");
const verify = ana.verify;
expect(verify?.subject === it["Confirm your address on piazza"], `the letter that confirms the address of an Italian sign-up is Italian (${verify?.subject})`);
expect((verify?.body ?? "").includes(it["confirm that this address is yours by opening this link:"]) && /\/verify\/[a-f0-9]{48,}/.test(verify?.body ?? ""), "its text too, with its link");

let mark = letters.length;
expect((await forgot(ana)).status === 200, "a reset is asked for");
const reset = await letterTo(ana.email, mark);
expect(reset?.subject === it["Reset your piazza password"], `the reset letter of an Italian account is Italian (${reset?.subject})`);
expect(
  (reset?.body ?? "").startsWith(it["Ciao {name},"].replace("{name}", "ana")) &&
    (reset?.body ?? "").includes(it["The link works once, for an hour. If it was not you, ignore this letter: the password stays as it is."]) &&
    /\/reset\/[a-f0-9]{48,}/.test(reset?.body ?? ""),
  "from its first word to its link",
);
expect(!(reset?.body ?? "").includes("somebody, hopefully you"), "with no English left in it");

// --- the choice in settings, and the browser heard there ---------------------------
expect((await call(ana, "PUT", "/api/profile/language", { language: "", browser: "ja" })).status === 200, "following the browser, from a browser that asks for Japanese");
mark = letters.length;
await forgot(ana);
expect((await letterTo(ana.email, mark))?.subject === ja["Reset your piazza password"], "the next letter is Japanese");
expect((await call(ana, "PUT", "/api/profile/language", { language: "es", browser: "ja" })).status === 200, "Spanish chosen, from the same browser");
mark = letters.length;
await forgot(ana);
expect((await letterTo(ana.email, mark))?.subject === es["Reset your piazza password"], "what is chosen comes before what the browser asks");

// --- what is not a language ---------------------------------------------------------
const bad = await call(ana, "PUT", "/api/profile/language", { language: "xx" });
expect(bad.status === 400 && bad.body?.field === "language", "a language piazza is not written in is refused");
expect(bad.body?.error === "piazza is not written in that language yet", "in English, for whoever calls the api");
expect((await call(ana, "PUT", "/api/profile/language", { language: "", browser: "../../etc/passwd" })).status === 200, "a browser's language that is not one is not refused...");
mark = letters.length;
await forgot(ana);
expect((await letterTo(ana.email, mark))?.subject === ja["Reset your piazza password"], "...and not kept: the browser heard before stays");

const odd = await signup("odd", "<script>");
mark = letters.length;
await forgot(odd);
expect((await letterTo(odd.email, mark))?.subject === "Reset your piazza password", "a sign-up asking in a language piazza does not speak is written to in English");
const plain = await signup("plain");
mark = letters.length;
await forgot(plain);
expect((await letterTo(plain.email, mark))?.subject === "Reset your piazza password", "and so is one that said nothing");

// nobody sets another account's language: the route has no account to name
const stranger: Person = { cookies: new Map(), name: "", id: 0, username: "", email: "" };
await call(stranger, "GET", "/login");
expect((await call(stranger, "PUT", "/api/profile/language", { language: "it" })).status === 401, "signed out, no language is set");
await call(plain, "PUT", "/api/profile/language", { language: "it", id: ana.id, userId: ana.id });
mark = letters.length;
await forgot(ana);
expect((await letterTo(ana.email, mark))?.subject === ja["Reset your piazza password"], "a choice that names another account changes only its own");

// --- api clients are answered in English, whatever their browser asks ---------------
const refused = await call(stranger, "POST", "/api/password/forgot", { email: "not an address" }, { "accept-language": "it-IT,it;q=0.9" });
expect(refused.status === 400 && refused.body?.error === "that does not look like an email address", "a refusal is the api's English, for the page to translate");

// --- an invite: the address's own language, else the inviter's ----------------------
const host = await signup("host", "it");
expect((await confirm(host)).status === 200, "an Italian confirms the address");
const slug = `letters-${run}`;
expect((await call(host, "POST", "/api/workspaces", { slug, name: "Lettere" })).status === 201, "an Italian opens a workspace");
const nobody = `nobody${run}@example.test`;
mark = letters.length;
const sent = await call(host, "POST", `/api/w/${slug}/invites`, { role: "member", email: nobody });
expect(sent.status === 201 && sent.body?.sent === true, "and invites an address with no account");
const invite = await letterTo(nobody, mark);
const subject = it["{by} invites you to {workspace} on piazza"].replace("{by}", "host").replace("{workspace}", "Lettere");
expect(invite?.subject === subject, `the invite is in the inviter's language (${invite?.subject})`);
expect((invite?.body ?? "").includes(it["Walk in through this link:"]) && (invite?.body ?? "").includes(it.member), "its text, and the role, too");
mark = letters.length;
await call(host, "POST", `/api/w/${slug}/invites`, { role: "member", email: odd.email });
expect((await letterTo(odd.email, mark))?.subject === "host invites you to Lettere on piazza", "an address with an account is invited in that account's language");

done();
