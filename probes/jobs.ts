// work that survives a restart, checked against a running piazza:
//   OUTGOING_HOOKS=any INSTANCE_ADMINS=jobsadmin  bun probes/jobs.ts http://localhost:5100
// and across a restart, in three steps:
//   bun probes/jobs.ts http://localhost:5100 prepare   (posts to an address that is down)
//   ...stop the app, start it again...
//   bun probes/jobs.ts http://localhost:5100 after     (the address is up: every post arrives, once)
//
// The admin page's door to the queue - read, retry, throw away - is for
// instance admins and nobody else, and shows what failed without what it
// carried. A post to an outgoing webhook whose address fails twice and
// then answers is delivered once, the same delivery each time it is tried.
// One the address refuses for good is given up at once, kept with the
// reason, and its address's secret path is not in the reason.
import { createHmac } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { base, browser, call, done, expect, probePort, run, settle, user, workspace, type Client } from "./kit";

const kept = join(tmpdir(), "piazza-jobs-probe.json");
const password = "correct horse battery staple";

// the instance admin INSTANCE_ADMINS names: made by the first run, signed in by the next
async function admin(): Promise<Client> {
  const c = await browser();
  c.username = "jobsadmin";
  const made = await call(c, "POST", "/api/signup", { email: `jobsadmin-${run}@example.test`, username: c.username, displayName: "Jobs admin", password });
  if (made.status === 201) {
    c.id = made.body.userId;
    return c;
  }
  const signed = await call(c, "POST", "/api/login", { username: c.username, password });
  if (signed.status !== 200) throw new Error(`the jobs admin neither signs up nor in (${made.status}, ${signed.status})`);
  return c;
}

const say = async (who: Client, W: string, room: number, body: string) => (await call(who, "POST", `${W}/channels/${room}/messages`, { body })).body;
const work = async (who: Client) => (await call(who, "GET", "/api/admin/jobs")).body;
const count = (w: any, kind: string, state: string) => (w.counts as any[]).find((c) => c.kind === kind && c.state === state)?.n ?? 0;

// --- across a restart -----------------------------------------------------------------
if (process.argv[3] === "prepare") {
  const olga = await user("olga");
  const { slug, W, general } = await workspace("jr", "Restart", olga);
  // nothing listens there yet: every try fails, and the posts wait
  const made = await call(olga, "POST", `${W}/outgoing`, { name: "Later", channelId: general.id, url: `http://127.0.0.1:${probePort(3)}/restart`, trigger: "" });
  if (made.status !== 201) throw new Error(`prepare: the hook was not made (${made.status}): is the app running with OUTGOING_HOOKS=any?`);
  const ids: number[] = [];
  for (let i = 0; i < 5; i++) ids.push((await say(olga, W, general.id, `before the restart ${i}`)).id);
  await settle(1500);
  const boss = await admin();
  const w = await work(boss);
  if (count(w, "webhook", "ready") + count(w, "webhook", "running") < ids.length) throw new Error(`prepare: the posts are not waiting (${JSON.stringify(w.counts)})`);
  await Bun.write(kept, JSON.stringify({ username: olga.username, slug, ids, secret: made.body.secret }));
  console.log(`prepared: ${ids.length} posts wait for an address that is down`);
  process.exit(0);
}

if (process.argv[3] === "after") {
  const { username, ids, secret } = await Bun.file(kept).json();
  const arrived: { id: number; delivery: string; signed: boolean }[] = [];
  const receiver = Bun.serve({
    hostname: "127.0.0.1",
    port: probePort(3),
    async fetch(req) {
      const raw = await req.text();
      arrived.push({
        id: JSON.parse(raw).message.id,
        delivery: req.headers.get("x-piazza-delivery") ?? "",
        signed: req.headers.get("x-piazza-signature") === "sha256=" + createHmac("sha256", secret).update(raw).digest("hex"),
      });
      return new Response(null, { status: 204 });
    },
  });
  const olga = await browser();
  olga.username = username;
  expect((await call(olga, "POST", "/api/login", { username, password })).status === 200, "the account of the first run signs in after the restart");
  // the retries were spaced while nothing listened: the longest wait among them is forty seconds
  for (let i = 0; i < 120 && new Set(arrived.map((a) => a.id)).size < ids.length; i++) await settle(500);
  await settle(1500);
  expect(ids.every((id: number) => arrived.filter((a) => a.id === id).length === 1), `every post written before the restart arrives after it, once each (${arrived.length} for ${ids.length})`);
  expect(arrived.every((a) => a.signed && a.delivery.startsWith("webhook:")), "signed as before, and named by their delivery");
  receiver.stop(true);
  done();
}

// --- who may look ---------------------------------------------------------------------
const boss = await admin();
const olga = await user("olga");
const marco = await user("marco");
const nobody = await browser();
const { W, general } = await workspace("jb", "Jobs", olga, [[marco, "member"]]);

let r = await call(boss, "GET", "/api/admin/jobs");
expect(r.status === 200 && Array.isArray(r.body.counts) && Array.isArray(r.body.dead), `an instance admin reads the work (${r.status})`);
for (const [who, name] of [[olga, "a workspace owner"], [marco, "a member"], [nobody, "nobody signed in"]] as const) {
  expect((await call(who, "GET", "/api/admin/jobs")).status === 404, `${name} gets a 404 from it`);
  expect((await call(who, "POST", "/api/admin/jobs/1/retry")).status === 404, `${name} retries nothing`);
  expect((await call(who, "DELETE", "/api/admin/jobs/1")).status === 404, `${name} throws nothing away`);
}
expect((await call(boss, "POST", "/api/admin/jobs/abc/retry")).status === 400, "a job is named by a number");
expect((await call(boss, "POST", "/api/admin/jobs/999999999/retry")).status === 404, "a job nobody gave up is not retried");
expect((await call(boss, "DELETE", "/api/admin/jobs/999999999")).status === 404, "nor thrown away");

// --- a reminder reaches a closed browser ------------------------------------------------
// the push service is on the public internet, where a probe is not: what is checked is
// that the push is written for whoever has no tab open, and for nobody who asked for quiet
// or is here to see it in the page
const b64 = (bytes: ArrayBuffer) => Buffer.from(new Uint8Array(bytes)).toString("base64url");
const subscribe = async (who: Client) => {
  const key = b64(await crypto.subtle.exportKey("raw", (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])).publicKey));
  const auth = b64(crypto.getRandomValues(new Uint8Array(16)).buffer);
  const r = await call(who, "POST", "/api/push/subscriptions", { endpoint: `https://push.example.net/send/${who.username}`, keys: { p256dh: key, auth } });
  if (r.status !== 201) throw new Error(`subscribe ${who.name}: ${r.status}`);
};
const pushes = (w: any) => (w.counts as any[]).filter((c) => c.kind === "push").reduce((n, c) => n + c.n, 0);
const [away, quiet, here] = [await user("away"), await user("quiet"), await user("here")];
const { W: RW } = await workspace("jm", "Reminders", away, [[quiet, "member"], [here, "member"]]);
for (const who of [away, quiet, here]) await subscribe(who);
expect((await call(quiet, "PUT", "/api/profile/quiet", { timezone: "", from: "", to: "", until: new Date(Date.now() + 3600_000).toISOString() })).status === 200, "one asks for quiet for an hour");
expect((await call(here, "POST", `${RW}/presence`)).status === 200, "one has the workspace open");
const pushedBefore = pushes(await work(boss));
const soon = new Date(Date.now() + 8000).toISOString();
for (const who of [away, quiet, here]) {
  r = await call(who, "POST", `${RW}/reminders`, { note: `ring ${who.name}`, remindAt: soon, messageId: 0, channelId: 0 });
  expect(r.status === 201, `${who.name} sets a reminder (${r.status})`);
}
const rang = async (who: Client) => ((await call(who, "GET", `${RW}/reminders`)).body.items as any[]).every((i) => i.rang);
console.log("... waiting for the clock");
for (let i = 0; i < 100 && !((await rang(away)) && (await rang(quiet)) && (await rang(here))); i++) {
  await settle(500);
  // the page beats while it is open
  if (i % 20 === 0) await call(here, "POST", `${RW}/presence`);
}
expect((await rang(away)) && (await rang(quiet)) && (await rang(here)), "the three reminders come due");
expect(pushes(await work(boss)) === pushedBefore + 1, `one push is written: to the closed browser of whoever is away, not to whoever asked for quiet or is here (${pushes(await work(boss)) - pushedBefore})`);

const mode = (await call(olga, "GET", `${W}/integrations`)).body.outgoingTo;
if (mode !== "any") {
  console.log(`OUTGOING_HOOKS=${mode}: the deliveries are checked on a server that may post to this machine`);
  done();
}

// --- fails twice, then answers: delivered once ------------------------------------------
const tries: { path: string; delivery: string; raw: string; signature: string }[] = [];
let flaky = 0;
const receiver = Bun.serve({
  hostname: "127.0.0.1",
  port: probePort(2),
  async fetch(req) {
    const path = new URL(req.url).pathname;
    const raw = await req.text();
    tries.push({ path, delivery: req.headers.get("x-piazza-delivery") ?? "", raw, signature: req.headers.get("x-piazza-signature") ?? "" });
    if (path === "/flaky") {
      flaky += 1;
      if (flaky <= 2) return new Response("busy", { status: 503 });
      return Response.json({ text: "got it at last" });
    }
    // gone for good: an address that will never take a post
    return new Response("gone", { status: 410 });
  },
});
r = await call(olga, "POST", `${W}/outgoing`, { name: "Flaky", channelId: general.id, url: `http://127.0.0.1:${probePort(2)}/flaky`, trigger: "/flaky" });
const secret = r.body.secret as string;
expect(r.status === 201, `an admin points a word at an address that fails twice (${r.status})`);
const asked = await say(marco, W, general.id, "/flaky are you there");
// the second try comes 2.5 to 5 seconds after the first, the third 5 to 10 after that
for (let i = 0; i < 60 && !tries.some((t) => t.path === "/flaky" && flaky >= 3); i++) await settle(500);
await settle(2500);
const flakyTries = tries.filter((t) => t.path === "/flaky");
expect(flakyTries.length === 3, `tried three times: two failures and the one that answered (${flakyTries.length})`);
expect(new Set(flakyTries.map((t) => t.delivery)).size === 1 && flakyTries[0].delivery !== "", "each try is the same delivery, by its header");
expect(new Set(flakyTries.map((t) => t.raw)).size === 1 && flakyTries.every((t) => t.signature === "sha256=" + createHmac("sha256", secret).update(t.raw).digest("hex")), "the same bytes, signed the same way");
expect(JSON.parse(flakyTries[0].raw).message.id === asked.id, "and it is about the message said");
r = await call(marco, "GET", `${W}/channels/${general.id}/messages`);
const answers = (r.body.messages as any[]).filter((m) => m.body === "got it at last");
expect(answers.length === 1 && answers[0].displayName === "Flaky", `what it answered the third time is said once (${answers.length})`);
r = await call(olga, "GET", `${W}/integrations`);
const flakyHook = (r.body.outgoing as any[]).find((o) => o.name === "Flaky");
expect(flakyHook?.lastStatus === 200 && !flakyHook.stopped, `the hook says its last delivery went (${flakyHook?.lastStatus})`);

// --- refused for good: given up at once, kept for an admin -------------------------------
const tokenPath = `/t/${"s3cr3t".repeat(6)}`;
r = await call(olga, "POST", `${W}/outgoing`, { name: "Gone", channelId: general.id, url: `http://127.0.0.1:${probePort(2)}${tokenPath}`, trigger: "/gone" });
expect(r.status === 201, `an address that refuses everything (${r.status})`);
const before = (await work(boss)).dead.length as number;
const refused = await say(marco, W, general.id, "/gone a word nobody else should read");
let dead: any;
for (let i = 0; i < 40 && !dead; i++) {
  await settle(250);
  dead = ((await work(boss)).dead as any[]).find((d) => d.kind === "webhook" && d.key.endsWith(`:${refused.id}`));
}
expect(Boolean(dead) && dead.attempts === 1, `a 410 is given up at once, not tried again (${dead?.attempts})`);
expect(dead?.lastError === "the address answered 410", `with the reason kept (${dead?.lastError})`);
const listed = JSON.stringify(await work(boss));
expect(!listed.includes("a word nobody else should read") && !listed.includes("s3cr3t"), "the admin's list carries neither what was said nor the address's secret path");
expect(((await work(boss)).dead.length as number) > before && count(await work(boss), "webhook", "dead") >= 1, "and it is counted among the given up");
expect((await call(marco, "POST", `/api/admin/jobs/${dead?.id}/retry`)).status === 404, "a member does not retry it");
const gone = tries.filter((t) => t.path === tokenPath).length;
r = await call(boss, "POST", `/api/admin/jobs/${dead?.id}/retry`);
expect(r.status === 200, `the admin retries it (${r.status})`);
for (let i = 0; i < 40 && tries.filter((t) => t.path === tokenPath).length === gone; i++) await settle(250);
await settle(500);
expect(tries.filter((t) => t.path === tokenPath).length === gone + 1, "retried, it is posted again");
r = await call(boss, "GET", "/api/admin/jobs");
expect((r.body.dead as any[]).some((d) => d.id === dead?.id), "refused again, it is given up again");
expect((await call(boss, "DELETE", `/api/admin/jobs/${dead?.id}`)).status === 200, "the admin throws it away");
expect((await call(boss, "DELETE", `/api/admin/jobs/${dead?.id}`)).status === 404, "once");
expect(!((await work(boss)).dead as any[]).some((d) => d.id === dead?.id), "and it is off the list");
r = await call(boss, "GET", "/api/admin/actions");
const record = (r.body.actions as any[]).map((a) => `${a.action} ${a.target}`);
expect(record.includes(`retried job ${dead?.id}`) && record.includes(`threw away job ${dead?.id}`), "the admin log holds both");

receiver.stop(true);
done();
