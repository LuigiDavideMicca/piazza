// The demo, from outside, against a piazza started with DEMO=on, a small
// DEMO_VISITORS and DEMO_UPLOAD_KB (ci.yml):  bun probes/demo.ts http://localhost:3000
//
// A visitor walks in with no address and no password, finds the demo
// filled, talks in it - and then tries, one by one, everything the demo
// keeps from them: an invite written or taken, a workspace, a token, a bot,
// a webhook, a letter, a push, a gif search, a call, an export, an identity
// provider, a word to somebody outside the demo, a file past the cap, and
// whatever would change the demo for the next visitor. Then the cap of
// visitors holds, and none of it is counted on the instance.
import { browser, call, done, expect, run, user, type Client } from "./kit";

const visitors = Number(process.env.DEMO_VISITORS ?? 4);
const uploadKB = Number(process.env.DEMO_UPLOAD_KB ?? 64);

let r = await call(await browser(), "GET", "/api/instance");
expect(r.status === 200 && r.body.demo === true, `the server says it has a demo (${r.body.demo})`);
const statsBefore = (await call(await browser(), "GET", "/api/stats")).body;

// the demo is made at the start, behind the boot: a moment may pass
async function walkIn(): Promise<{ c: Client; status: number; body: any }> {
  const c = await browser();
  for (let i = 0; i < 30; i++) {
    const res = await call(c, "POST", "/api/demo", { language: "en" });
    if (res.status !== 503 || !String(res.body?.error ?? "").includes("being made")) {
      c.id = res.body?.userId ?? 0;
      return { c, status: res.status, body: res.body };
    }
    await Bun.sleep(1000);
  }
  return { c, status: 503, body: null };
}

// --- in, with nothing asked --------------------------------------------------------------
const first = await walkIn();
const v = first.c;
expect(first.status === 201 && first.body?.workspace === "demo" && v.id > 0, `a visitor walks in with one click (${first.status} ${JSON.stringify(first.body)})`);
r = await call(v, "GET", "/api/me");
expect(r.status === 200 && r.body.demo === true && r.body.username.startsWith("visitor-"), `and is signed in as a visitor (${r.body.username})`);
r = await call(v, "POST", "/api/demo", {});
expect(r.status === 200 && r.body.userId === v.id, `asking again is the same visitor (${r.status})`);

const W = "/api/w/demo";
const view = (await call(v, "GET", W)).body;
const rooms = new Map<string, number>((view.channels as any[]).filter((c) => c.kind === "public").map((c) => [c.slug, c.id]));
expect(["general", "studio", "website", "orders", "random"].every((s) => rooms.has(s)), `the demo has its rooms (${[...rooms.keys()].join(", ")})`);
expect((view.members as any[]).length >= 10, `and its people, the visitor among them (${view.members?.length})`);
expect(view.can && !view.can.invite && !view.can.pin && !view.can.addEmoji && !view.can.openPublicRoom, `the page offers a visitor none of what changes the demo (${JSON.stringify(view.can)})`);
const dm = (view.channels as any[]).find((c) => c.kind === "dm");
expect(!!dm, "a word of welcome waits in a conversation of their own");

const general = rooms.get("general")!;
let list = (await call(v, "GET", `${W}/channels/${general}/messages`)).body.messages as any[];
const poll = list.find((m) => m.poll);
const pinned = list.find((m) => m.pinnedAt || m.pinned);
expect(!!poll && poll.poll.options.length === 3, "#general asks a question");
expect(!!pinned, "and keeps a message pinned");
const studio = (await call(v, "GET", `${W}/channels/${rooms.get("studio")}/messages`)).body.messages as any[];
expect(studio.some((m) => (m.attachments ?? []).some((a: any) => a.width > 0)), "#studio has pictures");
expect(studio.some((m) => (m.reactions ?? []).some((x: any) => x.emoji === ":kiln:")), "and the workspace's own emoji among its reactions");
r = await call(v, "GET", `${W}/channels/${rooms.get("website")}/links`);
expect(r.status === 200 && r.body.links.length === 3, `#website keeps links at its top (${r.body.links?.length})`);

// --- talking ----------------------------------------------------------------------------
r = await call(v, "POST", `${W}/channels/${general}/messages`, { body: `hello from the probe ${run}` });
expect(r.status === 201, `a visitor writes (${r.status})`);
const mine = r.body.id;
r = await call(v, "POST", `${W}/channels/${general}/messages/${mine}/reactions`, { emoji: "👍" });
expect(r.status === 200, `reacts (${r.status})`);
r = await call(v, "POST", `${W}/channels/${general}/messages/${poll.id}/vote`, { optionId: poll.poll.options[1].id });
expect(r.status === 200, `votes (${r.status})`);
r = await call(v, "POST", `${W}/channels/${general}/messages`, { body: "an answer", replyTo: list[list.length - 1].id });
expect(r.status === 201, `answers in a thread (${r.status})`);
r = await call(v, "PATCH", `${W}/channels/${general}/messages/${mine}`, { body: `hello again ${run}` });
expect(r.status === 200, `edits what they wrote (${r.status})`);
r = await call(v, "GET", `${W}/search?q=glaze`);
expect(r.status === 200, `searches (${r.status})`);

// a small file, and not a large one
const small = new FormData();
small.append("file", new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])], "small.png"));
r = await call(v, "POST", `${W}/channels/${general}/attachments`, small);
expect(r.status === 201, `sends a small file (${r.status})`);
const big = new FormData();
big.append("file", new File([new Uint8Array((uploadKB + 8) * 1024)], "big.bin"));
r = await call(v, "POST", `${W}/channels/${general}/attachments`, big);
expect(r.status === 413 || r.status === 400, `not one past DEMO_UPLOAD_KB (${r.status})`);

// --- what the demo keeps from them ---------------------------------------------------------
const someone = await user("outsider");
const theirs = `outside-${run}`;
await call(someone, "POST", "/api/workspaces", { slug: theirs, name: "Outside" });
const invite = (await call(someone, "POST", `/api/w/${theirs}/invites`, { role: "member" })).body.token;

const forbidden: Array<[string, string, unknown, string]> = [
  ["POST", `${W}/invites`, { role: "member" }, "writes an invite"],
  ["POST", `${W}/invites/bulk`, { emails: ["a@example.test"] }, "invites by the dozen"],
  ["POST", `/api/invites/${invite}/accept`, undefined, "takes an invite to a real workspace"],
  ["POST", "/api/workspaces", { slug: `v-${run}`, name: "Mine" }, "opens a workspace"],
  ["POST", "/api/imports", undefined, "brings a workspace in"],
  ["POST", `${W}/tokens`, { name: "t", scopes: ["read"] }, "cuts a token"],
  ["POST", `${W}/bots`, { name: "b" }, "makes a bot"],
  ["POST", `${W}/webhooks`, { name: "w", channelId: general }, "makes a webhook"],
  ["POST", `${W}/outgoing`, { name: "o", url: "https://example.com/hook" }, "makes an outgoing webhook"],
  ["GET", `${W}/integrations`, undefined, "reads the integrations"],
  ["GET", "/api/gifs?q=cat", undefined, "searches gifs"],
  ["POST", "/api/push/subscriptions", { endpoint: "https://push.example/x", keys: { p256dh: "x", auth: "y" } }, "subscribes to pushes"],
  ["POST", "/api/profile/email", { email: "someone@example.test", password: "x" }, "gives an address mail would go to"],
  ["POST", "/api/password/forgot", { email: "someone@example.test" }, "asks for a reset letter"],
  ["POST", "/api/profile/password", { current: "", password: "correct horse battery staple" }, "sets a password"],
  ["POST", "/api/profile/two-step/begin", { password: "" }, "sets a second step up"],
  ["POST", "/api/profile/passkeys/begin", {}, "makes a passkey"],
  ["GET", `${W}/export`, undefined, "exports the workspace"],
  ["POST", `${W}/exports`, {}, "asks for an archive"],
  ["GET", "/api/profile/export", undefined, "exports their own words"],
  ["GET", "/api/scim/v2/Users", undefined, "speaks SCIM"],
  ["POST", `${W}/directory/tokens`, {}, "cuts a SCIM token"],
  ["POST", `${W}/channels/${general}/voice/join`, {}, "starts a call"],
  ["POST", `${W}/channels`, { slug: `r${run}`, name: "mine", kind: "public" }, "opens a room"],
  ["PATCH", `${W}/channels/${general}`, { topic: "vandalised" }, "changes a room's topic"],
  ["PUT", `${W}/channels/${general}/links`, { links: [] }, "takes the links away"],
  ["POST", `${W}/channels/${general}/messages/${pinned?.id ?? mine}/pin`, {}, "unpins the welcome"],
  ["PATCH", W, { name: "Vandals" }, "renames the workspace"],
  ["PATCH", "/api/profile", { displayName: "Somebody Real" }, "changes their name"],
  ["POST", "/api/profile/delete", {}, "deletes the account the demo made"],
  ["GET", "/api/admin/overview", undefined, "opens the admin page"],
  ["POST", "/api/login", { username: someone.username, password: "correct horse battery staple" }, "signs in as somebody else over the visit"],
];
for (const [method, path, body, what] of forbidden) {
  r = await call(v, method, path, body);
  expect(r.status === 403, `a visitor who ${what} is refused (${method} ${path}: ${r.status})`);
}
// an emoji is a form: the same answer
const emoji = new FormData();
emoji.append("name", "mine");
emoji.append("file", new File([new Uint8Array(16)], "e.png"));
r = await call(v, "POST", `${W}/emoji`, emoji);
expect(r.status === 403, `a visitor who adds an emoji is refused (${r.status})`);

// nothing outside the demo is theirs to read or to write to
r = await call(v, "GET", `/api/w/${theirs}`);
expect(r.status === 404, `a real workspace is not there for a visitor (${r.status})`);
r = await call(v, "POST", `${W}/dms`, { userId: someone.id });
expect(r.status === 404, `nor is anybody outside the demo to talk to (${r.status})`);
r = await call(someone, "GET", W);
expect(r.status === 404, `and the demo is not there for a real account (${r.status})`);

// --- the cap ----------------------------------------------------------------------------
const more: number[] = [];
for (let i = 1; i < visitors; i++) more.push((await walkIn()).status);
expect(more.every((s) => s === 201), `visitors walk in up to DEMO_VISITORS (${more.join(", ")})`);
const past = await walkIn();
expect(past.status === 503, `and nobody past it (${past.status} ${JSON.stringify(past.body)})`);

// a real account is not signed out by it
r = await call(someone, "POST", "/api/demo", {});
expect(r.status === 409, `a real account asking for the demo is told to sign out first (${r.status})`);

// --- counted nowhere ----------------------------------------------------------------------
const statsAfter = (await call(await browser(), "GET", "/api/stats")).body;
expect(
  statsAfter.people === statsBefore.people + 1 && statsAfter.messages === statsBefore.messages && statsAfter.workspaces === statsBefore.workspaces + 1,
  `the about page counts the outsider and their workspace, and nothing of the demo (${JSON.stringify(statsBefore)} -> ${JSON.stringify(statsAfter)})`,
);

// and signing out ends the visit
r = await call(v, "POST", "/api/logout");
r = await call(v, "GET", "/api/me");
expect(r.status === 401, `a visitor signs out (${r.status})`);

done();
