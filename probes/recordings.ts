// voice messages, checked against a running piazza from an attacker's side:
//   bun probes/recordings.ts http://localhost:5100
//
// A recording is a file: whoever may not read the room may not hear it, by
// any address. And what the api takes as one: the containers a browser
// records into, no longer than the server allows, with a length and a
// shape, served as the sound it is and never as a page.
import { call, done, expect, user, workspace } from "./kit";

const olga = await user("olga");
const marco = await user("marco");
const gina = await user("gina");
const stranger = await user("stranger");
const { slug, W, general } = await workspace("rec", "Recordings", olga, [
  [marco, "member"],
  [gina, "guest"],
]);
const instance = (await call(olga, "GET", "/api/instance")).body;
const view = (await call(olga, "GET", W)).body;
expect(instance.voiceMessages === true && instance.voiceMessageSeconds === 300, `the instance says voice messages are on, up to 300 seconds (${instance.voiceMessages} ${instance.voiceMessageSeconds})`);
expect(view.voiceMessages === true && view.voiceMessageSeconds === 300, "and so does the workspace's frame");

const secret = (await call(olga, "POST", `${W}/channels`, { slug: "vault", name: "vault", kind: "private" })).body;
const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81, 0x01, 0x42, 0xf2, 0x81, 0x04]);
const mp4 = new Uint8Array([0, 0, 0, 0x18, ...new TextEncoder().encode("ftypiso5"), 0, 0, 2, 0, ...new TextEncoder().encode("iso5iso6")]);

function recording(bytes: Uint8Array<ArrayBuffer>, name: string, ms: number | string, wave = "", claimed = "audio/webm") {
  const form = new FormData();
  form.append("file", new File([bytes], name, { type: claimed }));
  form.append("voiceMs", String(ms));
  if (wave) form.append("wave", wave);
  return form;
}

// said in a private room, by somebody in it
const up = await call(olga, "POST", `${W}/channels/${secret.id}/attachments`, recording(webm, "voice.webm", 4200, "AZaz09-_"));
expect(up.status === 201, `a webm recording is taken (${up.status} ${JSON.stringify(up.body).slice(0, 120)})`);
expect(up.body?.mime === "audio/webm" && up.body?.voiceMs === 4200 && up.body?.wave === "AZaz09-_", `as a sound, with its length and shape (${up.body?.mime} ${up.body?.voiceMs} ${up.body?.wave})`);
const sent = await call(olga, "POST", `${W}/channels/${secret.id}/messages`, { body: "", attachments: [up.body.id] });
expect(sent.status === 201 && sent.body?.attachments?.[0]?.voiceMs === 4200, `it is sent as a message of its own (${sent.status})`);

const heard = await call(olga, "GET", up.body.url);
expect(heard.status === 200 && heard.headers.get("content-type") === "audio/webm", `it is served as the sound it is (${heard.headers.get("content-type")})`);
expect((heard.headers.get("content-disposition") ?? "").startsWith("attachment") && (heard.headers.get("content-security-policy") ?? "").includes("sandbox"), "never as a page");
const ranged = await call(olga, "GET", up.body.url, undefined, { range: "bytes=0-3" });
expect(ranged.status === 206, `in pieces, as a player asks for it (${ranged.status})`);

// nobody outside the room hears it, by any address
for (const [who, name] of [
  [marco, "a member outside the private room"],
  [gina, "a guest outside it"],
  [stranger, "somebody of another workspace"],
] as const) {
  const got = await call(who, "GET", up.body.url);
  expect(got.status === 404, `${name} gets a 404 (${got.status})`);
}
const listed = await call(marco, "GET", `${W}/files`);
expect(!(listed.body?.files ?? []).some((f: any) => f.file.id === up.body.id), "and does not see it in the list of files");
const room = await call(olga, "GET", `${W}/files?channel=${secret.id}`);
expect(room.body?.files?.[0]?.file?.voiceMs === 4200, "the list of files says it is a voice message, and how long");

// what is not a recording, or is too long, is refused before it is kept
const html = await call(olga, "POST", `${W}/channels/${general.id}/attachments`, recording(new TextEncoder().encode("<script>alert(1)</script>"), "voice.webm", 1000));
expect(html.status === 415 && html.body?.field === "file", `a page that says it is a voice message is refused (${html.status} ${JSON.stringify(html.body)})`);
const mp3 = await call(olga, "POST", `${W}/channels/${general.id}/attachments`, recording(new TextEncoder().encode("ID3\x04\x00\x00\x00\x00\x00"), "voice.mp3", 1000));
expect(mp3.status === 415, `so is a container no browser records into (${mp3.status})`);
const long = await call(olga, "POST", `${W}/channels/${general.id}/attachments`, recording(webm, "voice.webm", 302_001));
expect(long.status === 400 && long.body?.field === "voiceMs" && /300 seconds/.test(long.body?.error ?? ""), `one longer than the server allows is refused, and says how long (${long.status} ${long.body?.error})`);
const none = await call(olga, "POST", `${W}/channels/${general.id}/attachments`, recording(webm, "voice.webm", -5));
expect(none.status === 400 && none.body?.field === "voiceMs", `one of no length is refused (${none.status})`);
const words = await call(olga, "POST", `${W}/channels/${general.id}/attachments`, recording(webm, "voice.webm", "a while"));
expect(words.status === 400, `a length that is not a number is refused (${words.status})`);

// Safari's mp4, a shape that is not one dropped, the recording kept
const safari = await call(marco, "POST", `${W}/channels/${general.id}/attachments`, recording(mp4, "voice.m4a", 900, "<img src=x>", "audio/mp4"));
expect(safari.status === 201 && safari.body?.mime === "audio/mp4" && safari.body?.wave === "", `an mp4 recording is taken, its odd shape dropped (${safari.status} ${safari.body?.mime} ${JSON.stringify(safari.body?.wave)})`);

// a guest records where a guest may write, and not in a room it is not in
const guestOut = await call(gina, "POST", `${W}/channels/${secret.id}/attachments`, recording(webm, "voice.webm", 1000));
expect(guestOut.status === 404 || guestOut.status === 403, `a guest records nothing into a room it is not in (${guestOut.status})`);

// a file that is not a recording says nothing of being one
const plain = new FormData();
plain.append("file", new File([webm], "film.webm", { type: "video/webm" }));
const film = await call(olga, "POST", `${W}/channels/${general.id}/attachments`, plain);
expect(film.status === 201 && film.body?.voiceMs === 0 && film.body?.mime === "video/webm", `a webm sent as a file stays a file (${film.status} ${film.body?.voiceMs} ${film.body?.mime})`);

// gone with its message
await call(olga, "DELETE", `${W}/channels/${secret.id}/messages/${sent.body.id}`);
const after = await call(olga, "GET", up.body.url);
expect(after.status === 404, `deleted with its message, it is gone (${after.status})`);
void slug;
done();
