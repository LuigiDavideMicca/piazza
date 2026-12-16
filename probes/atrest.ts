// files sealed where they are kept, checked against a running piazza from
// outside: what goes in comes out byte for byte - whole, by ranges, as a
// face - to whoever may have it and to nobody else, and what the server
// says of itself is what it does.
//   bun probes/atrest.ts http://localhost:5100
// ATREST_EXPECT=sealed (a DATA_KEY set) or plain (none), and, where the
// files are on this machine, ATREST_DIR=<UPLOAD_DIR>: the bytes on the disk
// are looked at too, and must hold nothing of what was sent - or, plain,
// must be what was sent.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { base, call, cookieHeader, done, expect, origin, run, user, workspace } from "./kit";

const expectSealed = (process.env.ATREST_EXPECT ?? "sealed") === "sealed";
const dir = process.env.ATREST_DIR ?? "";

// a download as bytes, with a range or without
async function bytes(c: Awaited<ReturnType<typeof user>>, path: string, range?: string) {
  const headers: Record<string, string> = { origin, cookie: cookieHeader(c) };
  if (range) headers.range = range;
  const res = await fetch(base + path, { headers, redirect: "manual" });
  return { status: res.status, headers: res.headers, bytes: new Uint8Array(await res.arrayBuffer()) };
}
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const has = (hay: Uint8Array, needle: string) => Buffer.from(hay).includes(Buffer.from(needle));

const owner = await user("restowner");
const stranger = await user("reststranger");
const { slug } = await workspace("rest", "At rest", owner);
const room = await call(owner, "POST", `/api/w/${slug}/channels`, { slug: "vault", name: "vault", kind: "private" });

// what the server says of itself
const instance = await call(owner, "GET", "/api/instance");
expect(instance.body?.filesSealed === expectSealed, `the server says its files are ${expectSealed ? "sealed" : "kept as they came"} (${instance.body?.filesSealed})`);

// a file of four pieces and some, with a line nobody else wrote in each
const marker = process.env.ATREST_MARK ?? `a line nobody else wrote ${run}`;
let text = "";
while (text.length < 3 * 65536 + 5000) text += `${marker} ${text.length}\n`;
const sent = new TextEncoder().encode(text);
const form = new FormData();
form.append("file", new File([sent], "minutes.txt", { type: "text/plain" }));
const up = await call(owner, "POST", `/api/w/${slug}/channels/${room.body.id}/attachments`, form);
expect(up.status === 201 && up.body?.bytes === sent.length, `a file goes up, and its size is the file's (${up.status} ${up.body?.bytes})`);

let got = await bytes(owner, up.body.url);
expect(got.status === 200 && same(got.bytes, sent), `it comes back byte for byte (${got.status}, ${got.bytes.length} of ${sent.length})`);
expect(got.headers.get("content-length") === String(sent.length), `with the length of the file, not of what is kept (${got.headers.get("content-length")})`);

for (const [range, from, to] of [
  ["bytes=65530-65545", 65530, 65546],
  ["bytes=0-0", 0, 1],
  [`bytes=${sent.length - 10}-`, sent.length - 10, sent.length],
  ["bytes=-7", sent.length - 7, sent.length],
  ["bytes=131072-196607", 131072, 196608],
] as const) {
  got = await bytes(owner, up.body.url, range);
  expect(got.status === 206 && same(got.bytes, sent.slice(from, to)), `a range, ${range}, is the bytes asked for (${got.status} ${got.bytes.length})`);
}
got = await bytes(owner, up.body.url, `bytes=${sent.length + 10}-`);
expect(got.status === 416, `a range past the end is refused (${got.status})`);

got = await bytes(stranger, up.body.url);
expect(got.status === 404 && !has(got.bytes, marker), `a stranger gets a 404 and nothing of it (${got.status})`);
got = await bytes(stranger, up.body.url, "bytes=0-100");
expect(got.status === 404, `nor a range of it (${got.status})`);

// a face: a picture, sealed as a file is, and shown as one
const png = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);
const face = new FormData();
face.append("file", new File([png], "me.png", { type: "image/png" }));
const avatar = await call(owner, "POST", "/api/profile/avatar", face);
expect(avatar.status === 200, `a face goes up (${avatar.status})`);
got = await bytes(owner, avatar.body.avatar);
expect(got.status === 200 && same(got.bytes, png) && got.headers.get("content-type") === "image/png", `and is shown as the picture it was (${got.status} ${got.headers.get("content-type")})`);

// the words read out of a file, sealed with it, found without their accents
const words = new FormData();
words.append("file", new File([`Verbale ${run}: perché la città vota sì\n`], "verbale.txt", { type: "text/plain" }));
const note = await call(owner, "POST", `/api/w/${slug}/channels/${room.body.id}/attachments`, words);
await call(owner, "POST", `/api/w/${slug}/channels/${room.body.id}/messages`, { body: "il verbale", attachments: [note.body.id] });
let found: any[] = [];
for (let i = 0; i < 40 && found.length === 0; i++) {
  await Bun.sleep(500);
  found = (await call(owner, "GET", `/api/w/${slug}/search?q=${encodeURIComponent("perche citta")}`)).body?.files ?? [];
}
expect(found.some((f: any) => f.file?.id === note.body.id), `a file's words are found without their accents: "perche citta" finds "perché la città" (${found.length})`);
const other = await workspace("restother", "Other", stranger);
const theirs = (await call(stranger, "GET", `/api/w/${other.slug}/search?q=${encodeURIComponent("perche citta")}`)).body?.files ?? [];
expect(!theirs.some((f: any) => f.file?.id === note.body.id), "and by nobody outside the room");

// the bytes as they lie on the disk
if (dir) {
  const id = String(up.body.url).split("/").pop()!;
  const kept = new Uint8Array(readFileSync(join(dir, id)));
  const keptFace = new Uint8Array(readFileSync(join(dir, "avatars", String(avatar.body.avatar).split("/").pop()!)));
  if (expectSealed) {
    const magic = [0x89, 0x50, 0x5a, 0x46, 0x0d, 0x0a, 0x1a, 0x0a];
    expect(magic.every((b, i) => kept[i] === b), "the file on the disk is a sealed one");
    expect(!has(kept, marker) && !has(kept, "nobody else"), "and holds nothing of what was sent");
    expect(kept.length === 73 + sent.length + 4 * 16, `and is the file, a head and a tag for each piece long (${kept.length})`);
    expect(!same(keptFace, png) && !has(keptFace, "IHDR"), "the face on the disk is sealed too");
  } else {
    expect(same(kept, sent), "without a DATA_KEY the file on the disk is the file");
  }
}

done();
