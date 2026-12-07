// the small copies of pictures, checked against a running piazza from an
// attacker's side:  bun probes/pictures.ts http://localhost:5100
//
// A copy is the picture: whoever may not have the picture may not have its
// copies either, by any address - across rooms, across workspaces, after
// being deactivated, by guessing keys or sizes. And what the copies are:
// the size known at the upload, a copy made by the queue, metadata gone,
// and a picture too large to decode never decoded, and shown as a file.
import { deflateSync } from "node:zlib";
import { base, call, cookieHeader, done, expect, origin, user, workspace, type Client } from "./kit";

// ---- pictures made here, byte by byte: a png of w x h in two colours,
// with a text chunk that says where it was taken
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b: Uint8Array) => {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(kind: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(kind), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
function png(w: number, h: number, text = "", idat = true) {
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, w);
  v.setUint32(4, h);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8 bits, rgb: nothing see-through
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr)];
  if (text) parts.push(chunk("tEXt", new TextEncoder().encode(`Comment\0${text}`)));
  if (idat) {
    const rows = new Uint8Array(h * (1 + w * 3));
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const at = y * (1 + w * 3) + 1 + x * 3;
        rows.set(x < w / 2 ? [200, 40, 30] : [30, 60, 200], at);
      }
    parts.push(chunk("IDAT", deflateSync(rows)));
  }
  parts.push(chunk("IEND", new Uint8Array()));
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) all.set(p, (at += p.length) - p.length);
  return all;
}

// the bytes of an answer, not its text: a picture is not utf-8
async function fetchBytes(c: Client, path: string) {
  const res = await fetch(base + path, { headers: { origin, cookie: cookieHeader(c) }, redirect: "manual" });
  return { status: res.status, headers: res.headers, bytes: new Uint8Array(await res.arrayBuffer()) };
}
const has = (bytes: Uint8Array, word: string) => Buffer.from(bytes).includes(Buffer.from(word));

async function upload(c: Client, path: string, bytes: Uint8Array, name: string) {
  const form = new FormData();
  form.append("file", new File([bytes as Uint8Array<ArrayBuffer>], name, { type: "image/png" }));
  return call(c, "POST", path, form);
}

const olga = await user("olga"); // owner
const marco = await user("marco"); // in the private room
const nina = await user("nina"); // in the workspace, not in the room
const dora = await user("dora"); // in the room, then deactivated
const eve = await user("eve"); // in a workspace of her own
const { W } = await workspace("pic", "Pictures", olga, [[marco, "member"], [nina, "member"], [dora, "member"]]);
await workspace("pic-eve", "Elsewhere", eve);
const room = (await call(olga, "POST", `${W}/channels`, { slug: "pictures", name: "pictures", kind: "private", topic: "" })).body;
for (const who of [marco, dora]) await call(olga, "POST", `${W}/channels/${room.id}/members`, { userId: who.id });
const R = `${W}/channels/${room.id}`;

// ---- a picture, its size at once, its copies after
const up = await upload(olga, `${R}/attachments`, png(800, 600, "GPS 45.46N 9.19E SECRET-PLACE"), "holiday.png");
expect(up.status === 201, `a picture is uploaded (${up.status})`);
expect(up.body?.width === 800 && up.body?.height === 600, `its size is known at the upload (${up.body?.width}x${up.body?.height})`);
expect(up.body?.huge === false, "an ordinary picture is not huge");
const id: string = up.body.id;
const said = await call(olga, "POST", `${R}/messages`, { body: "the view", attachments: [id] });
expect(said.status === 201 || said.status === 200, `it is said in the private room (${said.status})`);

let shown: any = null;
for (let i = 0; i < 60 && !shown?.thumb; i++) {
  await Bun.sleep(250);
  const page = (await call(olga, "GET", `${R}/messages`)).body;
  shown = (page.messages as any[]).flatMap((m) => m.attachments).find((a: any) => a.id === id);
}
expect(!!shown?.thumb && !!shown?.tiny, `the queue made its copies (${shown?.thumb} ${shown?.tiny})`);
expect(shown?.width === 800 && shown?.height === 600, "the message carries the picture's size");
const thumb = `/api/attachments/${id}/thumb/640`;
const tiny = `/api/attachments/${id}/thumb/160`;

const got = await fetchBytes(olga, thumb);
expect(got.status === 200, `the owner has the copy (${got.status})`);
expect(got.headers.get("content-type") === "image/jpeg", `a solid picture's copy is a jpeg (${got.headers.get("content-type")})`);
expect(got.headers.get("x-content-type-options") === "nosniff", "nosniff on the copy");
expect((got.headers.get("content-security-policy") ?? "").includes("sandbox"), "the copy is sandboxed if opened as a page");
expect((got.headers.get("cache-control") ?? "").includes("private"), "the copy is kept out of shared caches");
expect(!has(got.bytes, "SECRET-PLACE") && !has(got.bytes, "tEXt"), "the copy does not carry where the picture was taken");
const original = await fetchBytes(olga, `/api/attachments/${id}`);
expect(original.status === 200 && has(original.bytes, "SECRET-PLACE"), "the original is the original, kept as it was sent");
expect(got.bytes.length < original.bytes.length, `the copy is smaller (${got.bytes.length} < ${original.bytes.length})`);
const small = await fetchBytes(olga, tiny);
expect(small.status === 200 && small.bytes.length < got.bytes.length, `the list's copy is smaller still (${small.status} ${small.bytes.length})`);
expect((await fetchBytes(marco, thumb)).status === 200, "somebody in the room has the copy");

// ---- who may not, by any address
for (const [who, what] of [
  [nina, "somebody in the workspace but not the room"],
  [eve, "somebody of another workspace"],
] as Array<[Client, string]>) {
  for (const path of [`/api/attachments/${id}`, thumb, tiny]) {
    const r = await fetchBytes(who, path);
    expect(r.status === 404 && r.bytes.length < 200, `${what} gets a 404 for ${path.split("/").slice(-2).join("/")} (${r.status})`);
  }
}
const nobody = await fetchBytes({ cookies: new Map() } as Client, thumb);
expect(nobody.status === 401, `nobody signed in gets a 401 for the copy (${nobody.status})`);

const off = await call(olga, "POST", `${W}/members/${dora.id}/deactivate`);
expect(off.status === 200, `dora is deactivated (${off.status})`);
for (const path of [`/api/attachments/${id}`, thumb, tiny]) {
  const r = await fetchBytes(dora, path);
  expect(r.status === 404 || r.status === 401 || r.status === 403, `a deactivated member has nothing of ${path.split("/").slice(-2).join("/")} (${r.status})`);
}

// ---- guessing
const hex = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
for (const path of [
  `/api/attachments/${hex()}/thumb/640`,
  `/api/attachments/${id}/thumb/641`,
  `/api/attachments/${id}/thumb/0`,
  `/api/attachments/${id}/thumb/640.640`,
  `/api/attachments/${id}.640`,
  `/api/attachments/${id}/thumb/..%2f..%2f${id}`,
  `/api/attachments/..%2fthumbs%2f${id}.640`,
  `/api/attachments/avatars%2f${id}`,
  `/api/attachments/${id.toUpperCase()}/thumb/640`,
]) {
  const r = await fetchBytes(olga, path);
  expect(r.status === 404 || r.status === 400, `a guessed address is nothing: ${path.slice(17, 90)} (${r.status})`);
}

// ---- a file that is not a picture has no copies, and asking for one is a 404
const form = new FormData();
form.append("file", new File(["%PDF-1.7\nnot a picture"], "notes.pdf", { type: "image/png" }));
const pdf = await call(olga, "POST", `${R}/attachments`, form);
expect(pdf.status === 201 && pdf.body.thumb === "" && pdf.body.width === 0, `a pdf has no size and no copy (${pdf.body?.thumb} ${pdf.body?.width})`);
expect((await fetchBytes(olga, `/api/attachments/${pdf.body.id}/thumb/640`)).status === 404, "and no copy to ask for");

// ---- a picture that says it is 10000 x 10000 in a few dozen bytes: its size
// is read, it is never decoded, and it is shown as a file
const bomb = await upload(olga, `${R}/attachments`, png(10000, 10000, "", false), "bomb.png");
expect(bomb.status === 201 && bomb.body.width === 10000 && bomb.body.huge === true, `a hundred-megapixel picture is huge (${bomb.status} ${bomb.body?.width} ${bomb.body?.huge})`);
await call(olga, "POST", `${R}/messages`, { body: "", attachments: [bomb.body.id] });
await Bun.sleep(1500);
const page = (await call(olga, "GET", `${R}/messages`)).body;
const kept = (page.messages as any[]).flatMap((m) => m.attachments).find((a: any) => a.id === bomb.body.id);
expect(kept?.thumb === "" && kept?.huge === true, `it gets no copy, and stays a file (${kept?.thumb} ${kept?.huge})`);
expect((await fetchBytes(olga, `/api/attachments/${bomb.body.id}/thumb/640`)).status === 404, "and asking for its copy is a 404");

// ---- a picture taken back before it is sent: its copies go with it
const back = await upload(marco, `${R}/attachments`, png(700, 300), "oops.png");
let made = false;
for (let i = 0; i < 40 && !made; i++) {
  await Bun.sleep(250);
  made = (await fetchBytes(marco, `/api/attachments/${back.body.id}/thumb/640`)).status === 200;
}
expect(made, "an unsent picture's copy is made for its uploader's composer");
expect((await fetchBytes(nina, `/api/attachments/${back.body.id}/thumb/160`)).status === 404, "an unsent picture's copy is nobody else's");
await call(marco, "DELETE", `/api/attachments/${back.body.id}`);
expect((await fetchBytes(marco, `/api/attachments/${back.body.id}/thumb/640`)).status === 404, "taken back, its copy is gone too");

done();
