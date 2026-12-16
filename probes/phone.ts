// 0.8 on a phone, from outside: what a notification says and who decides it,
// the number for the app's icon, a message sent twice under one key, who is
// here and who is away, the language of the public pages, and the files the
// service worker and the offline page are - checked against a running
// piazza:  bun probes/phone.ts http://localhost:5100
import { base, browser, call, done, expect, run, user, workspace } from "./kit";

const olga = await user("olga");
const nina = await user("nina");
const marco = await user("marco");
const gina = await user("gina");
const sam = await user("sam");
const nobody = await browser();
const { W, general } = await workspace("ph", "Phone", olga, [[nina, "admin"], [marco, "member"], [gina, "guest"]]);
const G = `${W}/channels/${general.id}`;
const vault = (await call(olga, "POST", `${W}/channels`, { slug: "vault", name: "vault", kind: "private", topic: "" })).body;
const other = await workspace("ph2", "Elsewhere", sam);

// --- what a notification says --------------------------------------------------------
let r = await call(olga, "GET", `${W}/notify-detail`);
expect(r.status === 200 && r.body.detail === "full" && r.body.most === "full", `a workspace starts by saying everything (${r.status} ${JSON.stringify(r.body)})`);
for (const [who, name] of [[marco, "a member"], [gina, "a guest"], [sam, "a stranger"], [nobody, "nobody"]] as const) {
  r = await call(who, "GET", `${W}/notify-detail`);
  expect([401, 403, 404].includes(r.status), `${name} does not read what the workspace decided (${r.status})`);
  r = await call(who, "PUT", `${W}/notify-detail`, { detail: "hidden", most: "" });
  expect([401, 403, 404].includes(r.status), `nor decides it (${r.status})`);
}
r = await call(olga, "GET", `${W}/notify-detail`);
expect(r.body.detail === "full", "and nothing was changed by asking");
for (const detail of ["", "loud", "FULL", "hidden "]) {
  r = await call(nina, "PUT", `${W}/notify-detail`, { detail, most: "" });
  expect(r.status === 400 && r.body.field === "detail", `${JSON.stringify(detail)} is not a choice (${r.status})`);
}
// a choice cannot raise what stands above it by saying so
r = await call(nina, "PUT", `${W}/notify-detail`, { detail: "sender", most: "full" });
expect(r.status === 200 && r.body.detail === "sender", `an admin decides it (${r.status})`);
r = await call(marco, "GET", W);
expect(r.body.notifyDetail === "sender", `and a member is told no more than that (${r.body.notifyDetail})`);
r = await call(marco, "PUT", "/api/profile/notify-detail", { detail: "full", most: "" });
expect(r.status === 200, `a member chooses for themselves (${r.status})`);
r = await call(marco, "GET", W);
expect(r.body.notifyDetail === "sender", "and asking for more than the workspace allows gives no more");
r = await call(marco, "PUT", "/api/profile/notify-detail", { detail: "hidden", most: "" });
r = await call(marco, "GET", W);
expect(r.body.notifyDetail === "hidden", "asking for less gives less");
r = await call(olga, "GET", W);
expect(r.body.notifyDetail === "sender", "to them alone");
r = await call(marco, "PUT", "/api/profile/notify-detail", { detail: "nothing", most: "" });
expect(r.status === 400, `a word that is not a choice is refused (${r.status})`);
r = await call(nobody, "PUT", "/api/profile/notify-detail", { detail: "hidden", most: "" });
expect(r.status === 401, `nobody chooses for nobody (${r.status})`);
r = await call(olga, "GET", `${W}/actions`);
expect(JSON.stringify(r.body).includes("notifications say who wrote and where, not what"), "the workspace's record says what was decided, and by whom");
// a bot's token is not a key to it
r = await call(olga, "POST", `${W}/bots`, { name: "Listener" });
const token = r.body.secret as string;
const asToken = (method: string, path: string, body?: unknown) =>
  fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
expect((await asToken("PUT", `${W}/notify-detail`, { detail: "full", most: "" })).status === 403, "a bot's token does not decide what notifications say");
expect((await asToken("GET", `${W}/notify-detail`)).status === 403, "nor reads it");
expect((await asToken("GET", "/api/waiting")).status === 403, "nor counts what waits for anybody");
expect((await asToken("PUT", "/api/profile/notify-detail", { detail: "full", most: "" })).status === 403, "and has no choice of its own");

// --- the number for the icon ----------------------------------------------------------
r = await call(nobody, "GET", "/api/waiting");
expect(r.status === 401, `what waits is counted for nobody who is not signed in (${r.status})`);
r = await call(marco, "GET", "/api/waiting");
expect(r.status === 200 && r.body.count === 0 && r.body.latest === undefined, `nothing waits at first (${JSON.stringify(r.body)})`);
expect(r.headers.get("cache-control") === "no-store", "and the count is kept by no cache");
await call(olga, "POST", `${G}/messages`, { body: "a line for everybody" });
await call(olga, "POST", `${G}/messages`, { body: `@${marco.username} and one for you` });
await call(olga, "POST", `${W}/channels/${vault.id}/messages`, { body: `@${marco.username} said where you cannot read` });
r = await call(marco, "GET", "/api/waiting");
expect(r.body.count === 1, `a mention counts, a line does not, and nothing of a room one cannot read (${r.body.count})`);
r = await call(sam, "GET", "/api/waiting");
expect(r.body.count === 0, "somebody else's count is their own");
await call(marco, "POST", `${G}/read`);
r = await call(marco, "GET", "/api/waiting");
expect(r.body.count === 0, `read, it waits no more (${r.body.count})`);

// --- a message sent twice under one key ------------------------------------------------
const key = `probe${run}keykeykey00`;
r = await call(marco, "POST", `${G}/messages`, { body: "said once", key });
expect(r.status === 201, `a message with a key is said (${r.status})`);
const said = r.body.id;
r = await call(marco, "POST", `${G}/messages`, { body: "said once", key });
expect(r.status === 200 && r.body.id === said, `sent again, it is the same message (${r.status})`);
r = await call(marco, "POST", `${G}/messages`, { body: "other words, same key", key });
expect(r.status === 200 && r.body.id === said && r.body.body === "said once", "whatever the second try says");
r = await call(marco, "GET", `${G}/messages`);
expect(r.body.messages.filter((m: any) => m.body === "said once").length === 1 && !r.body.messages.some((m: any) => m.body === "other words, same key"), "and the room has it once");
const twice = await Promise.all(Array.from({ length: 6 }, () => call(marco, "POST", `${G}/messages`, { body: "six at once", key: `${key}x` })));
expect(twice.every((t) => [200, 201, 409].includes(t.status)) && twice.filter((t) => t.status === 201).length === 1, `six tries at once are one message (${twice.map((t) => t.status).join(" ")})`);
r = await call(marco, "GET", `${G}/messages`);
expect(r.body.messages.filter((m: any) => m.body === "six at once").length === 1, "said once");
// a key is its sender's: somebody else's same letters are another message, and tell nothing
r = await call(olga, "POST", `${G}/messages`, { body: "mine, under the same letters", key });
expect(r.status === 201 && r.body.id !== said, `somebody else's key of the same letters is their own (${r.status})`);
// and it opens no room: in another room it is refused, in one that cannot be read there is no room
const room2 = (await call(olga, "POST", `${W}/channels`, { slug: "news", name: "news", kind: "public", topic: "" })).body;
r = await call(marco, "POST", `${W}/channels/${room2.id}/messages`, { body: "said once", key });
expect(r.status === 422 && r.body.field === "key" && r.body.id === undefined, `a key of one room says nothing in another (${r.status})`);
r = await call(marco, "POST", `${W}/channels/${vault.id}/messages`, { body: "said once", key });
expect(r.status === 404, `nor in a room its sender cannot read (${r.status})`);
r = await call(sam, "POST", `${G}/messages`, { body: "said once", key });
expect(r.status === 404, `a stranger with the key has no room (${r.status})`);
for (const bad of ["short", "x".repeat(65), "with spaces in the key 0000", "../../etc/passwd/0000"]) {
  r = await call(marco, "POST", `${G}/messages`, { body: "a key that is not one", key: bad });
  expect(r.status === 400 && r.body.field === "key", `${JSON.stringify(bad.slice(0, 24))} is not a key (${r.status})`);
}
// a refused message gives its key back: the same words can be tried again
r = await call(marco, "POST", `${G}/messages`, { body: "", key: `${key}y` });
expect(r.status === 400, `an empty message is refused with a key as without (${r.status})`);
r = await call(marco, "POST", `${G}/messages`, { body: "now with words", key: `${key}y` });
expect(r.status === 201, `and its key is free again (${r.status})`);

// --- here, away, gone -------------------------------------------------------------------
r = await call(marco, "POST", `${W}/presence`, { tab: "desk" });
expect(r.status === 200 && r.body.online.includes(marco.id) && !r.body.away.includes(marco.id), "a page that beats is here");
r = await call(marco, "POST", `${W}/presence`, { tab: "desk", idle: true });
expect(r.body.online.includes(marco.id) && r.body.away.includes(marco.id), "left untouched, away - and still in the square");
r = await call(marco, "POST", `${W}/presence`, { tab: "phone" });
expect(!r.body.away.includes(marco.id), "a second page that is touched is being back");
r = await call(marco, "POST", `${W}/presence`, { tab: "phone", gone: true });
expect(r.body.online.includes(marco.id) && r.body.away.includes(marco.id), "one page put away leaves the other as it was");
r = await call(marco, "POST", `${W}/presence`, { tab: "desk", gone: true });
expect(!r.body.online.includes(marco.id), "the last one going is the person going, at once");
r = await call(marco, "POST", `${W}/presence`);
expect(r.status === 200 && r.body.online.includes(marco.id), "a beat with nothing in it is here, as before 0.8");
r = await call(marco, "POST", `${W}/presence`, "not json at all {{{");
expect(r.status === 200, `a beat nobody can read is a beat (${r.status})`);
r = await call(marco, "POST", `${W}/presence`, { tab: "x".repeat(5000), idle: "yes" });
expect(r.status === 200, `and one too long is cut, not kept (${r.status})`);
r = await call(sam, "POST", `${W}/presence`, { tab: "desk" });
expect(r.status === 404, `a stranger is not here (${r.status})`);
r = await call(sam, "POST", `${other.W}/presence`, { tab: "desk" });
expect(!r.body.online.includes(marco.id), "and being here in one workspace is not being in another");

// --- the language of the public pages -----------------------------------------------------
const lang = async (c: typeof nobody, path: string, accept = "en") => /<html[^>]* lang="([a-z-]+)"/.exec((await call(c, "GET", path, undefined, { "accept-language": accept })).body)?.[1];
const guest = await browser();
expect((await lang(guest, "/privacy")) === "en" && (await lang(guest, "/privacy", "it")) === "it", "a visitor is answered in the language their browser asks for");
r = await call(guest, "GET", "/api/language?to=it", undefined, { referer: `${base}/privacy` });
expect(r.status === 303 && r.location === "/privacy", `choosing one goes back to the page it was chosen on (${r.status} ${r.location})`);
for (const path of ["/", "/login", "/signup", "/about", "/privacy", "/terms", "/forgot"]) {
  expect((await lang(guest, path)) === "it", `${path} is in the chosen language, whatever the browser asks for`);
}
r = await call(guest, "GET", "/privacy", undefined, { "accept-language": "en" });
expect(/cookie/i.test(r.headers.get("vary") ?? "") && /private/.test(r.headers.get("cache-control") ?? ""), "and its answer says it depends on the cookie, to no shared cache");
expect((await lang(nobody, "/privacy")) === "en", "somebody else is not answered in it");
for (const to of ["", "xx", "it;evil", "<script>"]) {
  r = await call(guest, "GET", `/api/language?to=${encodeURIComponent(to)}`);
  expect(r.status === 400, `${JSON.stringify(to)} is not a language (${r.status})`);
}
for (const referer of ["https://evil.example/login", "//evil.example", `${base}//evil.example/x`, `${base}/api/logout`, "javascript:alert(1)"]) {
  r = await call(guest, "GET", "/api/language?to=es", undefined, { referer });
  expect(r.status === 303 && r.location === "/", `the way back is a page of this server (${referer} -> ${r.location})`);
}
guest.cookies.set("piazza_lang", "xx");
expect((await lang(guest, "/login", "pt")) === "pt", "a cookie that names no language is no choice");
// a new account starts in the language chosen
const fresh = await browser();
await call(fresh, "GET", "/api/language?to=ja");
r = await call(fresh, "POST", "/api/signup", { email: `lang${run}@example.test`, username: `lang${run}`, displayName: "Lang", password: "correct horse battery staple", language: "en", chosen: "ja" });
expect(r.status === 201, `an account is made (${r.status})`);
r = await call(fresh, "GET", "/api/profile");
expect(r.body.language === "ja", `in the language chosen before it existed (${r.body.language})`);
r = await call(fresh, "POST", "/api/signup", { email: `lang2${run}@example.test`, username: `lang2${run}`, displayName: "Lang", password: "correct horse battery staple", chosen: "klingon" });
// (a second account from a signed-in browser is the server's to refuse or not; what matters is the language)
if (r.status === 201) expect((await call(fresh, "GET", "/api/profile")).body.language === "", "a language piazza does not speak is no choice");
// a link on somebody else's page changes the language of nobody's account
r = await call(marco, "GET", "/api/language?to=ru", undefined, { referer: "https://evil.example/", "sec-fetch-site": "cross-site" });
expect(r.status === 303 && (await call(marco, "GET", "/api/profile")).body.language !== "ru", "a link followed from another site does not set an account's language");
// signed in, the header's choice is the account's own
r = await call(marco, "GET", "/api/language?to=ko", undefined, { referer: `${base}/about` });
expect(r.status === 303, `a signed-in person chooses in the header too (${r.status})`);
r = await call(marco, "GET", "/api/profile");
expect(r.body.language === "ko", `and it is the setting of their account (${r.body.language})`);
expect((await lang(marco, "/settings")) === "ko", "which their pages follow");

// --- the files a phone keeps ---------------------------------------------------------------
for (const [path, type] of [["/sw.js", "javascript"], ["/offline.html", "text/html"], ["/offline.js", "javascript"], ["/offline.css", "text/css"], ["/manifest.webmanifest", "json"], ["/apple-touch-icon.png", "image/png"]] as const) {
  const res = await fetch(base + path);
  const body = await res.text();
  expect(res.status === 200 && (res.headers.get("content-type") ?? "").includes(type), `${path} is served (${res.status} ${res.headers.get("content-type")})`);
  // what a worker keeps for the day with no connection is anybody's to read: it names nobody
  expect(!body.includes(olga.username), `${path} holds nothing of anybody`);
}
const offline = await (await fetch(`${base}/offline.html`)).text();
expect(!/<script(?![^>]*\ssrc=)/.test(offline) && !/\son\w+=/.test(offline), "the offline page runs no script written into it");
const sw = await (await fetch(`${base}/sw.js`)).text();
expect(!/caches\.open\([^)]*\)\.then\(\(cache\) => cache\.put/.test(sw) && !sw.includes("/api/w/"), "the worker keeps nothing the api said");

done();
