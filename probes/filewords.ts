// search inside files, checked against a running piazza from an attacker's
// side:  bun probes/filewords.ts http://localhost:5100
//
// A file found by its words is a file: whoever may not have it may not find
// it either, by any word of it - across rooms, across workspaces, as a guest,
// after its message is gone. And what is read: a pdf, a docx and a text
// file, in the background; an encrypted pdf and a picture are not.
import { deflateRawSync } from "node:zlib";
import { call, done, expect, settle, user, workspace } from "./kit";

const olga = await user("olga");
const marco = await user("marco");
const gina = await user("gina");
const stranger = await user("stranger");
const { W, general, view } = await workspace("words", "Words", olga, [
  [marco, "member"],
  [gina, "guest"],
]);
const other = await workspace("words2", "Elsewhere", stranger);
expect(view.fileSearch === true, `the frame says files are searched inside (${view.fileSearch})`);

const vault = (await call(olga, "POST", `${W}/channels`, { slug: "vault", name: "vault", kind: "private" })).body;
const run = Date.now().toString(36);
// words nobody else has said: each one finds only its own file
const word = (what: string) => `${what}${run}`;

// a pdf written here, one page, Helvetica
function pdf(text: string, encrypted = false) {
  const content = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  objs.forEach((o, i) => (out += `${i + 1} 0 obj\n${o}\nendobj\n`));
  out += `trailer\n<< /Size 6 /Root 1 0 R ${encrypted ? "/Encrypt 7 0 R " : ""}>>\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

// a docx: a zip of one document, stored
function docx(text: string) {
  const xml = new TextEncoder().encode(
    `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`,
  );
  const name = new TextEncoder().encode("word/document.xml");
  const packed = deflateRawSync(xml);
  const crc = crc32(xml);
  const local = new Uint8Array(30 + name.length + packed.length);
  const lv = new DataView(local.buffer);
  lv.setUint32(0, 0x04034b50, true);
  lv.setUint16(4, 20, true);
  lv.setUint16(8, 8, true);
  lv.setUint32(14, crc, true);
  lv.setUint32(18, packed.length, true);
  lv.setUint32(22, xml.length, true);
  lv.setUint16(26, name.length, true);
  local.set(name, 30);
  local.set(packed, 30 + name.length);
  const central = new Uint8Array(46 + name.length);
  const cv = new DataView(central.buffer);
  cv.setUint32(0, 0x02014b50, true);
  cv.setUint16(4, 20, true);
  cv.setUint16(6, 20, true);
  cv.setUint16(10, 8, true);
  cv.setUint32(16, crc, true);
  cv.setUint32(20, packed.length, true);
  cv.setUint32(24, xml.length, true);
  cv.setUint16(28, name.length, true);
  central.set(name, 46);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, 1, true);
  ev.setUint16(10, 1, true);
  ev.setUint32(12, central.length, true);
  ev.setUint32(16, local.length, true);
  const out = new Uint8Array(local.length + central.length + end.length);
  out.set(local);
  out.set(central, local.length);
  out.set(end, local.length + central.length);
  return out;
}
function crc32(b: Uint8Array) {
  let c = 0xffffffff;
  for (const x of b) {
    c ^= x;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

async function send(who: typeof olga, room: number, name: string, bytes: Uint8Array<ArrayBuffer>, type: string) {
  const form = new FormData();
  form.append("file", new File([bytes], name, { type }));
  const up = await call(who, "POST", `${W}/channels/${room}/attachments`, form);
  if (up.status !== 201) throw new Error(`upload ${name}: ${up.status} ${JSON.stringify(up.body)}`);
  const sent = await call(who, "POST", `${W}/channels/${room}/messages`, { body: "", attachments: [up.body.id] });
  return { file: up.body, message: sent.body };
}
const search = async (who: typeof olga, q: string, where = W) => (await call(who, "GET", `${where}/search?q=${encodeURIComponent(q)}`)).body;
const found = async (who: typeof olga, q: string, id: string) => ((await search(who, q)).files ?? []).find((f: any) => f.file.id === id);
// the words are read by the queue, a moment after the upload
async function readSoon(q: string, id: string) {
  for (let i = 0; i < 40; i++) {
    if (await found(olga, q, id)) return true;
    await settle(250);
  }
  return false;
}

const secretPdf = await send(olga, vault.id, "plan.pdf", pdf(`The ${word("xylophone")} budget for next year`), "application/pdf");
const openDocx = await send(olga, general.id, "minutes.docx", docx(`Minutes: the ${word("quarterly")} invoice is late`), "application/octet-stream");
const openText = await send(marco, general.id, "notes.md", new TextEncoder().encode(`# Notes\n\n${word("kesfengil")} and 東京都の予算${run}`), "text/markdown");
const locked = await send(olga, general.id, "locked.pdf", pdf(`${word("sealed")} words`, true), "application/pdf");

expect(await readSoon(word("xylophone"), secretPdf.file.id), "a pdf is found by a word inside it");
const hit = await found(olga, word("xylophone"), secretPdf.file.id);
expect(typeof hit?.snippet === "string" && hit.snippet.includes(word("xylophone")) && hit.snippet.includes("budget"), `with the piece of its words around it (${hit?.snippet})`);
expect(await readSoon(word("quarterly"), openDocx.file.id), "a docx is found by a word inside it");
expect(await readSoon(word("kesfengil"), openText.file.id), "a text file is found by a word inside it");
expect(Boolean(await found(olga, `東京都の予算${run}`, openText.file.id)), "and by a phrase in Japanese");
expect(Boolean(await found(olga, `"${word("quarterly")} invoice"`, openDocx.file.id)), "and by words in a row");
await settle(1500);
expect(!(await found(olga, word("sealed"), locked.file.id)), "an encrypted pdf is not read");

// nobody who may not have the file finds it
expect(!(await found(marco, word("xylophone"), secretPdf.file.id)), "a member outside the private room does not find its file");
expect(!(await found(gina, word("quarterly"), openDocx.file.id)), "a guest outside a public room does not find its file");
expect(!((await search(stranger, word("xylophone"), other.W)).files ?? []).length, "somebody of another workspace finds nothing in theirs");
const theirs = await call(stranger, "GET", `${W}/search?q=${word("xylophone")}`);
expect(theirs.status === 404 || theirs.status === 403, `nor in this one (${theirs.status})`);
expect(Boolean(await found(marco, word("quarterly"), openDocx.file.id)), "a member finds a public room's file");

// gone with its message
await call(olga, "DELETE", `${W}/channels/${vault.id}/messages/${secretPdf.message.id}`);
expect(!(await found(olga, word("xylophone"), secretPdf.file.id)), "a file whose message was deleted is not found");
done();
