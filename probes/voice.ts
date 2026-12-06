// who may join a call, who is passed a signal and what a signal may be,
// attacked against a running piazza:  bun probes/voice.ts http://localhost:5100
// Run it with RATE_LIMITS=0 (it signs up a dozen accounts) and
// BORGO_WS_ALLOW_NO_ORIGIN unset: the sockets here send an Origin. The
// last check waits for a silent seat to be let go, so it takes a minute.
import { base, call, cookieHeader, done, expect, origin, settle, socket, user, workspace, type Client } from "./kit";

const olga = await user("olga"); // owner
const ada = await user("ada"); // admin
const marco = await user("marco");
const nina = await user("nina");
const gina = await user("gina"); // guest
const sam = await user("sam"); // in no workspace at all
const { W, general } = await workspace("vo", "Voice", olga, [[ada, "admin"], [marco, "member"], [nina, "member"], [gina, "guest"]]);

const instance = (await call(olga, "GET", "/api/instance")).body;
if (!instance.voice) {
  console.log("calls are switched off on this server (VOICE=off): nothing to probe");
  process.exit(1);
}
const MAX: number = instance.voiceMax;

const cellar = (await call(olga, "POST", `${W}/channels`, { slug: "cellar", name: "cellar", kind: "private", topic: "" })).body;
await call(olga, "POST", `${W}/channels/${cellar.id}/members`, { userId: marco.id });
const C = `${W}/channels/${cellar.id}/voice`;
const G = `${W}/channels/${general.id}/voice`;
const NOWHERE = `${W}/channels/999999999/voice`;

const sdp = "v=0\r\no=- 4611731400430051336 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nc=IN IP4 0.0.0.0\r\n";
const offer = { kind: "offer", sdp, main: "a1", screen: "" };
const candidate = { kind: "candidate", candidate: { candidate: "candidate:1 1 udp 2122260223 192.0.2.7 54321 typ host", sdpMid: "0", sdpMLineIndex: 0, usernameFragment: "abcd" } };
const same = (a: { status: number; body: any }, b: { status: number; body: any }) => a.status === b.status && JSON.stringify(a.body) === JSON.stringify(b.body);

// everybody listens on their own topic from the start: what reaches whom is
// read off these at the end of each step
const ears = new Map<Client, ReturnType<typeof socket>>();
for (const who of [olga, ada, marco, nina, gina]) ears.set(who, socket(who, `user:${who.id}`));
await Promise.all([...ears.values()].map((s) => s.opened));
const heard = (who: Client, event: string, channelId: number) => ears.get(who)!.heard(event).filter((e) => e.data.channelId === channelId);

// --- a call in a private room ----------------------------------------------------------
let r = await call(olga, "GET", C);
expect(r.status === 200 && r.body.on === false && r.body.max === MAX, `a room with no call says so (${r.status})`);
const olgaSeat = (await call(olga, "POST", `${C}/join`)).body;
expect(typeof olgaSeat.peer === "string" && olgaSeat.peer.length === 24 && olgaSeat.state.on && olgaSeat.state.people.length === 1 && olgaSeat.state.startedBy === olga.id, "somebody in the room starts a call and is given a seat");
if (!instance.voiceRelay && !instance.voiceStun) {
  expect(Array.isArray(olgaSeat.ice) && olgaSeat.ice.length === 0, "with nothing configured the browser is sent to no STUN or TURN server at all");
} else {
  const secretless = (olgaSeat.ice as any[]).every((s) => !s.credential || /^[A-Za-z0-9+/=]{20,40}$/.test(s.credential));
  expect(secretless && (olgaSeat.ice as any[]).some((s) => !instance.voiceRelay || /^\d+:\d+$/.test(s.username ?? "")), "the relay's credential is a signature that runs out, not the secret");
}

// nobody outside the room learns it exists, or that a call is on in it: every
// answer is the one a room that does not exist gives
const ghost = await call(nina, "GET", NOWHERE);
for (const [who, name] of [[nina, "a member outside the room"], [ada, "an admin outside the room"], [gina, "a guest"]] as const) {
  const answers = [
    await call(who, "GET", C),
    await call(who, "POST", `${C}/join`),
    await call(who, "POST", `${C}/beat`, { peer: olgaSeat.peer }),
    await call(who, "POST", `${C}/signal`, { peer: olgaSeat.peer, to: olga.id, signals: [offer] }),
    await call(who, "POST", `${C}/show`, { peer: olgaSeat.peer, muted: true, camera: false, screen: false }),
    await call(who, "POST", `${C}/leave`, { peer: olgaSeat.peer }),
    await call(who, "POST", `${C}/ice`, { peer: olgaSeat.peer }),
    await call(who, "POST", `${C}/decline`),
  ];
  expect(answers.every((a) => same(a, ghost)), `${name} cannot see, join, signal into or end its call, and is answered as for a room that does not exist (${answers.map((a) => a.status).join(" ")})`);
}
r = await call(sam, "GET", C);
expect(r.status === 404, `somebody in no workspace: ${r.status}`);
r = await call({ cookies: new Map(), name: "nobody", id: 0, username: "nobody" }, "GET", C);
expect(r.status === 401, `nobody signed in: ${r.status}`);
r = await call(olga, "GET", C);
expect(r.body.people.length === 1, "and none of that changed who is in the call");
// a stolen seat name is not a seat: marco is in the room, not in the call
r = await call(marco, "POST", `${C}/signal`, { peer: olgaSeat.peer, to: olga.id, signals: [offer] });
expect(r.status === 410, `somebody in the room but not in the call signals nobody, even with another's seat name (${r.status})`);
r = await call(marco, "POST", `${C}/leave`, { peer: olgaSeat.peer });
expect(r.status === 200 && (await call(olga, "GET", C)).body.people.length === 1, "nor takes anybody's seat away with it");

// the socket of the room's own topic is refused to an outsider, as before
const eaves = socket(nina, `channel:${cellar.id}`);
const refusedWith = await Promise.race([new Promise<number>((resolve) => eaves.ws.addEventListener("close", (e) => resolve(e.code))), Bun.sleep(3000).then(() => 0)]);
expect(refusedWith === 4403 && eaves.heard("voice").length === 0, `an outsider's socket on the room is refused, so the call's state never reaches it (${refusedWith})`);

// --- signalling ---------------------------------------------------------------------------
const marcoSeat = (await call(marco, "POST", `${C}/join`)).body;
expect(marcoSeat.state.people.length === 2 && marcoSeat.state.sessionId === olgaSeat.state.sessionId, "a second person joins the same call: one per room");
r = await call(olga, "POST", `${C}/signal`, { peer: olgaSeat.peer, to: marco.id, signals: [offer, candidate] });
await settle();
const got = heard(marco, "voice-signal", cellar.id);
expect(r.status === 200 && got.length === 1 && got[0].data.from === olga.id && got[0].data.signals.length === 2 && got[0].data.signals[0].sdp === sdp, `an offer is passed to the person it is for, with who it is from (${r.status})`);
expect([nina, ada, gina].every((who) => ears.get(who)!.events.every((e) => !e.event.startsWith("voice"))), "and to nobody else");
r = await call(olga, "POST", `${C}/signal`, { peer: olgaSeat.peer, to: nina.id, signals: [offer] });
await settle();
expect(r.status === 404 && heard(nina, "voice-signal", cellar.id).length === 0, `a signal to somebody who is not in the call is refused and not delivered (${r.status})`);
r = await call(olga, "POST", `${C}/signal`, { peer: olgaSeat.peer, to: olga.id, signals: [offer] });
expect(r.status === 400, `nor to oneself (${r.status})`);
r = await call(olga, "POST", `${C}/signal`, { peer: marcoSeat.peer, to: marco.id, signals: [offer] });
expect(r.status === 409, `a seat is its own tab's: another's name is refused (${r.status})`);

// --- what a signal may be ---------------------------------------------------------------------
const send = (signals: unknown, more: Record<string, unknown> = {}) => call(olga, "POST", `${C}/signal`, { peer: olgaSeat.peer, to: marco.id, signals, ...more });
const before = heard(marco, "voice-signal", cellar.id).length;
const bad: Array<[string, unknown, number[]]> = [
  ["a kind nobody speaks", [{ kind: "bye" }], [400]],
  ["an offer that is not a session description", [{ kind: "offer", sdp: "<script>alert(1)</script>" }], [400]],
  ["an offer with a nul byte", [{ kind: "offer", sdp: sdp + "a=x:\u0000\r\n" }], [400]],
  ["an offer of 70 KB", [{ kind: "offer", sdp: sdp + "a=x\r\n".repeat(14_000) }], [413]],
  ["a candidate that is something else", [{ kind: "candidate", candidate: { candidate: "javascript:alert(1)" } }], [400]],
  ["a candidate on two lines", [{ kind: "candidate", candidate: { candidate: "candidate:1 1 udp 1 192.0.2.1 9 typ host\r\na=x" } }], [400]],
  ["a candidate of 2 KB", [{ kind: "candidate", candidate: { candidate: "candidate:" + "9".repeat(2000) } }], [413]],
  ["a stream id that is markup", [{ ...offer, main: "<img src=x>" }], [400]],
  ["no signals", [], [400]],
  ["33 signals", Array.from({ length: 33 }, () => candidate), [400]],
  ["one bad signal among good ones", [offer, candidate, { kind: "offer", sdp: "nope" }], [400]],
  ["signals that are not a list", "offer", [400, 422]],
  ["a body of 400 KB", [{ kind: "offer", sdp: sdp + "a=x\r\n".repeat(80_000) }], [413, 400]],
];
for (const [name, signals, want] of bad) {
  r = await send(signals);
  expect(want.includes(r.status), `${name} is refused (${r.status})`);
}
r = await call(olga, "POST", `${C}/signal`, { peer: "not-a-seat", to: marco.id, signals: [offer] });
expect(r.status === 400, `a seat name that is not one (${r.status})`);
r = await call(olga, "POST", `${C}/signal`, { peer: olgaSeat.peer, to: "marco", signals: [offer] });
expect(r.status === 400 || r.status === 422, `a person who is not a number (${r.status})`);
r = await call(olga, "POST", `${C}/signal`, { peer: olgaSeat.peer, to: -4, signals: [offer] });
expect(r.status === 400, `or not a person (${r.status})`);
const raw = await fetch(`${base}${C}/signal`, {
  method: "POST",
  headers: { origin, cookie: cookieHeader(olga), "x-csrf-token": olga.cookies.get("borgo_csrf") ?? "", "content-type": "application/json" },
  body: "{not json",
});
expect(raw.status === 400, `what is not json (${raw.status})`);
const forged = await fetch(`${base}${C}/signal`, {
  method: "POST",
  headers: { origin: "https://elsewhere.example", cookie: cookieHeader(olga), "content-type": "application/json" },
  body: JSON.stringify({ peer: olgaSeat.peer, to: marco.id, signals: [offer] }),
});
expect(forged.status === 403, `a signal posted from another site, without the token, is refused (${forged.status})`);
await settle();
expect(heard(marco, "voice-signal", cellar.id).length === before, "and nothing of all that reached the other side");

// --- what a seat says of itself ------------------------------------------------------------
r = await call(olga, "POST", `${C}/show`, { peer: olgaSeat.peer, muted: true, camera: true, screen: true });
expect(r.status === 200 && r.body.people[0].muted && r.body.people[0].screen, `muted, camera, screen: said to the room (${r.status})`);
r = await call(marco, "POST", `${C}/show`, { peer: marcoSeat.peer, muted: false, camera: false, screen: true });
expect(r.status === 409, `one screen is shared at a time (${r.status})`);

// --- removed from the room -----------------------------------------------------------------
const room = socket(olga, `channel:${cellar.id}`);
await room.opened;
r = await call(olga, "DELETE", `${W}/channels/${cellar.id}/members/${marco.id}`);
await settle();
const left = heard(marco, "voice-left", cellar.id);
expect(r.status === 200 && left.length === 1 && left[0].data.reason === "removed" && left[0].data.peer === marcoSeat.peer, `somebody put out of the room is told their seat is gone (${r.status})`);
const states = room.heard("voice");
expect(states.length > 0 && states[states.length - 1].data.people.length === 1, "the room sees them leave the call at once");
const quiet = heard(marco, "voice-signal", cellar.id).length;
r = await call(olga, "POST", `${C}/signal`, { peer: olgaSeat.peer, to: marco.id, signals: [candidate] });
await settle();
expect(r.status === 404 && heard(marco, "voice-signal", cellar.id).length === quiet, `and receives no signal from that moment (${r.status})`);
r = await call(marco, "POST", `${C}/signal`, { peer: marcoSeat.peer, to: olga.id, signals: [candidate] });
expect(same(r, ghost), `nor sends one: the room is gone for them (${r.status})`);
r = await call(marco, "POST", `${C}/join`);
expect(same(r, ghost), `nor joins again (${r.status})`);
// his sockets were sent to ask again when he lost the room: he listens anew
ears.set(marco, socket(marco, `user:${marco.id}`));
await ears.get(marco)!.opened;

// --- the line a call leaves, and its end -----------------------------------------------------
let lines = ((await call(olga, "GET", `${W}/channels/${cellar.id}/messages`)).body.messages as any[]).filter((m) => m.voice);
expect(lines.length === 1 && lines[0].voice.endedAt === null && lines[0].userId === olga.id, "the room has one line saying a call began");
r = await call(olga, "POST", `${C}/leave`, { peer: olgaSeat.peer });
await settle();
expect(r.status === 200 && (await call(olga, "GET", C)).body.on === false, "the call ends when the last person leaves");
lines = ((await call(olga, "GET", `${W}/channels/${cellar.id}/messages`)).body.messages as any[]).filter((m) => m.voice);
expect(lines.length === 1 && lines[0].voice.endedAt !== null && lines[0].voice.peak === 2 && lines[0].voice.seconds >= 0, `and the same line then says how long it lasted and how many were in it (${JSON.stringify(lines[0]?.voice)})`);
expect(room.heard("message-edited").some((e) => e.data.id === lines[0].id && e.data.voice.endedAt), "which the room is told as it happens");
r = await call(olga, "POST", `${C}/beat`, { peer: olgaSeat.peer });
expect(r.status === 410, `a seat in a call that is over answers 410: how a browser learns (${r.status})`);
r = await call(olga, "POST", `${C}/leave`, { peer: olgaSeat.peer });
expect(r.status === 200, `leaving twice is leaving (${r.status})`);
const again = (await call(olga, "POST", `${C}/join`)).body;
expect(again.state.sessionId !== olgaSeat.state.sessionId && again.state.people.length === 1, "the room can have another call afterwards");
// the same person from a second tab: one seat, and the first tab is told
const second = (await call(olga, "POST", `${C}/join`)).body;
await settle();
const moved = heard(olga, "voice-left", cellar.id);
expect(second.state.people.length === 1 && moved.some((e) => e.data.reason === "elsewhere" && e.data.peer === again.peer), "joining from a second tab moves the seat, and the first tab is told");
r = await call(olga, "POST", `${C}/beat`, { peer: again.peer });
expect(r.status === 409, `the first tab's seat name is no longer good (${r.status})`);
// deleting the line takes the record of the call with it
await call(olga, "POST", `${C}/leave`, { peer: second.peer });

// --- an archived room ------------------------------------------------------------------------
const attic = (await call(olga, "POST", `${W}/channels`, { slug: "attic", name: "attic", kind: "public", topic: "" })).body;
const A = `${W}/channels/${attic.id}/voice`;
const inAttic = (await call(nina, "POST", `${A}/join`)).body;
r = await call(olga, "PATCH", `${W}/channels/${attic.id}`, { archived: true });
await settle();
expect(r.status === 200 && heard(nina, "voice-left", attic.id).length === 1 && (await call(olga, "GET", A)).body.on === false, "archiving a room ends the call in it");
r = await call(nina, "POST", `${A}/join`);
expect(r.status === 403 && inAttic.peer, `and none starts in an archived room (${r.status})`);

// --- a room of announcements -------------------------------------------------------------------
const board = (await call(olga, "POST", `${W}/channels`, { slug: "board", name: "board", kind: "public", topic: "" })).body;
await call(olga, "PATCH", `${W}/channels/${board.id}`, { posting: "admins" });
const B = `${W}/channels/${board.id}/voice`;
r = await call(nina, "POST", `${B}/join`);
expect(r.status === 403, `where only admins write, a member does not start a call (${r.status})`);
const adaSeat = (await call(ada, "POST", `${B}/join`)).body;
r = await call(nina, "POST", `${B}/join`);
expect(r.status === 200 && r.body.state.people.length === 2, `but joins one an admin started (${r.status})`);
await call(nina, "POST", `${B}/leave`, { peer: r.body.peer });
await call(ada, "POST", `${B}/leave`, { peer: adaSeat.peer });

// --- a guest -------------------------------------------------------------------------------
const olgaG = (await call(olga, "POST", `${G}/join`)).body;
r = await call(gina, "POST", `${G}/join`);
expect(same(r, ghost), `a guest joins no call in a room they were not let into, public or not (${r.status})`);
await call(olga, "POST", `${W}/channels/${general.id}/members`, { userId: gina.id });
const ginaSeat = await call(gina, "POST", `${G}/join`);
expect(ginaSeat.status === 200 && ginaSeat.body.state.people.length === 2, `let into the room, the guest joins its call (${ginaSeat.status})`);
r = await call(gina, "POST", `${C}/join`);
expect(same(r, ghost), `and still no other (${r.status})`);
// removed from the workspace altogether, in the middle of the call
r = await call(olga, "DELETE", `${W}/members/${gina.id}`);
await settle();
expect(r.status === 200 && heard(gina, "voice-left", general.id).some((e) => e.data.reason === "removed"), `removed from the workspace, the guest's seat goes with it (${r.status})`);
r = await call(olga, "POST", `${G}/signal`, { peer: olgaG.peer, to: gina.id, signals: [candidate] });
expect(r.status === 404, `and no signal follows them out (${r.status})`);
// a room rings nobody
expect([ada, marco, nina].every((who) => heard(who, "voice-ring", general.id).length === 0), "a call in a room rings nobody");
await call(olga, "POST", `${G}/leave`, { peer: olgaG.peer });

// --- face to face -----------------------------------------------------------------------------
const dm = (await call(olga, "POST", `${W}/dms`, { userId: marco.id })).body;
const D = `${W}/channels/${dm.id}/voice`;
const olgaD = (await call(olga, "POST", `${D}/join`)).body;
await settle();
const rings = heard(marco, "voice-ring", dm.id);
expect(rings.length === 1 && rings[0].data.ringing === true && rings[0].data.from === olga.id && rings[0].data.fromName === "olga", "a call face to face rings the other person");
expect([ada, nina].every((who) => heard(who, "voice-ring", dm.id).length === 0), "and nobody else");
for (const [who, name] of [[nina, "a member"], [ada, "an admin"]] as const) {
  const tries = [await call(who, "GET", D), await call(who, "POST", `${D}/join`), await call(who, "POST", `${D}/signal`, { peer: olgaD.peer, to: olga.id, signals: [offer] })];
  expect(tries.every((a) => same(a, ghost)), `${name} cannot see or join a call between two other people (${tries.map((a) => a.status).join(" ")})`);
}
r = await call(marco, "POST", `${D}/decline`);
await settle();
expect(r.status === 200 && heard(olga, "voice-declined", dm.id).length === 1 && heard(marco, "voice-ring", dm.id).some((e) => e.data.ringing === false), `"not now" reaches the caller and stops the ringing (${r.status})`);
const marcoD = (await call(marco, "POST", `${D}/join`)).body;
expect(marcoD.state.people.length === 2, "the other person answers");
await call(marco, "POST", `${D}/leave`, { peer: marcoD.peer });
await call(olga, "POST", `${D}/leave`, { peer: olgaD.peer });
await settle();
const told = ((await call(marco, "GET", `${W}/channels/${dm.id}/messages`)).body.messages as any[]).filter((m) => m.voice);
expect(told.length === 1 && told[0].voice.peak === 2, "and the conversation keeps one line about it");
// its author deletes the line: what was kept of the call goes with it
r = await call(olga, "DELETE", `${W}/channels/${dm.id}/messages/${told[0].id}`);
expect(r.status === 200 && ((await call(marco, "GET", `${W}/channels/${dm.id}/messages`)).body.messages as any[]).every((m) => !m.voice), `deleting that line leaves nothing of the call (${r.status})`);

// --- the cap ------------------------------------------------------------------------------------
const hall = (await call(olga, "POST", `${W}/channels`, { slug: "hall", name: "hall", kind: "public", topic: "" })).body;
const H = `${W}/channels/${hall.id}/voice`;
const crowd: Client[] = [olga, ada, marco, nina];
while (crowd.length < MAX + 1) {
  const extra = await user(`p${crowd.length}`);
  const token = (await call(olga, "POST", `${W}/invites`, { role: "member" })).body.token;
  await call(extra, "POST", `/api/invites/${token}/accept`);
  crowd.push(extra);
}
const seats: string[] = [];
for (const who of crowd.slice(0, MAX)) seats.push((await call(who, "POST", `${H}/join`)).body.peer);
r = await call(olga, "GET", H);
expect(r.body.people.length === MAX, `${MAX} people are in one call`);
r = await call(crowd[MAX], "POST", `${H}/join`);
expect(r.status === 409 && /media server/.test(r.body.error) && r.body.error.includes(String(MAX)), `one more is refused, and told why (${r.status}: ${r.body.error})`);
r = await call(crowd[1], "POST", `${H}/join`);
expect(r.status === 200 && r.body.state.people.length === MAX, `somebody already in it comes back from another tab without taking a second seat (${r.status})`);
seats[1] = r.body.peer;
await call(crowd[2], "POST", `${H}/leave`, { peer: seats[2] });
r = await call(crowd[MAX], "POST", `${H}/join`);
expect(r.status === 200, `a seat that came free is taken (${r.status})`);
const lastSeat = r.body.peer;

// --- the limit on signalling: counted whatever RATE_LIMITS says ---------------------------------------
let refused = 0;
let retry = "";
for (let i = 0; i < 330; i++) {
  const res = await call(crowd[MAX], "POST", `${H}/signal`, { peer: lastSeat, to: olga.id, signals: [candidate] });
  if (res.status === 429) {
    refused++;
    retry = res.headers.get("retry-after") ?? "";
  }
}
expect(refused >= 20 && refused <= 40 && Number(retry) > 0, `300 signals in ten seconds pass and the rest are refused with a time to wait (${refused} refused, Retry-After ${retry})`);
r = await call(olga, "POST", `${H}/signal`, { peer: seats[0], to: crowd[MAX].id, signals: [candidate] });
expect(r.status === 200, `the limit is each person's own (${r.status})`);

// --- a seat that goes silent ---------------------------------------------------------------------
// everybody leaves but one, who then says nothing: no beat, no leave
for (const [i, who] of crowd.slice(0, MAX).entries()) if (i !== 2 && i !== 3) await call(who, "POST", `${H}/leave`, { peer: seats[i] });
await call(crowd[MAX], "POST", `${H}/leave`, { peer: lastSeat });
r = await call(olga, "GET", H);
expect(r.body.people.length === 1 && r.body.people[0].userId === nina.id, "one person is left in the call");
console.log("    waiting 45 seconds for a seat that says nothing to be let go...");
await Bun.sleep(45_000);
r = await call(olga, "GET", H);
expect(r.body.on === false && heard(nina, "voice-left", hall.id).some((e) => e.data.reason === "timeout"), "a seat not heard from for 35 seconds is let go, and the call ends with it");
const kept = ((await call(olga, "GET", `${W}/channels/${hall.id}/messages`)).body.messages as any[]).filter((m) => m.voice);
expect(kept.length === 1 && kept[0].voice.endedAt !== null && kept[0].voice.peak === MAX, `its line says it ended, and that ${MAX} were in it at most`);

for (const s of ears.values()) s.ws.close();
room.ws.close();
done();
