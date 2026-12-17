// bots, tokens and webhooks, checked against a running piazza started with
// OUTGOING_HOOKS=any (the receiver is on this machine):
//   bun probes/bots.ts http://localhost:5100
import { createHmac } from "node:crypto";
import { base, call, done, expect, probePort, settle, user, workspace, type Client } from "./kit";

const out = `http://127.0.0.1:${probePort(1)}`;

const olga = await user("olga");
const marco = await user("marco");
const sam = await user("sam");
const { W, general, slug } = await workspace("bt", "Bots", olga, [[marco, "member"]]);
const G = `${W}/channels/${general.id}`;
const nobody: Client = { cookies: new Map(), name: "", id: 0, username: "" };
const asToken = (token: string, method: string, path: string, body?: unknown) =>
  fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) }).then(
    async (res) => ({ status: res.status, body: await res.json().catch(() => null) }),
  );

// --- a bot and its token ----------------------------------------------------------
let r = await call(marco, "POST", `${W}/bots`, { name: "Deploys" });
expect(r.status === 403, `a member makes no bot (${r.status})`);
r = await call(olga, "POST", `${W}/bots`, { name: "Deploys" });
expect(r.status === 201 && /^pz_[0-9a-f]{48}$/.test(r.body.secret), `an admin makes one and is shown its token, once (${r.status})`);
const bot = r.body.id as number;
const token = r.body.secret as string;
r = await call(olga, "GET", `${W}/integrations`);
expect(r.body.bots.length === 1 && r.body.bots[0].name === "Deploys" && !JSON.stringify(r.body).includes(token), "it is listed, without its token");
let t = await asToken(token, "GET", "/api/me");
expect(t.status === 200 && t.body.userId === bot && t.body.displayName === "Deploys", `the token is its bot (${t.status})`);
t = await asToken(token, "POST", `${G}/messages`, { body: "deployed 1.4.2 to production" });
expect(t.status === 201 && t.body.userId === bot && t.body.displayName === "Deploys", `and writes in a room as it, with no cookie and no csrf token (${t.status})`);
t = await asToken(token, "GET", `${G}/messages`);
expect(t.status === 200 && t.body.messages.some((m: any) => m.body.startsWith("deployed")), `and reads it (${t.status})`);
const view = (await call(marco, "GET", W)).body;
expect(view.members.find((p: any) => p.id === bot)?.bot === true && view.members.find((p: any) => p.id === marco.id).bot === false, "people see which of them is a bot");
const board = (await call(olga, "POST", `${W}/channels`, { slug: "board", name: "board", kind: "private", topic: "" })).body;
t = await asToken(token, "GET", `${W}/channels/${board.id}/messages`);
expect(t.status === 404, `a private room it was not let into is closed to it (${t.status})`);
for (const [what, method, path, body] of [
  ["read the integrations", "GET", `${W}/integrations`, undefined],
  ["make a bot", "POST", `${W}/bots`, { name: "x" }],
  ["write an invite", "POST", `${W}/invites`, { role: "member" }],
  ["read the record", "GET", `${W}/actions`, undefined],
  ["open a workspace", "POST", "/api/workspaces", { slug: "x-x", name: "x" }],
  ["change a profile", "PATCH", "/api/profile", { displayName: "x", statusEmoji: "", statusText: "", bio: "" }],
  ["turn on a second step", "POST", "/api/profile/two-step/begin", { password: "x" }],
  ["read the instance's admin page", "GET", "/api/admin/overview", undefined],
] as const) {
  t = await asToken(token, method, path, body);
  expect(t.status === 403, `a token does not ${what} (${t.status})`);
}
t = await asToken("pz_" + "0".repeat(48), "GET", "/api/me");
expect(t.status === 401, `a token nobody made opens nothing (${t.status})`);
r = await call(nobody, "POST", "/api/login", { username: view.members.find((p: any) => p.id === bot).username, password: "!" });
expect(r.status === 401, `nobody signs in as a bot (${r.status})`);
r = await call(olga, "POST", `${W}/bots/${bot}/token`);
expect(r.status === 200 && r.body.secret !== token, `a new token is cut for it (${r.status})`);
t = await asToken(token, "GET", "/api/me");
expect(t.status === 401, `and the old one opens nothing (${t.status})`);
const cut = r.body.secret as string;
t = await asToken(cut, "GET", "/api/me");
expect(t.status === 200, `the new one does (${t.status})`);
const other = await workspace("bt2", "Other", sam);
t = await asToken(r.body.secret, "GET", other.W);
expect(t.status === 404, `a bot is of one workspace: another is not there for it (${t.status})`);

// --- an address that writes in a room ----------------------------------------------
r = await call(olga, "POST", `${W}/webhooks`, { name: "CI", channelId: general.id });
expect(r.status === 201 && r.body.url.endsWith(`/api/hooks/${r.body.secret}`), `an admin makes an address that writes in a room (${r.status})`);
const hook = `/api/hooks/${r.body.secret}`;
const hookId = r.body.id;
const post = (path: string, body: unknown, type = "application/json") =>
  fetch(base + path, { method: "POST", headers: { "content-type": type }, body: typeof body === "string" ? body : JSON.stringify(body) }).then(async (res) => ({ status: res.status, body: await res.json().catch(() => null) }));
let h = await post(hook, { text: "build 812 is green" });
expect(h.status === 201 && h.body.ok === true, `what is posted to it is said there (${h.status})`);
r = await call(marco, "GET", `${G}/messages`);
const said = (r.body.messages as any[]).find((m) => m.id === h.body.id);
expect(said?.body === "build 812 is green" && said.displayName === "CI", "in the webhook's own name");
// in a thread: the address answers under a message of its room, and the room's flow does not show it
const under = (await call(marco, "POST", `${G}/messages`, { body: "how is the build?" })).body;
h = await post(hook, { text: "green, in the thread", thread: under.id });
r = await call(marco, "GET", `${G}/messages/${under.id}/thread`);
const inThread = (r.body.answers as any[]).find((m) => m.body === "green, in the thread");
expect(h.status === 201 && inThread?.threadRoot === under.id && inThread.displayName === "CI", `with a thread named, what is posted is an answer in it (${h.status})`);
r = await call(marco, "GET", `${G}/messages`);
expect(!(r.body.messages as any[]).some((m) => m.body === "green, in the thread"), "and stays out of the room");
h = await post(hook, { text: "green, for everybody", thread: under.id, alsoInRoom: true });
r = await call(marco, "GET", `${G}/messages`);
expect(h.status === 201 && (r.body.messages as any[]).some((m) => m.body === "green, for everybody" && m.threadRoot === under.id), `unless the room is asked for as well (${h.status})`);
h = await post(hook, { text: "under nothing", thread: 999999999 });
expect(h.status === 400, `a thread that is not in its room is refused (${h.status})`);
h = await post(hook, { body: "also under this name" });
expect(h.status === 201, `text or body, either is taken (${h.status})`);
h = await post(hook, { text: "" });
expect(h.status === 400, `nothing is not a message (${h.status})`);
h = await post(hook, "text=hello", "application/x-www-form-urlencoded");
expect(h.status === 400 || h.status === 415, `what is not json is refused (${h.status})`);
h = await post("/api/hooks/" + "0".repeat(48), { text: "x" });
expect(h.status === 404, `an address nobody made writes nowhere (${h.status})`);
await call(olga, "PATCH", `${G.replace(String(general.id), String(general.id))}`, { posting: "admins" });
h = await post(hook, { text: "into a room of announcements" });
expect(h.status === 201, `it writes where an admin pointed it, a room of announcements included (${h.status})`);
await call(olga, "PATCH", G, { posting: "everyone" });

// --- the same address, in the format tools already speak: Slack's -------------------
const slack = (path: string, body: unknown, type = "application/json") =>
  fetch(base + path, { method: "POST", headers: { "content-type": type }, body: typeof body === "string" ? body : JSON.stringify(body) }).then(async (res) => ({
    status: res.status,
    type: res.headers.get("content-type") ?? "",
    text: await res.text(),
  }));
const inRoom = async (room: number, body: string) => ((await call(olga, "GET", `${W}/channels/${room}/messages`)).body.messages as any[]).find((m) => m.body === body);
const calledIn = async (c: Client) => (await call(c, "GET", W)).body.channels.find((x: any) => x.id === general.id)?.mentions ?? 0;
let s = await slack(hook, { channel: "#board", username: "Grafana", icon_emoji: ":fire:", icon_url: `${out}/icon.png`, text: "disk on <https://grafana.example.com/d/1|db-1> is *full* &amp; growing" });
expect(s.status === 200 && s.text === "ok" && s.type.startsWith("text/plain"), `a post in Slack's format is answered as Slack answers (${s.status} ${s.text})`);
const alert = ":fire: **Grafana**\ndisk on db-1 (https://grafana.example.com/d/1) is **full** & growing";
expect((await inRoom(general.id, alert))?.displayName === "CI", "and said in the room in piazza's formatting, in the webhook's name, under the name the tool gave itself");
expect(!(await inRoom(board.id, alert)) && !((await call(olga, "GET", `${W}/channels/${board.id}/messages`)).body.messages as any[]).some((m) => m.body.includes("Grafana")), "the room a payload asks for is not written in");
s = await slack(hook, {
  text: "not shown beside blocks",
  blocks: [
    { type: "header", text: { type: "plain_text", text: "Deploy finished" } },
    { type: "section", text: { type: "mrkdwn", text: "Version *1.4.2* is out" }, fields: [{ type: "mrkdwn", text: "*Env:* production" }] },
    { type: "actions", elements: [{ type: "button", text: { type: "plain_text", text: "Roll back" }, value: "x" }] },
  ],
  attachments: [{ color: "good", title: "Run 812", title_link: "https://ci.example.com/812", fields: [{ title: "Took", value: "3m", short: true }], footer: "ci" }],
});
expect(
  s.status === 200 && Boolean(await inRoom(general.id, "## Deploy finished\n\nVersion **1.4.2** is out\n\n**Env:** production\n\n**Run 812** (https://ci.example.com/812)\n\n**Took**: 3m\n\n_ci_")),
  `blocks and attachments are flattened to words (${s.status} ${s.text})`,
);
s = await slack(hook, "payload=" + encodeURIComponent(JSON.stringify({ text: "from a *form*, as <https://example.com|older tools> send it" })), "application/x-www-form-urlencoded");
expect(s.status === 200 && s.text === "ok" && Boolean(await inRoom(general.id, "from a **form**, as older tools (https://example.com) send it")), `a form with a payload field is taken too (${s.status} ${s.text})`);
s = await slack(`${hook}/slack`, { text: "only *text*, at the address for Slack's" });
expect(s.status === 200 && s.text === "ok" && Boolean(await inRoom(general.id, "only **text**, at the address for Slack's")), `with /slack after the address, text alone is read as Slack's (${s.status} ${s.text})`);
h = await post(hook, { text: "only *text*, at the address itself" });
expect(h.status === 201 && Boolean(await inRoom(general.id, "only *text*, at the address itself")), `without it, text alone is piazza's own, as it was (${h.status})`);
const before = await calledIn(marco);
s = await slack(hook, { username: "@channel", text: `<!channel> <!here> <!everyone> @channel @here <@U024BE7LH> @${marco.username} the build is red`, attachments: [{ pretext: "<!channel>", title: "@here", text: "@channel", fields: [{ title: "@channel", value: "<!here>" }], footer: "@here" }] });
const after = await calledIn(marco);
const rang = ((await call(marco, "GET", `${G}/messages`)).body.messages as any[]).find((m) => m.body.includes("the build is red"));
expect(s.status === 200 && Boolean(rang) && after === before, `a payload that calls the room, in every way Slack has, rings nobody (${before} -> ${after})`);
expect(Boolean(rang) && !/(^|[^a-z0-9._@-])@[a-z0-9]/i.test(rang.body) && rang.body.replaceAll("​", "").includes(`@channel @here @U024BE7LH @${marco.username} the build is red`), "and the words are still there to read");
for (const [what, path, body, type, why] of [
  ["attachments that are no list", hook, `{"channel": "#general", "attachments": {}}`, "application/json", "invalid_payload"],
  ["nothing to say", `${hook}/slack`, `{}`, "application/json", "no_text"],
  ["only pictures and buttons", hook, `{"blocks": [{"type": "image", "image_url": "${out}/x.png", "alt_text": "x"}, {"type": "actions"}]}`, "application/json", "no_text"],
  ["a form without a payload", hook, "text=hello", "application/x-www-form-urlencoded", "invalid_payload"],
  ["what is not json", `${hook}/slack`, "deploy finished", "text/plain", "invalid_payload"],
  ["a payload nested a thousand deep", hook, `{"channel": "c", "x": ${"[".repeat(1000)}${"]".repeat(1000)}}`, "application/json", "invalid_payload"],
] as const) {
  s = await slack(path, body, type);
  expect(s.status === 400 && s.text.startsWith(why), `not with ${what}: 400 and a few words (${s.status} ${s.text})`);
}
s = await slack(hook, `{"channel": "c", "text": "${"x".repeat(1 << 20)}"}`);
expect(s.status === 413, `a body over a megabyte is refused as it always was (${s.status})`);
s = await slack(hook, { channel: "c", text: "long ".repeat(4000) });
r = await call(marco, "GET", `${G}/messages`);
expect(s.status === 200 && (r.body.messages as any[]).some((m) => m.body.startsWith("long long") && m.body.endsWith("…") && [...m.body].length <= 8000), `a message longer than a message may be is cut, and says so (${s.status})`);
s = await slack("/api/hooks/" + "0".repeat(48) + "/slack", { text: "x" });
expect(s.status === 404, `an address nobody made writes nowhere, with /slack either (${s.status})`);

r = await call(marco, "DELETE", `${W}/webhooks/${hookId}`);
expect(r.status === 403, `a member removes none (${r.status})`);
r = await call(olga, "DELETE", `${W}/webhooks/${hookId}`);
h = await post(hook, { text: "after it was removed" });
expect(r.status === 200 && h.status === 404, `removed, the address writes nothing (${h.status})`);
r = await call(marco, "GET", `${G}/messages`);
expect((r.body.messages as any[]).some((m) => m.body === "build 812 is green"), "what it said before stays");

// --- piazza posts to an address ------------------------------------------------------
const mode = (await call(olga, "GET", `${W}/integrations`)).body.outgoingTo;
const got: { body: any; signature: string; raw: string }[] = [];
const receiver = Bun.serve({
  hostname: "127.0.0.1",
  port: probePort(1),
  async fetch(req) {
    const raw = await req.text();
    got.push({ body: JSON.parse(raw), signature: req.headers.get("x-piazza-signature") ?? "", raw });
    const ev = JSON.parse(raw);
    if (ev.trigger === "/weather") return Response.json({ text: `sunny in ${ev.text}` });
    if (ev.text === "loop") return Response.json({ text: "/weather Rome" });
    return new Response(null, { status: 204 });
  },
});
r = await call(olga, "POST", `${W}/outgoing`, { name: "Weather", channelId: general.id, url: `${out}/in`, trigger: "/weather" });
expect(r.status === 201 && r.body.secret.length === 48, `an admin points a word at an address (${r.status})`);
const secret = r.body.secret as string;
r = await call(olga, "POST", `${W}/outgoing`, { name: "Everything", channelId: general.id, url: `${out}/all`, trigger: "" });
const allSecret = r.body.secret as string;
// a word that begins with a slash is a command of the room, in the composer's menu, for whoever reads it
r = await call(marco, "GET", `${G}/commands`);
expect(r.status === 200 && JSON.stringify(r.body.commands) === JSON.stringify(mode === "any" ? [{ command: "/weather", bot: "Weather" }] : []), `the room's commands are its bots' slashed words (${JSON.stringify(r.body)})`);
r = await call(sam, "GET", `${G}/commands`);
expect(r.status === 404, `nobody outside the workspace reads them (${r.status})`);
for (const [what, body] of [
  ["a file address", { name: "x", channelId: general.id, url: "file:///etc/passwd", trigger: "" }],
  ["a password in it", { name: "x", channelId: general.id, url: "https://user:pass@example.com/", trigger: "" }],
  ["two words", { name: "x", channelId: general.id, url: "https://example.com/", trigger: "two words" }],
  ["a room that is not there", { name: "x", channelId: 999999999, url: "https://example.com/", trigger: "" }],
] as const) {
  r = await call(olga, "POST", `${W}/outgoing`, body);
  expect(r.status === 400 || r.status === 404, `not with ${what} (${r.status})`);
}
if (mode === "any") {
  const asked = (await call(marco, "POST", `${G}/messages`, { body: "/weather Turin" })).body;
  await settle(1500);
  const heard = got.find((g) => g.body.trigger === "/weather");
  expect(heard?.body.text === "Turin" && heard.body.message.id === asked.id && heard.body.message.user.username === marco.username && heard.body.workspace === slug && heard.body.channel.id === general.id, "a message that begins with the word is posted there, with who said it and where");
  expect(heard?.signature === "sha256=" + createHmac("sha256", secret).update(heard!.raw).digest("hex"), "signed with the hook's secret, over the bytes as sent");
  const all = got.filter((g) => g.body.trigger === "" && g.body.message.id === asked.id);
  expect(all.length === 1 && all[0].signature === "sha256=" + createHmac("sha256", allSecret).update(all[0].raw).digest("hex"), "a hook with no word hears it too, under its own secret");
  r = await call(marco, "GET", `${G}/messages`);
  const answer = (r.body.messages as any[]).find((m) => m.body === "sunny in Turin");
  expect(answer?.displayName === "Weather" && answer.replyTo?.id === asked.id, "what the address answers is said in the room, in the hook's name, as an answer");
  const before = got.length;
  await call(marco, "POST", `${G}/messages`, { body: "no word here" });
  await settle(1200);
  expect(got.length === before + 1 && got.at(-1)!.body.trigger === "", "a message without the word reaches only the hook that hears everything");
  // in a thread: the address is told which, and what it answers stays there
  const forecast = (await call(marco, "POST", `${G}/messages`, { body: "the week ahead" })).body;
  const asking = (await call(marco, "POST", `${G}/messages`, { body: "/weather Bergen", replyTo: forecast.id })).body;
  await settle(1500);
  const heardThere = got.find((g) => g.body.trigger === "/weather" && g.body.message.id === asking.id);
  expect(heardThere?.body.message.threadRoot === forecast.id && heardThere?.body.message.alsoInRoom === false && heard?.body.message.threadRoot === 0, "the address is told which thread a message is in, and 0 for one said in the room");
  r = await call(marco, "GET", `${G}/messages/${forecast.id}/thread`);
  const there = (r.body.answers as any[]).some((m) => m.body === "sunny in Bergen" && m.displayName === "Weather");
  r = await call(marco, "GET", `${G}/messages`);
  expect(there && !(r.body.messages as any[]).some((m) => m.body === "sunny in Bergen"), "and what it answers to a question asked in a thread stays in the thread");
  // what a bot says wakes no hook: an answer that begins with the word does not call the address again
  const mark = got.length;
  await call(marco, "POST", `${G}/messages`, { body: "loop" });
  await settle(1800);
  const after = got.slice(mark);
  expect(after.length === 1 && after[0].body.text === "loop", `a hook's own answer wakes no hook (${after.length} calls)`);
  // nor does what a bot says with its token, whatever word it begins with
  const quiet = got.length;
  t = await asToken(cut, "POST", `${G}/messages`, { body: "/weather Oslo" });
  await settle(1500);
  expect(t.status === 201 && got.length === quiet, `what a bot says with its token wakes no hook (${got.length - quiet} calls)`);
  r = await call(marco, "GET", `${G}/messages`);
  expect((r.body.messages as any[]).some((m) => m.body === "/weather Rome" && m.displayName === "Everything") && !(r.body.messages as any[]).some((m) => m.body === "sunny in Rome"), "the answer is said, and goes no further");
  r = await call(olga, "GET", `${W}/integrations`);
  expect(r.body.outgoing.every((o: any) => o.lastStatus >= 200 && o.lastStatus < 300 && !o.stopped), "each says how its last delivery went");
} else {
  await call(marco, "POST", `${G}/messages`, { body: "/weather Turin" });
  await settle(1500);
  expect(got.length === 0, `with OUTGOING_HOOKS=${mode} an address on this machine is never posted to`);
}
r = await call(olga, "GET", `${W}/actions`);
const record = (r.body.actions as any[]).map((a) => a.action);
expect(["bot-made", "bot-rekeyed", "webhook-made", "webhook-removed", "outgoing-hook-made"].every((a) => record.includes(a)), "the record holds all of it");
receiver.stop(true);
done();
