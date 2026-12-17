// Workspaces brought in from Mattermost, from Discord and from Slack with its
// files, through the api, from the fixtures the Go tests read - checked
// against a running piazza with an instance admin named:
//   INSTANCE_ADMINS=moveadmin  bun probes/movein.ts http://localhost:5100
//
// Each export comes in whole and its report says what it left out; a team or
// a server is chosen by its name; an archive that is not what the page was
// told, a name outside the zip and a symbolic link are refused; a Slack token
// goes with the start of a Slack import only, and is never shown again.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { base, browser, call, cookieHeader, done, expect, origin, run, settle, type Client } from "./kit";

const password = "correct horse battery staple";

async function admin(): Promise<Client> {
  const c = await browser();
  c.username = "moveadmin";
  const made = await call(c, "POST", "/api/signup", { email: `moveadmin-${run}@example.test`, username: c.username, displayName: "Move admin", password });
  if (made.status === 201) {
    c.id = made.body.userId;
    return c;
  }
  const signed = await call(c, "POST", "/api/login", { username: c.username, password });
  if (signed.status !== 200) throw new Error(`the admin neither signs up nor in (${made.status}, ${signed.status})`);
  return c;
}

// a zip of stored entries, written by hand: names exactly as given; a mode
// of 0o120777 makes an entry a symbolic link as unzip reads one
function zipOf(entries: [string, string | Uint8Array, number?][]): Uint8Array {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const [name, content, mode] of entries) {
    const n = enc.encode(name);
    const data = typeof content === "string" ? enc.encode(content) : content;
    const crc = Bun.hash.crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, n.length, true);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, mode ? 0x0314 : 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(8, 0x0800, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, data.length, true);
    central.setUint32(24, data.length, true);
    central.setUint16(28, n.length, true);
    if (mode) central.setUint32(38, (mode << 16) >>> 0, true);
    central.setUint32(42, offset, true);
    locals.push(new Uint8Array(local.buffer), n, data);
    centrals.push(new Uint8Array(central.buffer), n);
    offset += 30 + n.length + data.length;
  }
  const size = centrals.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Uint8Array(Buffer.concat([...locals, ...centrals, new Uint8Array(end.buffer)]));
}

// the archive package's fixture, every file under its path
function fixture(dir: string, extra: [string, string][] = []): Uint8Array {
  const root = join(import.meta.dir, "..", "archive", "testdata", dir);
  const out: [string, Uint8Array][] = [];
  const walk = (at: string) => {
    for (const name of readdirSync(at).sort()) {
      const path = join(at, name);
      if (statSync(path).isDirectory()) walk(path);
      else out.push([relative(root, path).split("\\").join("/"), new Uint8Array(readFileSync(path))]);
    }
  };
  walk(root);
  return zipOf([...out, ...extra]);
}

async function put(c: Client, path: string, body: Uint8Array) {
  const headers: Record<string, string> = { origin, cookie: cookieHeader(c), "content-type": "application/octet-stream" };
  const csrf = c.cookies.get("borgo_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;
  const res = await fetch(base + path, { method: "PUT", headers, body: body as unknown as BodyInit });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function finished(c: Client, id: string) {
  for (let i = 0; i < 120; i++) {
    const r = await call(c, "GET", `/api/transfers/${id}`);
    if (r.body?.state === "done" || r.body?.state === "failed") return r.body;
    await settle(500);
  }
  return (await call(c, "GET", `/api/transfers/${id}`)).body;
}

let n = 0;
async function bringIn(c: Client, source: string, archive: Uint8Array, extra: { team?: string; slackToken?: string } = {}) {
  const address = `move-${++n}-${run}`;
  const made = await call(c, "POST", "/api/imports", { source, address, name: `Moved ${n}`, size: archive.length, team: extra.team });
  if (made.status !== 201) return { address, made, started: null, transfer: null };
  await put(c, `/api/imports/${made.body.id}?at=0`, archive);
  const started = await call(c, "POST", `/api/imports/${made.body.id}/start`, extra.slackToken ? { slackToken: extra.slackToken } : {});
  if (started.status !== 200) return { address, made, started, transfer: null };
  return { address, made, started, transfer: await finished(c, made.body.id) };
}

const skipped = (report: any, code: string) => (report?.skipped ?? []).find((s: any) => s.code === code)?.count ?? 0;

const boss = await admin();

// --- Mattermost -------------------------------------------------------------------------
const mm = await bringIn(boss, "mattermost", fixture("mattermost"));
let report = mm.transfer?.report;
expect(mm.transfer?.state === "done", `Mattermost's export comes in (${mm.made.status} ${mm.transfer?.error})`);
expect(report?.rooms === 6 && report?.messages === 8 && report?.files === 1 && report?.placeholders === 5, `with its rooms, posts, file and people (${JSON.stringify(report)})`);
expect(skipped(report, "mattermost-other-teams") === 2 && skipped(report, "mattermost-notices") === 1, "and says what of the other team and the notices it left out");
const M = `/api/w/${mm.address}`;
const mmRooms = (await call(boss, "GET", M)).body.channels as any[];
const square = mmRooms.find((c) => c.slug === "general");
expect(square?.name === "Town Square", "town square is general, under its name");
const squareSaid = (await call(boss, "GET", `${M}/channels/${square?.id}/messages`)).body.messages as any[];
expect(squareSaid.some((m) => m.body.startsWith("Welcome @bruno") && m.pinned), "the pinned welcome, its mention by the name here");
const other = await bringIn(boss, "mattermost", fixture("mattermost"), { team: "other" });
expect(other.transfer?.state === "done" && other.transfer?.report?.rooms === 2, `a team chosen by its name (${other.transfer?.error} ${JSON.stringify(other.transfer?.report)})`);
const nope = await bringIn(boss, "mattermost", fixture("mattermost"), { team: "nobody-has-it" });
expect(nope.transfer?.state === "failed" && /no team by that name/.test(nope.transfer?.error ?? ""), `a team the export does not hold is said so (${nope.transfer?.error})`);
const notMM = await bringIn(boss, "mattermost", fixture("discord"));
expect(notMM.transfer?.state === "failed" && /not Mattermost's bulk export/.test(notMM.transfer?.error ?? ""), `Discord's export is not taken for Mattermost's (${notMM.transfer?.error})`);
const outside = await bringIn(boss, "mattermost", zipOf([["import.jsonl", '{"type":"version","version":1}\n'], ["../../evil.txt", "x"]]));
expect(outside.transfer?.state === "failed" && /outside itself/.test(outside.transfer?.error ?? ""), `a name outside the zip is refused whole (${outside.transfer?.error})`);
const bomb = '{"type":"version","version":1}\n{"type":"post","post":{"team":"a","channel":"b","user":"c","message":"x","create_at":1,"reactions":[' + "{},".repeat(200_001) + "{}]}}\n";
const bombed = await bringIn(boss, "mattermost", zipOf([["import.jsonl", bomb]]));
expect(bombed.transfer?.state === "failed" && /more than this server takes/.test(bombed.transfer?.error ?? ""), `a line of empty reactions is refused by its count (${bombed.transfer?.error})`);
expect((await call(boss, "POST", "/api/imports", { source: "piazza", address: `x-${run}`, name: "X", size: 10, team: "acme" })).status === 400, "a team is for Mattermost and Discord only");

// --- Discord ----------------------------------------------------------------------------
const dc = await bringIn(boss, "discord", fixture("discord"));
report = dc.transfer?.report;
expect(dc.transfer?.state === "done", `a Discord server comes in (${dc.made.status} ${dc.transfer?.error})`);
expect(report?.rooms === 4 && report?.messages === 11 && report?.files === 1 && report?.matched === 0, `with its channels, messages, a file and nobody matched (${JSON.stringify(report)})`);
expect(skipped(report, "discord-other-servers") === 1 && skipped(report, "discord-files") === 2, "and says what it left out");
const D = `/api/w/${dc.address}`;
const sections = (await call(boss, "GET", `${D}/sections`)).body;
expect(JSON.stringify(sections).includes("Text Channels") && JSON.stringify(sections).includes("Voice"), `the categories are sections of the importer's sidebar (${JSON.stringify(sections).slice(0, 200)})`);
const link = await bringIn(boss, "discord", zipOf([["c.json", '{"guild":{"id":"1"},"channel":{"id":"2","name":"c"},"messages":[]}'], ["d.json", "/etc/passwd", 0o120777]]));
expect(link.transfer?.state === "failed" && /outside itself/.test(link.transfer?.error ?? ""), `a symbolic link is refused whole (${link.transfer?.error})`);

// --- Slack, with its files ----------------------------------------------------------------
const withFiles = await bringIn(boss, "slack", fixture("slack", [["__uploads/F0001/deck.pdf", "%PDF-1.4 the deck"]]));
report = withFiles.transfer?.report;
expect(withFiles.transfer?.state === "done" && report?.files === 1 && skipped(report, "slack-files") === 0, `a file beside Slack's export comes with it (${withFiles.transfer?.error} ${JSON.stringify(report)})`);
const badToken = await bringIn(boss, "slack", fixture("slack"), { slackToken: "not-a-token" });
expect(badToken.started?.status === 400 && badToken.started?.body?.field === "slackToken", `what is not a Slack token is refused before anything starts (${badToken.started?.status})`);
// started again without one, it runs as any other: one import at a time
expect((await call(boss, "POST", `/api/imports/${badToken.made.body.id}/start`, {})).status === 200, "and starts once it carries none");
expect((await finished(boss, badToken.made.body.id))?.state === "done", "and comes in");
const tokenElsewhere = await bringIn(boss, "discord", fixture("discord"), { slackToken: "xoxb-1111-2222-abcdefghij" });
expect(tokenElsewhere.started?.status === 400, `a Slack token is for Slack's export only (${tokenElsewhere.started?.status})`);
await call(boss, "POST", `/api/imports/${tokenElsewhere.made.body.id}/start`, {});
await finished(boss, tokenElsewhere.made.body.id);
const seen = await call(boss, "GET", "/api/imports");
expect(!JSON.stringify(seen.body).includes("xoxb-"), "no token is ever shown back");

done();
