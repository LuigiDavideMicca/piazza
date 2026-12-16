// the door a closed browser is reached through, checked against a running
// piazza:  bun probes/push.ts http://localhost:5100
// What is sent, and that only its browser reads it, is webpush's own tests:
// a push service on the public internet is not something a probe can be.
import { base, call, done, expect, user } from "./kit";

const ada = await user("ada");
const eve = await user("eve");
const b64 = (bytes: ArrayBuffer) => Buffer.from(new Uint8Array(bytes)).toString("base64url");
const browserKey = async () => b64(await crypto.subtle.exportKey("raw", (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])).publicKey));
const secret = () => b64(crypto.getRandomValues(new Uint8Array(16)).buffer);
const subscription = async (endpoint: string) => ({ endpoint, keys: { p256dh: await browserKey(), auth: secret() } });

let r = await call({ cookies: new Map(), name: "", id: 0, username: "" }, "GET", "/api/push/key");
expect(r.status === 401, `the key is for whoever is signed in (${r.status})`);
r = await call(ada, "GET", "/api/push/key");
const key = r.body.key as string;
expect(r.status === 200 && Buffer.from(key, "base64url").length === 65 && Buffer.from(key, "base64url")[0] === 4, `this server has a key browsers subscribe under (${r.status})`);
r = await call(eve, "GET", "/api/push/key");
expect(r.body.key === key, "the same for everybody, and from one request to the next");

const mine = await subscription("https://push.example.net/send/abc123");
r = await call(ada, "POST", "/api/push/subscriptions", mine);
expect(r.status === 201, `a browser's subscription is kept (${r.status})`);
r = await call(ada, "POST", "/api/push/subscriptions", mine);
expect(r.status === 201, `kept twice, it is kept once (${r.status})`);
for (const [what, spoil] of [
  ["plain http", (s: any) => (s.endpoint = "http://push.example.net/x")],
  ["no address", (s: any) => (s.endpoint = "")],
  ["a key that is no point of the curve", (s: any) => (s.keys.p256dh = b64(new Uint8Array(65).fill(4).buffer))],
  ["a short secret", (s: any) => (s.keys.auth = "AAAA")],
  ["no keys", (s: any) => (s.keys = { p256dh: "", auth: "" })],
] as const) {
  const bad = await subscription("https://push.example.net/send/other");
  spoil(bad);
  r = await call(ada, "POST", "/api/push/subscriptions", bad);
  expect(r.status === 400, `not with ${what} (${r.status})`);
}
// the browser is its person's: signed in as somebody else, it is theirs
r = await call(eve, "POST", "/api/push/subscriptions", mine);
expect(r.status === 201, `the same browser, signed in as another, is the other's (${r.status})`);
r = await call(ada, "DELETE", "/api/push/subscriptions", { endpoint: mine.endpoint });
r = await call(eve, "DELETE", "/api/push/subscriptions", { endpoint: mine.endpoint });
expect(r.status === 200, `and is forgotten by whoever holds it (${r.status})`);
// ten for one person, the oldest giving way: twelve are taken without complaint
let last = 0;
for (let i = 0; i < 12; i++) last = (await call(ada, "POST", "/api/push/subscriptions", await subscription(`https://push.example.net/send/many-${i}`))).status;
expect(last === 201, `a twelfth browser is taken, an old one giving way (${last})`);

const sw = await fetch(`${base}/sw.js`);
const source = await sw.text();
expect(sw.status === 200 && /javascript/.test(sw.headers.get("content-type") ?? "") && source.includes('addEventListener("push"'), `the worker is served from the root (${sw.status})`);
// since 0.8 it answers one request by itself, a page asked for with no connection: it leaves
// the api alone, and puts nothing the server said into a cache after it was installed
expect(source.includes('url.pathname.startsWith("/api/")) return;') && !/cache\.put\(|\.add\(/.test(source), "the worker answers nothing of the api, and keeps no answer of the server");
done();
