// A workspace carried out and brought back in, and one brought in from Slack,
// from an attacker's side - checked against a running piazza with an
// instance admin named:
//   INSTANCE_ADMINS=dataadmin  bun probes/data.ts http://localhost:5100
//
// Who may export (an owner, of their own workspace), who may download it
// (the one who asked, once), who may import (an instance admin, as it
// ships), that an import makes a new workspace and never writes into one
// that exists, that a hostile archive is refused whole, and that nobody
// reads somebody else's transfer.
import { base, browser, call, cookieHeader, done, expect, origin, run, settle, user, workspace, type Client } from "./kit";

const password = "correct horse battery staple";

async function admin(): Promise<Client> {
  const c = await browser();
  c.username = "dataadmin";
  const made = await call(c, "POST", "/api/signup", { email: `dataadmin-${run}@example.test`, username: c.username, displayName: "Data admin", password });
  if (made.status === 201) {
    c.id = made.body.userId;
    return c;
  }
  const signed = await call(c, "POST", "/api/login", { username: c.username, password });
  if (signed.status !== 200) throw new Error(`the data admin neither signs up nor in (${made.status}, ${signed.status})`);
  return c;
}

// a zip of stored entries, written by hand: names exactly as given, ../ included
function zipOf(entries: [string, string | Uint8Array][]): Uint8Array {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const n = enc.encode(name);
    const data = typeof content === "string" ? enc.encode(content) : content;
    const crc = Bun.hash.crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, n.length, true);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, data.length, true);
    central.setUint32(24, data.length, true);
    central.setUint16(28, n.length, true);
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

async function put(c: Client, path: string, body: Uint8Array) {
  const headers: Record<string, string> = { origin, cookie: cookieHeader(c), "content-type": "application/octet-stream" };
  const csrf = c.cookies.get("borgo_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;
  const res = await fetch(base + path, { method: "PUT", headers, body: body as unknown as BodyInit });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function raw(c: Client, path: string) {
  const res = await fetch(base + path, { headers: { origin, cookie: cookieHeader(c) } });
  return { status: res.status, bytes: new Uint8Array(await res.arrayBuffer()), type: res.headers.get("content-type") ?? "" };
}

async function finished(c: Client, id: string) {
  for (let i = 0; i < 120; i++) {
    const r = await call(c, "GET", `/api/transfers/${id}`);
    if (r.body?.state === "done" || r.body?.state === "failed") return r.body;
    await settle(500);
  }
  return (await call(c, "GET", `/api/transfers/${id}`)).body;
}

// an import, sent in two pieces, started, and waited for
async function bringIn(c: Client, source: string, address: string, archive: Uint8Array) {
  const made = await call(c, "POST", "/api/imports", { source, address, name: `Brought ${address}`, size: archive.length });
  if (made.status !== 201) return { made, transfer: null };
  const half = Math.floor(archive.length / 2);
  await put(c, `/api/imports/${made.body.id}?at=0`, archive.slice(0, half));
  await put(c, `/api/imports/${made.body.id}?at=${half}`, archive.slice(half));
  const started = await call(c, "POST", `/api/imports/${made.body.id}/start`);
  if (started.status !== 200) return { made, transfer: started.body };
  return { made, transfer: await finished(c, made.body.id) };
}

const boss = await admin();
const olga = await user("olga");
const bruno = await user("bruno");
const eve = await user("eve");
const { W, slug, general } = await workspace("data", "Data", olga, [[bruno, "member"]]);
await call(olga, "POST", `${W}/channels/${general.id}/messages`, { body: `the ${run} plan` });
const vault = (await call(olga, "POST", `${W}/channels`, { slug: "vault", name: "vault", kind: "private" })).body;
await call(olga, "POST", `${W}/channels/${vault.id}/messages`, { body: "xylophone behind the door" });
await call(olga, "DELETE", `${W}/channels/${vault.id}/members/${olga.id}`);
const dm = (await call(olga, "POST", `${W}/dms`, { userId: bruno.id })).body;
await call(bruno, "POST", `${W}/channels/${dm.id}/messages`, { body: "only between the two of us" });

// --- exporting --------------------------------------------------------------------------
let r = await call(bruno, "POST", `${W}/exports`);
expect(r.status === 403, `a member does not prepare the export (${r.status})`);
r = await call(eve, "POST", `${W}/exports`);
expect(r.status === 404, `somebody outside is told there is no such workspace (${r.status})`);
expect((await call(bruno, "GET", `${W}/export`)).status === 403, "nor downloads it in one go");
r = await call(olga, "POST", `${W}/exports`);
expect(r.status === 201 && /^[a-f0-9]{32}$/.test(r.body.id), `the owner asks for it (${r.status})`);
const exportID = r.body.id;
const prepared = await finished(olga, exportID);
expect(prepared.state === "done" && prepared.bytes > 0, `it is prepared (${prepared.state} ${prepared.error})`);
for (const [name, who] of [["eve", eve], ["bruno", bruno], ["the admin", boss]] as const) {
  expect((await call(who, "GET", `/api/transfers/${exportID}`)).status === 404, `${name} does not read the owner's export`);
  expect((await raw(who, `/api/transfers/${exportID}/download`)).status === 404, `${name} does not download it`);
}
const zip = await raw(olga, `/api/transfers/${exportID}/download`);
const text = new TextDecoder().decode(zip.bytes);
expect(zip.status === 200 && zip.bytes[0] === 0x50 && zip.bytes[1] === 0x4b, `the owner downloads a zip (${zip.status})`);
expect(text.includes("workspace.json") && text.includes(`the ${run} plan`), "with the workspace and its words");
expect(text.includes("xylophone"), "and a private room the owner is not in");
expect(!text.includes("between the two of us"), "and no conversation face to face");
expect((await raw(olga, `/api/transfers/${exportID}/download`)).status === 404, "the link works once");
const direct = await raw(olga, `${W}/export`);
expect(direct.status === 200 && direct.type.includes("zip") && direct.bytes[0] === 0x50, `a small workspace downloads in one go too (${direct.status})`);

// --- who may import ---------------------------------------------------------------------
r = await call(olga, "GET", "/api/imports");
expect(r.status === 200 && r.body.may === false, "an owner who does not run the server may not bring a workspace in, as it ships");
r = await call(olga, "POST", "/api/imports", { source: "piazza", address: `x-${run}`, name: "X", size: 10 });
expect(r.status === 403, `and is refused (${r.status})`);
expect((await call(boss, "GET", "/api/imports")).body.may === true, "an instance admin may");
r = await call(boss, "POST", "/api/imports", { source: "piazza", address: slug, name: "Over it", size: zip.bytes.length });
expect(r.status === 409 && r.body.field === "address", `an import never writes into a workspace that exists (${r.status})`);
r = await call(boss, "POST", "/api/imports", { source: "piazza", address: "admin", name: "Mine", size: 10 });
expect(r.status === 400, `nor takes an address of the app's own (${r.status})`);
r = await call(boss, "POST", "/api/imports", { source: "dropbox", address: `y-${run}`, name: "Y", size: 10 });
expect(r.status === 400, `an archive of nobody piazza knows is refused (${r.status})`);
r = await call(boss, "POST", "/api/imports", { source: "piazza", address: `y-${run}`, name: "Y", size: 1e12 });
expect(r.status === 413, `an archive bigger than IMPORT_MAX_MB is refused before a byte (${r.status})`);

// --- pieces of somebody else's -----------------------------------------------------------
const made = await call(boss, "POST", "/api/imports", { source: "piazza", address: `back-${run}`, name: "Back", size: zip.bytes.length });
expect(made.status === 201, `the admin begins one (${made.status})`);
const id = made.body.id;
expect((await call(boss, "POST", "/api/imports", { source: "piazza", address: `two-${run}`, name: "Two", size: 10 })).status === 409, "one at a time");
expect((await put(eve, `/api/imports/${id}?at=0`, zip.bytes.slice(0, 10))).status === 404, "nobody else sends a piece of it");
expect((await call(eve, "POST", `/api/imports/${id}/start`)).status === 403, "nor starts it");
expect((await call(olga, "GET", `/api/transfers/${id}`)).status === 404, "nor reads it");
expect((await put(boss, `/api/imports/${id}?at=99`, zip.bytes.slice(0, 10))).status === 409, "a piece past what arrived is refused");
expect((await put(boss, `/api/imports/../../${id}?at=0`, zip.bytes.slice(0, 10))).status >= 400, "a path is no id");
expect((await call(boss, "POST", `/api/imports/${id}/start`)).status === 409, "it does not start before the archive is whole");
let sent = (await put(boss, `/api/imports/${id}?at=0`, zip.bytes)).body?.bytes;
expect(sent === zip.bytes.length, `the archive arrives (${sent})`);
expect((await put(boss, `/api/imports/${id}?at=${sent}`, new Uint8Array([1, 2, 3]))).status === 413, "and not a byte past what it said it weighs");
expect((await call(boss, "POST", `/api/imports/${id}/start`)).status === 200, "then it starts");
const back = await finished(boss, id);
expect(back.state === "done" && back.report?.messages === 2 && back.report?.rooms === 2, `it is brought back (${back.state} ${back.error} ${JSON.stringify(back.report)})`);
expect(back.report?.matched === 2, `its people are found by their address (${back.report?.matched})`);
r = await call(olga, "GET", `/api/w/back-${run}`);
expect(r.status === 200, `the owner of the original is in the copy, found by address (${r.status})`);
r = await call(eve, "GET", `/api/w/back-${run}`);
expect(r.status === 404, "and somebody else is not");

// --- hostile archives -------------------------------------------------------------------
let hostile = await bringIn(boss, "slack", `evil-${run}`, zipOf([["users.json", "[]"], ["channels.json", "[]"], ["../../evil.txt", "x"]]));
expect(hostile.transfer?.state === "failed" && /outside itself/.test(hostile.transfer?.error), `an archive with ../ in it is refused whole (${hostile.transfer?.error})`);
expect((await call(boss, "GET", `/api/w/evil-${run}`)).status === 404, "and no workspace is made of it");
hostile = await bringIn(boss, "piazza", `nozip-${run}`, new TextEncoder().encode("this is not a zip, it only says so"));
expect(hostile.transfer?.state === "failed" && /not a zip/.test(hostile.transfer?.error), `a file that is not a zip is refused (${hostile.transfer?.error})`);
hostile = await bringIn(boss, "piazza", `slackish-${run}`, zipOf([["users.json", "[]"], ["channels.json", "[]"]]));
expect(hostile.transfer?.state === "failed" && /not a workspace exported from piazza/.test(hostile.transfer?.error), `Slack's export is not taken for piazza's (${hostile.transfer?.error})`);
const pointing = JSON.stringify({ format: "piazza-workspace", version: 1, people: [], rooms: [{ ref: "r1", kind: "public", address: "x", messages: "../../../etc/passwd" }] });
hostile = await bringIn(boss, "piazza", `pointing-${run}`, zipOf([["workspace.json", pointing]]));
expect(hostile.transfer?.state === "failed", `a manifest that points outside the archive is refused (${hostile.transfer?.error})`);

// --- from Slack ---------------------------------------------------------------------------
const slack = zipOf([
  ["users.json", JSON.stringify([
    { id: "U1", name: "ada", profile: { email: `${olga.username}@example.test`, display_name: "Ada" } },
    { id: "U2", name: "nobody-here", profile: { email: `nobody-${run}@example.test`, real_name: "Nobody Here" } },
  ])],
  ["channels.json", JSON.stringify([{ id: "C1", name: "general", is_general: true, members: ["U1", "U2"] }])],
  ["groups.json", JSON.stringify([{ id: "G1", name: "hush", members: ["U2"] }])],
  ["general/2024-01-01.json", JSON.stringify([
    { type: "message", user: "U1", text: "hello <@U2>, *welcome*", ts: "1704100000.000100", reactions: [{ name: "+1", users: ["U2"] }] },
    { type: "message", user: "U2", text: "thanks", ts: "1704100100.000100", thread_ts: "1704100000.000100" },
    { type: "message", user: "U2", text: "a picture", ts: "1704100200.000100", files: [{ name: "cat.png", url_private: "https://files.slack.com/x" }] },
  ])],
  ["hush/2024-01-01.json", JSON.stringify([{ type: "message", user: "U2", text: "whispered", ts: "1704100300.000100" }])],
]);
const fromSlack = await bringIn(boss, "slack", `slack-${run}`, slack);
const report = fromSlack.transfer?.report;
expect(fromSlack.transfer?.state === "done" && report?.messages === 4 && report?.rooms === 2, `Slack's export comes in (${fromSlack.transfer?.error} ${JSON.stringify(report)})`);
expect(report?.matched === 1 && report?.placeholders === 1, "the one with an account here is found, the other waits to be claimed");
expect((report?.skipped ?? []).some((s: any) => s.code === "slack-files" && s.count === 1), "and the file Slack kept is said to be left out");
const S = `/api/w/slack-${run}`;
const away = (await call(boss, "GET", `${S}/members/away`)).body.people as any[];
const waiting = away.find((p) => p.why === "unclaimed");
expect(Boolean(waiting) && waiting.claimEmail === `nobody-${run}@example.test`, "the admins see whom to invite to claim it");
expect((await call(eve, "POST", `${S}/members/${waiting?.id}/claim`, {})).status === 404, "somebody outside writes no invite to claim it");
expect((await call(olga, "POST", `/api/w/${slug}/members/${waiting?.id}/claim`, {})).status === 404, "nor does an owner of another workspace, through their own");
expect((await call(boss, "POST", `${S}/members/${waiting?.id}/reactivate`, {})).status === 404, "a placeholder is not brought back: nobody signs in to it");
const claim = await call(boss, "POST", `${S}/members/${waiting?.id}/claim`, {});
expect(claim.status === 201 && claim.body.token, `the importer writes the invite (${claim.status})`);
const nobody = await user("nobody");
r = await call(nobody, "POST", `/api/invites/${claim.body.token}/accept`);
expect(r.status === 200, `whoever accepts it claims it (${r.status})`);
const general2 = ((await call(nobody, "GET", S)).body.channels as any[]).find((c) => c.slug === "general");
const said = (await call(nobody, "GET", `${S}/channels/${general2.id}/messages`)).body.messages as any[];
expect(said.some((m) => m.body.includes("cat.png (not carried over from Slack)") && m.userId === nobody.id), "and what was written under that name is theirs");
const hush = ((await call(nobody, "GET", S)).body.channels as any[]).find((c) => c.slug === "hush");
expect(Boolean(hush), "with the private room it was in");
expect((await call(eve, "POST", `/api/invites/${claim.body.token}/accept`)).status === 404, "the invite does not hand it over twice");

done();
