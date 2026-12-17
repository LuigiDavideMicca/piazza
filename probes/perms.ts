// what a workspace decides for itself, leaving and joining a public room,
// the rooms a newcomer starts in, and what none of it may open - checked
// against a running piazza:  bun probes/perms.ts http://localhost:5100
//
// For each permission: who is below its level is refused by the api on
// every route that does the thing, and who is at it is not. The routes:
//   open-public-room   POST /channels {kind: public}
//   open-private-room  POST /channels {kind: private}
//   invite             POST /invites · GET /invites · DELETE /invites/{token}
//   pin                POST /channels/{c}/messages/{m}/pin
//   add-emoji          POST /emoji · DELETE /emoji/{name}
//   call-room          POST and PATCH /channels/{c}/messages, /polls, /scheduled,
//                      /messages/{m}/forward and POST /api/hooks/{token}: never
//                      refused - the message is said and its call rings nobody
import { base, call, done, expect, run, settle, socket, user, workspace, type Client } from "./kit";

const olga = await user("olga"); // owner
const ada = await user("ada"); // admin
const marco = await user("marco");
const nina = await user("nina");
const gina = await user("gina"); // guest
const { W, general } = await workspace("pm", "Permissions", olga, [[ada, "admin"], [marco, "member"], [nina, "member"], [gina, "guest"]]);
const G = `${W}/channels/${general.id}`;
const everyone: Array<[Client, string]> = [[olga, "owner"], [ada, "admin"], [marco, "member"], [gina, "guest"]];

const view = async (who: Client) => (await call(who, "GET", W)).body;
const listed = async (who: Client, id: number) => ((await view(who)).channels as any[]).find((c) => c.id === id);
const elsewhere = async (who: Client) => ((await call(who, "GET", `${W}/rooms/left`)).body.channels ?? []) as any[];
const waits = async (who: Client) => ((await call(who, "GET", `${W}/inbox`)).body.items as any[]).map((i) => i.message.body as string);
const set = (permission: string, level: string, who: Client = olga) => call(who, "PUT", `${W}/permissions`, { permission, level });
const say = async (who: Client, room: number, body: string, more: Record<string, unknown> = {}) => (await call(who, "POST", `${W}/channels/${room}/messages`, { body, ...more })).body;
const room = async (who: Client, slug: string, kind = "public") => (await call(who, "POST", `${W}/channels`, { slug: `${slug}`, name: slug, kind, topic: "" })).body;
let n = 0;
const fresh = (kind: string) => ({ slug: `r${(n += 1)}-${kind}`, name: `r${n}`, kind, topic: "" });
const newcomer = async (name: string, role: "member" | "guest" | "admin" = "member") => {
  const who = await user(name);
  const token = (await call(olga, "POST", `${W}/invites`, { role })).body.token;
  const joined = await call(who, "POST", `/api/invites/${token}/accept`);
  if (joined.status !== 200) throw new Error(`join ${name}: ${joined.status}`);
  return who;
};
// the bell of one person: what is told to them alone, wherever they are
const bell = async (who: Client) => {
  const s = socket(who, `user:${who.id}`);
  await s.opened;
  // what a room tells this person, in its flow or in one of its threads
  const rung = (channel: number) => s.events.filter((e) => (e.event === "activity" || e.event === "thread-activity") && e.data.channelId === channel);
  const threads = (channel: number) => s.heard("thread-activity").filter((e) => e.data.channelId === channel);
  return { ...s, rung, threads };
};
// what an answer shows of the rooms: a search also says back the words it
// was asked for, which are the asker's own and no room's
const shown = (path: string, body: any) => JSON.stringify(path.includes("/search") ? { hits: body.hits, files: body.files, people: body.people } : body);
const refused = async (who: Client, topic: string) => {
  const s = socket(who, topic);
  const code = await Promise.race([s.closed, Bun.sleep(4000).then(() => 0)]);
  s.ws.close();
  return code;
};

// --- as shipped: what a workspace did before it could choose ---------------------------------
let r = await call(ada, "GET", `${W}/permissions`);
const shipped: Record<string, string> = { "open-public-room": "members", "open-private-room": "admins", invite: "admins", "call-room": "members", pin: "members", "add-emoji": "admins" };
expect(
  r.status === 200 && r.body.permissions.length === 6 && (r.body.permissions as any[]).every((p) => p.level === shipped[p.permission] && p.default === shipped[p.permission]),
  `an admin reads the six permissions, each where it shipped (${r.status})`,
);
for (const who of [marco, gina]) {
  r = await call(who, "GET", `${W}/permissions`);
  expect(r.status === 403, `${who.name} does not read the settings (${r.status})`);
}
for (const who of [ada, marco, gina]) {
  r = await set("pin", "admins", who);
  expect(r.status === 403, `${who.name} sets none: that is the owner's (${r.status})`);
}
r = await set("delete-workspace", "members");
expect(r.status === 400 && r.body.field === "permission", `what is no permission is not set (${r.status})`);
for (const level of ["everyone", "guests", "owner", ""]) {
  r = await set("pin", level);
  expect(r.status === 400 && r.body.field === "level", `"${level}" is no level (${r.status})`);
}
const can = async (who: Client) => (await view(who)).can;
expect(JSON.stringify(await can(marco)) === JSON.stringify({
      openPublicRoom: true,
      openPrivateRoom: false,
      invite: false,
      callRoom: true,
      pin: true,
      addEmoji: false,
      // what a role of the workspace's own adds: a member with none holds none (probes/roles.ts)
      manageIntegrations: false,
      manageGroups: false,
      handleReports: false,
      moderateRooms: false,
      seeStatistics: false,
      readRecord: false,
    }), "a member's frame says what a member may do as shipped");
expect(Object.values(await can(gina)).every((v) => v === false), "a guest's says nothing at all");
expect(Object.values(await can(ada)).every((v) => v === true) && Object.values(await can(olga)).every((v) => v === true), "an admin's and an owner's say everything");

// --- opening rooms ------------------------------------------------------------------------
const opens = async (who: Client, kind: string) => (await call(who, "POST", `${W}/channels`, fresh(kind))).status;
expect((await opens(marco, "public")) === 201 && (await opens(gina, "public")) === 403, "as shipped a member opens a public room, a guest none");
expect((await opens(marco, "private")) === 403 && (await opens(ada, "private")) === 201, "and a private one is an admin's");
r = await set("open-public-room", "admins");
expect(r.status === 200 && r.body.level === "admins", `the owner keeps public rooms for the admins (${r.status})`);
r = await call(marco, "POST", `${W}/channels`, fresh("public"));
expect(r.status === 403 && /admins/.test(r.body.error), `then a member is refused, and told whose it is (${r.status} ${r.body.error})`);
expect((await opens(ada, "public")) === 201 && (await opens(olga, "public")) === 201 && (await opens(gina, "public")) === 403, "an admin and the owner open one, a guest still none");
expect((await can(marco)).openPublicRoom === false, "and the member's frame says so");
await set("open-public-room", "members");
expect((await opens(marco, "public")) === 201, "given back, a member opens one again");
r = await set("open-private-room", "members");
expect(r.status === 200, `private rooms are given to the members (${r.status})`);
expect((await opens(marco, "private")) === 201 && (await opens(gina, "private")) === 403, "then a member opens one, a guest none");
await set("open-private-room", "admins");
expect((await opens(marco, "private")) === 403, "taken back, a member is refused again");

// --- inviting -----------------------------------------------------------------------------
const adas = (await call(ada, "POST", `${W}/invites`, { role: "member" })).body.token as string;
for (const who of [marco, gina]) {
  const statuses = [
    (await call(who, "POST", `${W}/invites`, { role: "member" })).status,
    (await call(who, "GET", `${W}/invites`)).status,
    (await call(who, "DELETE", `${W}/invites/${adas}`)).status,
  ];
  expect(statuses.every((s) => s === 403), `as shipped ${who.name} writes, reads and takes back no invite (${statuses})`);
}
expect((await call(olga, "GET", `/api/invites/${adas}`)).status === 200, "and the invite a member tried to take back still stands");
await set("invite", "members");
r = await call(marco, "POST", `${W}/invites`, { role: "member" });
expect(r.status === 201 && r.body.token.length === 48, `let to, a member writes an invite for a member (${r.status})`);
const marcos = r.body.token as string;
expect((await call(marco, "POST", `${W}/invites`, { role: "guest" })).status === 201, "and for a guest");
r = await call(marco, "POST", `${W}/invites`, { role: "admin" });
expect(r.status === 403, `not for an admin: nobody invites above themselves (${r.status})`);
expect((await call(marco, "POST", `${W}/invites`, { role: "owner" })).status === 400, "nor for an owner, which nobody does");
expect((await call(ada, "POST", `${W}/invites`, { role: "admin" })).status === 403 && (await call(olga, "POST", `${W}/invites`, { role: "admin" })).status === 201, "an admin is still invited by an owner alone");
r = await call(marco, "GET", `${W}/invites`);
expect(r.status === 200 && r.body.invites.length === 2 && !(r.body.invites as any[]).some((i) => i.token === adas), `a member reads the invites they wrote, not an admin's (${r.body.invites?.length})`);
r = await call(marco, "DELETE", `${W}/invites/${adas}`);
expect((await call(olga, "GET", `/api/invites/${adas}`)).status === 200, `and takes back none but their own (${r.status})`);
for (const who of [gina]) {
  const statuses = [(await call(who, "POST", `${W}/invites`, { role: "guest" })).status, (await call(who, "GET", `${W}/invites`)).status, (await call(who, "DELETE", `${W}/invites/${marcos}`)).status];
  expect(statuses.every((s) => s === 403), `a guest still does none of it (${statuses})`);
}
const walked = await user("walked");
r = await call(walked, "POST", `/api/invites/${marcos}/accept`);
expect(r.status === 200 && r.body.role === "member", `somebody walks in through a member's invite (${r.status})`);
const second = (await call(marco, "POST", `${W}/invites`, { role: "member" })).body.token as string;
const third = (await call(marco, "POST", `${W}/invites`, { role: "member" })).body.token as string;
expect((await call(marco, "DELETE", `${W}/invites/${third}`)).status === 200 && (await call(olga, "GET", `/api/invites/${third}`)).status === 404, "a member takes back an invite of their own");
await set("invite", "admins");
const late = await user("late");
expect((await call(late, "GET", `/api/invites/${second}`)).status === 404 && (await call(late, "POST", `/api/invites/${second}/accept`)).status === 404, "the setting taken back, a member's invite opens nothing");
expect((await call(late, "GET", `/api/invites/${adas}`)).status === 200, "an admin's still does");
await set("invite", "members");
expect((await call(late, "GET", `/api/invites/${second}`)).status === 200, "given again, it stands again: it is worth what its writer may do today");
await call(olga, "POST", `${W}/members/role`, { username: marco.username, role: "guest" });
expect((await call(late, "GET", `/api/invites/${second}`)).status === 404, "and its writer made a guest, it is worth nothing");
await call(olga, "POST", `${W}/members/role`, { username: marco.username, role: "member" });
await set("invite", "admins");

// --- pinning ------------------------------------------------------------------------------
const lobby = await room(olga, `lobby-${run}`);
const L = `${W}/channels/${lobby.id}`;
await call(ada, "POST", `${L}/members`, { userId: gina.id });
const notice = await say(olga, lobby.id, "the stairs are being painted");
const pin = async (who: Client, pinned = true) => (await call(who, "POST", `${L}/messages/${notice.id}/pin`, { pinned })).status;
expect((await pin(marco)) === 200 && (await pin(gina)) === 403, "as shipped a member pins, a guest in the room does not");
await set("pin", "admins");
r = await call(marco, "POST", `${L}/messages/${notice.id}/pin`, { pinned: false });
expect(r.status === 403 && /admins/.test(r.body.error), `kept for the admins, a member neither pins nor unpins (${r.status})`);
expect((await pin(ada, false)) === 200 && (await pin(olga)) === 200 && (await pin(gina)) === 403, "an admin and the owner do, a guest still does not");
r = await call(marco, "GET", L);
expect(r.body.canPin === false && (await call(ada, "GET", L)).body.canPin === true, "and the room says so to each");
await set("pin", "members");
expect((await pin(marco, false)) === 200, "given back, a member pins again");

// --- the workspace's own emoji ---------------------------------------------------------------
const pixel = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="), (c) => c.charCodeAt(0));
const picture = (name: string) => {
  const form = new FormData();
  form.set("name", name);
  form.set("file", new File([pixel as BlobPart], "p.png", { type: "image/png" }));
  return form;
};
await call(ada, "POST", `${W}/emoji`, picture("adas"));
expect((await call(marco, "POST", `${W}/emoji`, picture("mine"))).status === 403 && (await call(marco, "DELETE", `${W}/emoji/adas`)).status === 403, "as shipped a member adds no emoji and removes none");
await set("add-emoji", "members");
r = await call(marco, "POST", `${W}/emoji`, picture("mine"));
expect(r.status === 201 && r.body.by === marco.id, `let to, a member adds one (${r.status})`);
expect((await call(gina, "POST", `${W}/emoji`, picture("guests"))).status === 403 && (await call(gina, "DELETE", `${W}/emoji/mine`)).status === 403, "a guest still adds and removes none");
expect((await call(nina, "DELETE", `${W}/emoji/mine`)).status === 404 && (await call(marco, "DELETE", `${W}/emoji/adas`)).status === 404, "a member removes neither another member's nor an admin's");
expect(((await view(marco)).emoji as any[]).some((e) => e.name === "mine") && ((await view(marco)).emoji as any[]).some((e) => e.name === "adas"), "both are still there");
expect((await call(marco, "DELETE", `${W}/emoji/mine`)).status === 200, "their own, they take back");
await call(marco, "POST", `${W}/emoji`, picture("mine2"));
await set("add-emoji", "admins");
expect((await call(marco, "POST", `${W}/emoji`, picture("mine3"))).status === 403 && (await call(marco, "DELETE", `${W}/emoji/mine2`)).status === 403, "taken back, a member adds none and removes none, their own included");
expect((await call(ada, "DELETE", `${W}/emoji/mine2`)).status === 200, "an admin removes any");

// --- calling a whole room -------------------------------------------------------------------
const ninas = await bell(nina);
const adasBell = await bell(ada);
await call(nina, "POST", `${L}/read`);
let m = await say(marco, lobby.id, "@channel as shipped");
await settle();
expect(m.callRefused === false && ninas.rung(lobby.id).at(-1)?.data.mention === true && (await waits(nina)).includes("@channel as shipped"), "as shipped a member's @channel calls the room");
m = await say(gina, lobby.id, "@channel from a guest");
await settle();
expect(m.id > 0 && m.callRefused === true && ninas.rung(lobby.id).at(-1)?.data.mention === false && !(await waits(nina)).includes("@channel from a guest"), "a guest's is said, marked, and calls nobody");
await set("call-room", "admins");
for (const [word, what] of [["@channel", "everybody"], ["@here", "whoever is around"]] as const) {
  await call(nina, "POST", `${W}/presence`);
  const before = ninas.rung(lobby.id).length;
  r = await call(marco, "POST", `${L}/messages`, { body: `${word} kept for admins` });
  await settle();
  const told = ninas.rung(lobby.id).slice(before);
  expect(r.status === 201 && r.body.callRefused === true, `kept for the admins, a member's ${word} is still said, and marked (${r.status})`);
  expect(told.length === 1 && told[0].data.mention === false && !(await waits(nina)).includes(`${word} kept for admins`), `and it rings ${what} as a message, nobody as a call`);
  m = await say(ada, lobby.id, `${word} from an admin`);
  await settle();
  expect(m.callRefused === false && ninas.rung(lobby.id).at(-1)?.data.mention === true && (await waits(nina)).includes(`${word} from an admin`), `an admin's ${word} calls`);
}
m = await say(marco, lobby.id, `@channel and @${nina.username} by name`);
await settle();
expect(m.callRefused === true && ninas.rung(lobby.id).at(-1)?.data.mention === true && !(await waits(ada)).includes(m.body), "a name beside a refused call is still a name: she is rung, the room is not");
// by every other road a message takes
m = await say(marco, lobby.id, "plain at first");
r = await call(marco, "PATCH", `${L}/messages/${m.id}`, { body: "@channel written in afterwards" });
expect(r.status === 200 && r.body.callRefused === true && !(await waits(nina)).includes("@channel written in afterwards"), `an edit that writes the call in is as plain (${r.status})`);
r = await call(marco, "POST", `${L}/polls`, { question: "@channel lunch?", options: ["yes", "no"], multiple: false });
expect(r.status === 201 && r.body.callRefused === true && !(await waits(nina)).includes("@channel lunch?"), `a question that calls is asked and calls nobody (${r.status})`);
r = await call(marco, "POST", `${G}/messages/${(await say(marco, general.id, "carried")).id}/forward`, { channelId: lobby.id, body: "@here look" });
expect(r.status === 201 && r.body.callRefused === true && !(await waits(nina)).includes("@here look"), `nor does what is carried in with one (${r.status})`);
// planned now, said by the clock a little later: looked at where this probe ends
const hush = await room(olga, `hush-${run}`);
await call(ada, "PATCH", `${W}/channels/${hush.id}`, { calling: "admins" });
const away = await room(olga, `away-${run}`);
const plannedAt = Date.now();
r = await call(marco, "POST", `${W}/channels/${hush.id}/scheduled`, { body: "@channel in a moment", sendAt: new Date(plannedAt + 6000).toISOString() });
expect(r.status === 201, `a message that calls is planned (${r.status})`);
r = await call(marco, "POST", `${W}/channels/${away.id}/scheduled`, { body: "planned, then he left", sendAt: new Date(plannedAt + 6000).toISOString() });
expect(r.status === 201 && (await call(marco, "DELETE", `${W}/channels/${away.id}/members/${marco.id}`)).status === 200, `and another, in a room he then leaves (${r.status})`);
// an address that writes in the room is the member its bot is
r = await call(ada, "POST", `${W}/webhooks`, { name: "CI", channelId: lobby.id });
const hook = `/api/hooks/${r.body.secret}`;
const post = (text: string) => fetch(base + hook, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) }).then(async (res) => ({ status: res.status, body: await res.json().catch(() => null) }));
let h = await post("@channel the build is red");
await settle();
let hooked = ((await call(ada, "GET", `${L}/messages?limit=200`)).body.messages as any[]).find((x) => x.id === h.body?.id);
expect(h.status === 201 && hooked?.callRefused === true && !(await waits(nina)).includes("@channel the build is red"), `a webhook's call is treated as a member's: said, and it calls nobody (${h.status})`);
await set("call-room", "members");
h = await post("@channel the build is green");
hooked = ((await call(ada, "GET", `${L}/messages?limit=200`)).body.messages as any[]).find((x) => x.id === h.body?.id);
expect(hooked?.callRefused === false && (await waits(nina)).includes("@channel the build is green"), "and where members call, a webhook calls");
// a room tightens what the workspace allows, and never loosens it
r = await call(marco, "PATCH", L, { calling: "admins" });
expect(r.status === 403, `a member does not decide who calls a room (${r.status})`);
r = await call(ada, "PATCH", L, { calling: "sometimes" });
expect(r.status === 400 && r.body.field === "calling", `who calls is everyone or the admins (${r.status})`);
r = await call(ada, "PATCH", L, { calling: "admins" });
expect(r.status === 200 && r.body.calling === "admins", `an admin keeps one room's calls for its admins (${r.status})`);
m = await say(marco, lobby.id, "@channel in the tightened room");
const other = await say(marco, general.id, "@channel in another room");
expect(m.callRefused === true && other.callRefused === false, "there a member's call is plain; in any other room it calls");
expect((await call(marco, "GET", L)).body.canCall === false && (await call(marco, "GET", G)).body.canCall === true && (await call(ada, "GET", L)).body.canCall === true, "and each room says so to each");
m = await say(ada, lobby.id, "@channel by its admin");
expect(m.callRefused === false, "its admins call it");
await set("call-room", "admins");
await call(ada, "PATCH", L, { calling: "everyone" });
m = await say(marco, lobby.id, "@channel the room cannot give back");
expect(m.callRefused === true, "a room set to everyone gives back nothing the workspace has taken");
await set("call-room", "members");
m = await say(marco, lobby.id, "@channel as before");
expect(m.callRefused === false, "all given back, it is as it shipped");
adasBell.ws.close();

// --- every one of these is on the workspace's record ---------------------------------------------
r = await call(olga, "GET", `${W}/actions`);
const recorded = (r.body.actions as any[]).filter((a) => a.action === "permission").map((a) => a.target as string);
for (const line of ["public rooms are opened by the admins", "public rooms are opened by every member", "private rooms are opened by every member", "invites are written by every member", "invites are written by the admins", "messages are pinned by the admins", "emoji are added by every member", "@channel and @here are used by the admins", "@channel and @here are used by every member"]) {
  expect(recorded.includes(line), `the record says that ${line}`);
}
expect((r.body.actions as any[]).filter((a) => a.action === "permission").every((a) => a.actor === `@${olga.username}`), "each in the owner's name");
const before = recorded.length;
await set("pin", "members");
r = await call(olga, "GET", `${W}/actions`);
expect((r.body.actions as any[]).filter((a) => a.action === "permission").length === before, "setting a permission to what it already is writes nothing");
expect((r.body.actions as any[]).some((a) => a.action === "room-changed" && /called with @channel by admins/.test(a.target)), "and a room's own setting is on it too");
r = await call(ada, "GET", `${W}/permissions`);
expect((r.body.permissions as any[]).every((p) => p.level === p.default), "everything is back where it shipped");

// --- leaving a public room ------------------------------------------------------------------------
const noise = await room(olga, `noise-${run}`);
const N = `${W}/channels/${noise.id}`;
const first = await say(olga, noise.id, "the first thing said here, zanzibar");
await say(marco, noise.id, "marco was here");
const asked = (await call(olga, "POST", `${N}/polls`, { question: "tea or coffee", options: ["tea", "coffee"], multiple: false })).body;
const thread = await say(marco, noise.id, "a conversation marco started");
const form = new FormData();
form.append("file", new File(["minutes of the meeting"], "minutes.txt", { type: "text/plain" }));
const upload = (await call(olga, "POST", `${N}/attachments`, form)).body;
await say(olga, noise.id, "with a file", { attachments: [upload.id] });
await call(olga, "POST", `${N}/messages/${first.id}/pin`, { pinned: true });
await call(marco, "PUT", `${W}/keywords`, { words: ["quarterly"] });
await call(ada, "POST", `${W}/groups`, { handle: `crew${run}`, name: "Crew", userIds: [marco.id, nina.id] });
await call(marco, "POST", `${N}/read`);
await call(nina, "POST", `${N}/read`);

r = await call(marco, "DELETE", `${G}/members/${marco.id}`);
expect(r.status === 409, `nobody leaves the room everybody starts in (${r.status})`);
r = await call(ada, "DELETE", `${G}/members/${marco.id}`);
expect(r.status === 409 && (await listed(marco, general.id)) !== undefined, `nor is shown out of it (${r.status})`);
expect((await listed(marco, noise.id)) !== undefined && !(await elsewhere(marco)).some((c) => c.id === noise.id), "before leaving, the room is on his list and he is outside of none");
r = await call(nina, "DELETE", `${N}/members/${marco.id}`);
expect(r.status === 403 && (await listed(marco, noise.id)) !== undefined, `a member does not put another out (${r.status})`);
const marcosBell = await bell(marco);
const inRoom = socket(marco, `channel:${noise.id}`);
expect(await inRoom.opened, "in the room, he holds its topic");
r = await call(marco, "DELETE", `${N}/members/${marco.id}`);
expect(r.status === 200, `a member leaves a public room (${r.status})`);
const dropped = await Promise.race([inRoom.closed, Bun.sleep(4000).then(() => 0)]);
expect(dropped !== 0, `the socket he held on it is sent to ask again (${dropped})`);
expect((await refused(marco, `channel:${noise.id}`)) === 4403, "and asking again he is refused the room's topic: what is said as it is said, and who is typing, is for the people in it");
marcosBell.ws.close();
const outside = await bell(marco);
expect((await listed(marco, noise.id)) === undefined, "it is off his list");
expect((await elsewhere(marco)).some((c) => c.id === noise.id && c.left === true), "and found among the rooms he is not in");
expect((await listed(nina, noise.id)) !== undefined && (await elsewhere(nina)).length === 0, "nobody else left with him");

// what he may still do: read, by every road
r = await call(marco, "GET", N);
expect(r.status === 200 && r.body.channel.left === true && r.body.canCall === false && r.body.canPin === false, `he opens it, and is told he reads from outside (${r.status})`);
r = await call(marco, "GET", `${N}/messages`);
expect(r.status === 200 && r.body.messages.length >= 5, `he reads it (${r.status})`);
expect(((await call(marco, "GET", `${W}/search?q=zanzibar`)).body.hits as any[]).some((x) => x.message.id === first.id), "finds its words");
expect(((await call(marco, "GET", `${W}/files`)).body.files as any[]).some((f) => f.file.id === upload.id) && (await call(marco, "GET", `/api/attachments/${upload.id}`)).status === 200, "its files");
expect(((await call(marco, "GET", `${N}/pins`)).body.messages as any[]).some((x) => x.id === first.id), "its pins");
expect((await call(marco, "GET", `${N}/messages/${thread.id}/thread`)).status === 200, "a conversation in it");
expect((await call(marco, "POST", `${N}/messages/${first.id}/save`, { saved: true })).status === 200 && ((await call(marco, "GET", `${W}/saved`)).body.items as any[]).some((i) => i.message.id === first.id), "and keeps a message of it for later");
expect((await call(marco, "POST", `${W}/reminders`, { note: "", remindAt: new Date(Date.now() + 3600_000).toISOString(), messageId: first.id, channelId: noise.id })).status === 201, "or to be reminded of");
r = await call(marco, "PATCH", `${N}/messages/${thread.id}`, { body: "a conversation marco started, corrected" });
expect(r.status === 200, `his own words there are still his to correct (${r.status})`);

// what he may not: add to it
const sendAt = new Date(Date.now() + 3600_000).toISOString();
const adds: Array<[string, () => Promise<{ status: number; body: any }>]> = [
  ["write", () => call(marco, "POST", `${N}/messages`, { body: "from outside" })],
  ["say he is typing", () => call(marco, "POST", `${N}/typing`)],
  ["react", () => call(marco, "POST", `${N}/messages/${first.id}/reactions`, { emoji: "👍" })],
  ["pin", () => call(marco, "POST", `${N}/messages/${first.id}/pin`, { pinned: false })],
  ["ask", () => call(marco, "POST", `${N}/polls`, { question: "q", options: ["a", "b"], multiple: false })],
  ["vote", () => call(marco, "POST", `${N}/messages/${asked.id}/vote`, { optionId: asked.poll.options[0].id, on: true })],
  ["plan a message", () => call(marco, "POST", `${N}/scheduled`, { body: "later", sendAt })],
  ["carry a message in", async () => call(marco, "POST", `${G}/messages/${(await say(marco, general.id, "carry me")).id}/forward`, { channelId: noise.id, body: "" })],
  ["upload", () => { const f = new FormData(); f.append("file", new File(["x"], "x.txt", { type: "text/plain" })); return call(marco, "POST", `${N}/attachments`, f); }],
];
for (const [what, attempt] of adds) {
  const res = await attempt();
  expect(res.status === 403 && /left this room/.test(res.body.error), `from outside he does not ${what} (${res.status})`);
}
r = await call(marco, "GET", `${N}/messages`);
expect(!(r.body.messages as any[]).some((x) => x.body === "from outside") && (r.body.messages as any[]).find((x) => x.id === first.id).pinned === true, "and nothing of it happened");

// what no longer reaches him: the room's noise
const quiet = async (what: string, act: () => Promise<unknown>) => {
  const heard = outside.rung(noise.id).length;
  const ninaHeard = ninas.rung(noise.id).length;
  await act();
  await settle();
  expect(outside.rung(noise.id).length === heard, `${what}: nothing is told to whoever left`);
  return ninas.rung(noise.id).length - ninaHeard;
};
expect((await quiet("a message", () => say(olga, noise.id, "said after he left"))) === 1, "and whoever is in the room is told as ever");
await call(marco, "POST", `${W}/presence`);
await quiet("@channel", () => say(olga, noise.id, "@channel everybody in"));
await quiet("@here, with him around", () => say(olga, noise.id, "@here whoever is around"));
await quiet("a group he is in", () => say(olga, noise.id, `@crew${run} to the deck`));
await quiet("a word he asked to be called by", () => say(olga, noise.id, "the quarterly numbers are in"));
await quiet("an answer in a conversation he started", () => say(olga, noise.id, "answering marco", { replyTo: thread.id }));
await quiet("a reaction, an edit, a pin", async () => {
  await call(olga, "POST", `${N}/messages/${first.id}/reactions`, { emoji: "🎉" });
  await call(olga, "PATCH", `${N}/messages/${first.id}`, { body: "the first thing said here, zanzibar (edited)" });
  await call(olga, "POST", `${N}/typing`);
});
expect(outside.events.every((e) => e.event !== "typing" && e.event !== "message"), "no message and no line of somebody typing came by any topic he holds");
expect((await listed(marco, noise.id)) === undefined, "there is no unread count: there is no row to carry one");
const mentioned = (await waits(marco)).filter((b) => /everybody in|whoever is around|to the deck|quarterly|answering marco/.test(b));
expect(mentioned.length === 0 && (await view(marco)).namedElsewhere === 0, `and none of it waits for him (${mentioned})`);
expect((await waits(nina)).includes("@channel everybody in") && (await waits(nina)).includes(`@crew${run} to the deck`), "it waits for whoever stayed");

// one thing still reaches him: his name
r = await call(olga, "POST", `${N}/messages`, { body: `@${marco.username} we need you in here` });
await settle();
const named = outside.rung(noise.id);
expect(named.length === 1 && named[0].data.mention === true, `a message that names him is told to him, as a mention (${named.length})`);
expect((await waits(marco)).includes(`@${marco.username} we need you in here`) && (await view(marco)).namedElsewhere === 1, "it waits for him, and his frame counts it though the room is on no list");
await call(marco, "POST", `${N}/read`);
expect((await view(marco)).namedElsewhere === 0 && !(await waits(marco)).includes(`@${marco.username} we need you in here`), "read, it waits no more");
expect((await listed(marco, noise.id)) === undefined, "and reading it did not walk him back in");
// a setting on a room read from outside is not a way in either
await call(marco, "POST", `${N}/star`, { starred: true });
await call(marco, "POST", `${N}/notify`, { level: "all" });
expect((await listed(marco, noise.id)) === undefined, "nor did starring it or telling it how to ring");

// and back
expect((await call(gina, "POST", `${N}/join`)).status === 404, "a guest joins nothing: a room she is not let into is not there");
r = await call(marco, "POST", `${N}/join`);
expect(r.status === 200 && r.body.left === false, `he joins again (${r.status})`);
let back = await listed(marco, noise.id);
expect(back !== undefined && back.unread === 0 && back.mentions === 0, `it is on his list, read from now: what was said meanwhile is history, not a backlog (${back?.unread})`);
expect(!(await elsewhere(marco)).some((c) => c.id === noise.id), "and no longer among the rooms he is not in");
const again = socket(marco, `channel:${noise.id}`);
expect(await again.opened, "he holds its topic again");
await say(olga, noise.id, "@channel welcome back");
await settle();
expect(outside.rung(noise.id).at(-1)?.data.mention === true && again.heard("message").filter((e) => e.data.body === "@channel welcome back").length === 1, "and hears it, and is called with everybody");
expect((await call(marco, "POST", `${N}/messages`, { body: "back inside" })).status === 201 && (await call(marco, "POST", `${N}/join`)).status === 200, "he writes in it; joining twice is joining once");
again.ws.close();

// an admin shows a member out of a public room, and lets them back in
r = await call(ada, "DELETE", `${N}/members/${nina.id}`);
expect(r.status === 200 && (await listed(nina, noise.id)) === undefined && (await call(nina, "GET", `${N}/messages`)).status === 200, `shown out by an admin, she is out of it and reads it still (${r.status})`);
r = await call(ada, "POST", `${N}/members`, { userId: nina.id });
expect(r.status === 200 && (await listed(nina, noise.id)) !== undefined, `let in again by an admin, she is in it (${r.status})`);

// a guest's rule is the one it was
await call(ada, "POST", `${N}/members`, { userId: gina.id });
expect((await listed(gina, noise.id)) !== undefined && (await elsewhere(gina)).length === 0, "a guest let into a public room is in it");
const ginas = await bell(gina);
r = await call(gina, "DELETE", `${N}/members/${gina.id}`);
expect(r.status === 200 && (await call(gina, "GET", `${N}/messages`)).status === 404 && (await call(gina, "GET", N)).status === 404, `leaving it, she has left it altogether: for a guest the row is the key (${r.status})`);
expect((await elsewhere(gina)).length === 0 && (await call(gina, "POST", `${N}/join`)).status === 404, "it is not among rooms she could join, and she cannot join it");
expect(((await call(gina, "GET", `${W}/search?q=zanzibar`)).body.hits as any[]).length === 0 && (await call(gina, "GET", `/api/attachments/${upload.id}`)).status === 404, "nor find its words or take its files");
await say(olga, noise.id, `@${gina.username} are you there, @channel`);
await settle();
expect(ginas.rung(noise.id).length === 0 && !(await waits(gina)).some((b) => /are you there/.test(b)) && (await view(gina)).namedElsewhere === 0, "her name said in a room she cannot read reaches nobody");
expect((await refused(gina, `channel:${noise.id}`)) === 4403, "and its topic is refused to her");
ginas.ws.close();

// closing a room: whoever walked out is not among its people
await call(marco, "DELETE", `${N}/members/${marco.id}`);
await call(marco, "POST", `${N}/read`);
r = await call(ada, "PATCH", N, { kind: "private" });
expect(r.status === 200 && r.body.kind === "private", `the room is closed (${r.status})`);
expect((await call(marco, "GET", `${N}/messages`)).status === 404 && !(await elsewhere(marco)).some((c) => c.id === noise.id) && (await call(marco, "POST", `${N}/join`)).status === 404, "whoever had left it is outside, though he had read it since, and it is nowhere he can find");
expect((await call(nina, "GET", `${N}/messages`)).status === 200, "whoever was in it stays");
await call(ada, "PATCH", N, { kind: "public" });
expect((await listed(marco, noise.id)) !== undefined, "opened again, it is every member's again, and on his list");
ninas.ws.close();
outside.ws.close();

// --- the rooms a newcomer starts in ----------------------------------------------------------------
const publics = async (who: Client) => ((await view(who)).channels as any[]).filter((c) => c.kind === "public").map((c) => c.id as number);
const allPublic = (await publics(olga)).length;
const early = await newcomer("early");
expect((await publics(early)).length === allPublic && (await elsewhere(early)).length === 0, `while no room is marked, a newcomer starts in every public room, as before (${allPublic})`);
const start = await room(olga, `start-${run}`);
const S = `${W}/channels/${start.id}`;
r = await call(marco, "PATCH", S, { default: true });
expect(r.status === 403, `a member does not decide where newcomers start (${r.status})`);
const vault = await room(ada, `vault-${run}`, "private");
const V = `${W}/channels/${vault.id}`;
r = await call(ada, "PATCH", V, { default: true });
expect(r.status === 409 && r.body.field === "default", `a private room is not one (${r.status})`);
r = await call(ada, "PATCH", S, { default: true });
expect(r.status === 200 && r.body.default === true, `an admin marks a public room (${r.status})`);
const marcoBefore = await publics(marco);
const newer = await newcomer("newer");
const lands = await publics(newer);
expect(lands.length === 2 && lands.includes(general.id) && lands.includes(start.id), `then a newcomer starts in general and the marked room, and only those (${lands.length} of ${allPublic + 1})`);
const out = await elsewhere(newer);
expect(out.length === allPublic - 1 && out.every((c) => c.kind === "public" && c.left === true) && !out.some((c) => c.id === vault.id), `the other public rooms are found under all rooms, and no private one (${out.length})`);
expect((await call(newer, "GET", `${N}/messages`)).status === 200, "each of them is read");
const newers = await bell(newer);
await say(olga, noise.id, "@channel said where the newcomer is not");
await say(olga, start.id, "said where the newcomer is");
await settle();
expect(newers.rung(noise.id).length === 0 && newers.rung(start.id).length === 1, "and tells the newcomer nothing until they walk in");
expect((await call(newer, "POST", `${N}/join`)).status === 200 && (await publics(newer)).length === 3, "which they do when they like");
expect(JSON.stringify(await publics(marco)) === JSON.stringify(marcoBefore) && marcoBefore.includes(noise.id), "who was already here is in the rooms they were in: the defaults are for arrivals");
newers.ws.close();
const guest = await newcomer("visitor", "guest");
expect(((await view(guest)).channels as any[]).length === 0 && (await elsewhere(guest)).length === 0, "a guest arrives in no room, and has none to find");
await call(ada, "POST", `${L}/members`, { userId: guest.id });
await call(olga, "POST", `${W}/members/role`, { username: guest.username, role: "member" });
const promoted = await publics(guest);
expect(promoted.length === 3 && promoted.includes(general.id) && promoted.includes(start.id) && promoted.includes(lobby.id), `a guest made a member arrives as a member does: the default rooms, and the one they were let into (${promoted.length})`);
await call(olga, "POST", `${W}/members/role`, { username: guest.username, role: "guest" });
expect(((await view(guest)).channels as any[]).length === 0 && (await elsewhere(guest)).length === 0 && (await call(guest, "GET", `${N}/messages`)).status === 404, "made a guest again, they are in nothing and read nothing");
// a default is a public room, open: closed or archived it is one no more
r = await call(ada, "PATCH", S, { archived: true });
expect(r.status === 200 && r.body.default === false, `archived, a room starts nobody (${r.status})`);
r = await call(ada, "PATCH", S, { default: true });
expect(r.status === 409, `and is not marked while it is (${r.status})`);
await call(ada, "PATCH", S, { archived: false });
await call(ada, "PATCH", S, { default: true });
r = await call(ada, "PATCH", S, { kind: "private" });
expect(r.status === 200 && r.body.default === false, `closed, the same (${r.status})`);
const last = await newcomer("last");
expect((await publics(last)).length === allPublic && (await elsewhere(last)).length === 0, "and with no room marked, a newcomer starts in every public room again");
// general alone can be the answer
await call(ada, "PATCH", G, { default: true });
const only = await newcomer("only");
expect(JSON.stringify(await publics(only)) === JSON.stringify([general.id]), "general marked by itself: a newcomer starts in general and nothing else");
await call(ada, "PATCH", G, { default: false });
// leaving the workspace forgets what one walked out of
await call(olga, "DELETE", `${W}/members/${only.id}`);
const token = (await call(olga, "POST", `${W}/invites`, { role: "member" })).body.token;
await call(only, "POST", `/api/invites/${token}/accept`);
expect((await publics(only)).length === allPublic, "removed and invited again, somebody arrives as a newcomer does today, not as they left");
r = await call(olga, "GET", `${W}/actions`);
expect((r.body.actions as any[]).some((a) => a.action === "room-changed" && /made a room newcomers start in/.test(a.target)) && (r.body.actions as any[]).some((a) => a.action === "room-changed" && /no longer a room newcomers start in/.test(a.target)), "marking a room and unmarking it are on the record");

// --- a private room is nobody's but its people's, by any road -----------------------------------------
// ada and nina are in the vault; marco is a member of the workspace and not of it; gina is a guest
await call(ada, "POST", `${V}/members`, { userId: nina.id });
for (const who of [marco, gina, newer]) await call(who, "POST", `${W}/threads/read`);
const secret = await say(ada, vault.id, "the combination is xylophone-42");
const answer = await say(nina, vault.id, "noted, xylophone", { replyTo: secret.id });
const vf = new FormData();
vf.append("file", new File(["the combination"], "combination.txt", { type: "text/plain" }));
const sealed = (await call(ada, "POST", `${V}/attachments`, vf)).body;
await say(ada, vault.id, "the file with xylophone", { attachments: [sealed.id] });
await call(ada, "POST", `${V}/messages/${secret.id}/pin`, { pinned: true });
const ballot = (await call(ada, "POST", `${V}/polls`, { question: "change the xylophone combination?", options: ["yes", "no"], multiple: false })).body;
await say(ada, vault.id, `@${marco.username} @${gina.username} @channel you cannot read this xylophone`);
await say(ada, vault.id, `@${marco.username} @${gina.username} nor this xylophone, in a thread`, { replyTo: secret.id });
for (const who of [marco, gina, newer]) {
  const name = who.name;
  const v = await view(who);
  expect(!(v.channels as any[]).some((c) => c.id === vault.id) && !(await elsewhere(who)).some((c) => c.id === vault.id), `${name}: it is on no list, and not among rooms to join`);
  const roads: Array<[string, () => Promise<{ status: number; body: any }>]> = [
    ["the room", () => call(who, "GET", V)],
    ["its messages", () => call(who, "GET", `${V}/messages`)],
    ["a message of it by its number", () => call(who, "GET", `${V}/messages?around=${secret.id}`)],
    ["its pins", () => call(who, "GET", `${V}/pins`)],
    ["a conversation in it", () => call(who, "GET", `${V}/messages/${answer.id}/thread`)],
    ["a thread from its first message", () => call(who, "GET", `${V}/messages/${secret.id}/thread`)],
    ["a page of a thread", () => call(who, "GET", `${V}/messages/${secret.id}/thread?after=1`)],
    ["a thread through a room they read", () => call(who, "GET", `${G}/messages/${answer.id}/thread`)],
    ["marking a thread read", () => call(who, "POST", `${V}/messages/${secret.id}/thread/read`)],
    ["answering in a thread", () => call(who, "POST", `${V}/messages`, { body: "me too", replyTo: secret.id })],
    ["answering in it and in the room", () => call(who, "POST", `${V}/messages`, { body: "me too", replyTo: secret.id, alsoInRoom: true })],
    ["editing an answer", () => call(who, "PATCH", `${V}/messages/${answer.id}`, { body: "x" })],
    ["deleting an answer", () => call(who, "DELETE", `${V}/messages/${answer.id}`)],
    ["what a message said before", () => call(who, "GET", `${V}/messages/${secret.id}/edits`)],
    ["keeping a message", () => call(who, "POST", `${V}/messages/${secret.id}/save`, { saved: true })],
    ["following a conversation", () => call(who, "POST", `${V}/messages/${secret.id}/follow`, { following: true })],
    ["marking it unread", () => call(who, "POST", `${V}/messages/${secret.id}/unread`)],
    ["a vote", () => call(who, "POST", `${V}/messages/${ballot.id}/vote`, { optionId: ballot.poll.options[0].id, on: true })],
    ["closing its question", () => call(who, "POST", `${V}/messages/${ballot.id}/close`)],
    ["a reaction", () => call(who, "POST", `${V}/messages/${secret.id}/reactions`, { emoji: "👀" })],
    ["a pin", () => call(who, "POST", `${V}/messages/${secret.id}/pin`, { pinned: false })],
    ["writing", () => call(who, "POST", `${V}/messages`, { body: "let me in" })],
    ["a question", () => call(who, "POST", `${V}/polls`, { question: "q", options: ["a", "b"], multiple: false })],
    ["a planned message", () => call(who, "POST", `${V}/scheduled`, { body: "later", sendAt })],
    ["typing", () => call(who, "POST", `${V}/typing`)],
    ["reading", () => call(who, "POST", `${V}/read`)],
    ["a star", () => call(who, "POST", `${V}/star`, { starred: true })],
    ["a ring level", () => call(who, "POST", `${V}/notify`, { level: "all" })],
    ["a mute", () => call(who, "POST", `${V}/mute`, { muted: false })],
    ["joining", () => call(who, "POST", `${V}/join`)],
    ["leaving", () => call(who, "DELETE", `${V}/members/${who.id}`)],
    ["adding oneself", () => call(who, "POST", `${V}/members`, { userId: who.id })],
    ["changing it", () => call(who, "PATCH", V, { kind: "public" })],
    ["deleting it", () => call(who, "DELETE", V)],
    ["carrying a message out", () => call(who, "POST", `${V}/messages/${secret.id}/forward`, { channelId: general.id, body: "" })],
    ["its file", () => call(who, "GET", `/api/attachments/${sealed.id}`)],
    ["an upload", () => { const f = new FormData(); f.append("file", new File(["x"], "x.txt", { type: "text/plain" })); return call(who, "POST", `${V}/attachments`, f); }],
    ["a reminder about a message of it", () => call(who, "POST", `${W}/reminders`, { note: "", remindAt: sendAt, messageId: secret.id, channelId: vault.id })],
  ];
  const leaks: string[] = [];
  for (const [what, attempt] of roads) {
    const res = await attempt();
    if (res.status !== 404) leaks.push(`${what} ${res.status}`);
    if (JSON.stringify(res.body).includes("xylophone")) leaks.push(`${what} said it`);
  }
  expect(leaks.length === 0, `${name}: ${roads.length} roads into it all answer that there is no such room (${leaks.join(", ") || "none"})`);
  const lists: Array<[string, string]> = [
    ["search", `${W}/search?q=xylophone`],
    ["search by room", `${W}/search?q=${encodeURIComponent(`in:${vault.slug}`)}`],
    ["search for files", `${W}/search?q=combination`],
    ["the files", `${W}/files`],
    ["the files of that room", `${W}/files?channel=${vault.id}`],
    ["what waits", `${W}/inbox`],
    ["what was kept", `${W}/saved`],
    ["the reminders", `${W}/reminders`],
    ["what is planned", `${W}/scheduled`],
    ["the frame", W],
    ["the rooms", `${W}/channels`],
    ["the rooms to join", `${W}/rooms/left`],
    ["the threads", `${W}/threads`],
  ];
  const said: string[] = [];
  for (const [what, path] of lists) {
    const res = await call(who, "GET", path);
    if (res.status !== 200) said.push(`${what} ${res.status}`);
    if (/xylophone|combination/.test(shown(path, res.body)) || shown(path, res.body).includes(vault.slug)) said.push(what);
  }
  expect(said.length === 0, `${name}: ${lists.length} lists across rooms say nothing of it (${said.join(", ") || "none"})`);
  expect((await refused(who, `channel:${vault.id}`)) === 4403 && (await refused(who, `thread:${secret.id}`)) === 4403 && (await refused(who, `thread:${answer.id}`)) === 4403, `${name}: its topic is refused, and the topic of a thread in it`);
  const fr = await view(who);
  expect(fr.threads.unread === 0 && fr.threads.mentions === 0, `${name}: nothing of its threads is counted, a name said there included`);
}
// carried into it from outside: the room is not there to carry into
r = await call(marco, "POST", `${G}/messages/${(await say(marco, general.id, "carry me in")).id}/forward`, { channelId: vault.id, body: "" });
expect(r.status === 404, `nothing is carried into a room one cannot read (${r.status})`);
// named in it, called in it: told nothing
expect((await view(marco)).namedElsewhere === 0 && !(await waits(marco)).some((b) => /cannot read this/.test(b)), "a name said behind closed doors does not reach who is outside them");
// the owner's export is the whole workspace, as a zip: probes/data.ts reads what it holds
r = await call(olga, "GET", `${W}/export`);
expect(r.status === 200 && String(r.body).startsWith("PK"), "the owner's export is a zip");
// somebody put out of it loses what they kept of it
await call(nina, "POST", `${V}/messages/${secret.id}/save`, { saved: true });
await call(nina, "POST", `${W}/reminders`, { note: "", remindAt: sendAt, messageId: secret.id, channelId: vault.id });
expect(JSON.stringify((await call(nina, "GET", `${W}/saved`)).body).includes("xylophone") && ((await call(nina, "GET", `${W}/search?q=xylophone`)).body.hits as any[]).length >= 3, "while she is in it, what she kept of it is hers to read, and its words are hers to find");
await call(ada, "DELETE", `${V}/members/${nina.id}`);
const kept = [`${W}/saved`, `${W}/reminders`, `${W}/inbox`, `${W}/search?q=xylophone`, `${W}/files`];
const still: string[] = [];
for (const path of kept) if (/xylophone|combination/.test(shown(path, (await call(nina, "GET", path)).body))) still.push(path);
expect(still.length === 0 && (await call(nina, "GET", `${V}/messages`)).status === 404 && (await elsewhere(nina)).every((c) => c.id !== vault.id), `put out of it, nothing she kept of it says what it said, and it is not a room to join (${still.join(", ") || "none"})`);
// leaving a private room is leaving it: there is no reading from outside
await call(ada, "POST", `${V}/members`, { userId: nina.id });
r = await call(nina, "DELETE", `${V}/members/${nina.id}`);
expect(r.status === 200 && (await call(nina, "GET", V)).status === 404 && (await call(nina, "POST", `${V}/join`)).status === 404, `and a private room walked out of is closed behind one (${r.status})`);
// a conversation between people is left by nobody
const dm = (await call(marco, "POST", `${W}/dms`, { userId: nina.id })).body;
r = await call(marco, "DELETE", `${W}/channels/${dm.id}/members/${marco.id}`);
expect(r.status === 403 && (await call(newer, "GET", `${W}/channels/${dm.id}`)).status === 404 && (await call(newer, "POST", `${W}/channels/${dm.id}/join`)).status === 404, `nor is a conversation left, joined or found by anybody else (${r.status})`);

// --- a thread is of its room -----------------------------------------------------------------------
// An answer stays in its thread and waits for who follows it. Who may hear
// of it, hold its topic and write in it is asked of the room, as of anything
// said there: the room's rule for reading, and its rule for being in it.
{
  const den = await room(olga, `den-${run}`);
  const D = `${W}/channels/${den.id}`;
  const T = (id: number) => `${D}/messages/${id}/thread`;
  const threadsOf = async (who: Client) => ((await call(who, "GET", `${W}/threads`)).body.threads as any[]).map((x) => x.root.id as number);
  // what waited in the threads of the rooms above is read: what is counted below is this room's
  for (const who of [marco, nina, gina]) await call(who, "POST", `${W}/threads/read`);
  const where = await say(olga, den.id, "where shall we meet, quokka");
  const usual = await say(marco, den.id, "the usual place", { replyTo: where.id });
  await say(nina, den.id, "fine by me", { replyTo: where.id });
  expect(usual.threadRoot === where.id && usual.alsoInRoom === false, "an answer is written into a thread");
  await call(marco, "POST", `${T(where.id)}/read`);
  expect((await view(marco)).threads.unread === 0 && (await threadsOf(marco)).includes(where.id), "marco follows it, and has read it");
  const held = socket(marco, `thread:${where.id}`);
  expect(await held.opened, "in the room, he holds the thread's topic");

  // out of the room: the thread is read, and tells him nothing
  await call(marco, "DELETE", `${D}/members/${marco.id}`);
  const let_go = await Promise.race([held.closed, Bun.sleep(4000).then(() => 0)]);
  expect(let_go !== 0 && (await refused(marco, `thread:${where.id}`)) === 4403 && (await refused(marco, `thread:${usual.id}`)) === 4403, `walking out of the room, he is sent to ask for the thread's topic again, and refused (${let_go})`);
  const away = await bell(marco);
  const ninaIn = await bell(nina);
  await say(olga, den.id, "seven o'clock then", { replyTo: where.id });
  await say(olga, den.id, "@channel @here seven, in the thread", { replyTo: where.id });
  await settle();
  expect(ninaIn.threads(den.id).length === 2, "whoever follows the thread from inside the room is told of each answer");
  expect(away.rung(den.id).length === 0, "whoever follows it and left the room is told nothing");
  let fr = await view(marco);
  expect(fr.threads.unread === 0 && fr.threads.mentions === 0 && !(await threadsOf(marco)).includes(where.id), `nothing of it is counted for him, and it is off his page of threads (${JSON.stringify(fr.threads)})`);
  expect((await view(nina)).threads.unread === 2 && (await threadsOf(nina)).includes(where.id), "for her it counts, and is on hers");
  r = await call(marco, "GET", T(where.id));
  expect(r.status === 200 && r.body.answers.length === 4 && r.body.unread === 0 && r.body.firstUnread === 0, `he reads the thread still, every answer, with nothing marked as waiting (${r.status} ${r.body.answers?.length} ${r.body.unread})`);
  r = await call(marco, "GET", `${D}/messages`);
  expect(r.status === 200 && (r.body.unread as any[]).length === 0 && (r.body.messages as any[]).find((x) => x.id === where.id)?.answers === 4, "and the room's page shows him the thread without a count of his own");
  for (const [what, body] of [["in the thread", { body: "from outside", replyTo: where.id }], ["in the thread and the room", { body: "from outside", replyTo: where.id, alsoInRoom: true }]] as const) {
    r = await call(marco, "POST", `${D}/messages`, body);
    expect(r.status === 403 && /left this room/.test(r.body.error), `from outside he does not answer ${what} (${r.status})`);
  }
  r = await call(marco, "POST", `${D}/messages/${usual.id}/reactions`, { emoji: "👍" });
  expect(r.status === 403, `nor react to an answer (${r.status})`);

  // his name still reaches him there, as in the room
  const called = await say(olga, den.id, `@${marco.username} are you coming, quokka`, { replyTo: where.id });
  await settle();
  const told = away.threads(den.id);
  expect(told.length === 1 && told[0].data.mention === true && told[0].data.rootId === where.id, `an answer that names him is told to him, as a name (${told.length})`);
  fr = await view(marco);
  expect(fr.threads.mentions === 1 && fr.threads.unread === 0 && (await waits(marco)).includes(called.body) && !(await threadsOf(marco)).includes(where.id), `it waits where he is named, and not among his threads (${JSON.stringify(fr.threads)})`);
  await say(olga, den.id, "an answer after his name, naming nobody", { replyTo: where.id });
  await settle();
  expect(away.threads(den.id).length === 1 && (await view(marco)).threads.unread === 0, "what follows it, naming nobody, is the room's noise again: not told, not counted");
  r = await call(marco, "POST", `${T(where.id)}/read`);
  expect(r.status === 200 && (await view(marco)).threads.mentions === 0 && !(await waits(marco)).includes(called.body), `opened, it waits no more (${r.status})`);
  expect((await listed(marco, den.id)) === undefined, "and none of it walked him back into the room");

  // back in, the thread is his again
  await call(marco, "POST", `${D}/join`);
  const again = socket(marco, `thread:${where.id}`);
  expect(await again.opened, "back in the room, he holds the thread's topic");
  await say(olga, den.id, "last call", { replyTo: where.id });
  await settle();
  expect(again.heard("message").length === 1 && away.threads(den.id).length === 2 && (await view(marco)).threads.unread === 1 && (await threadsOf(marco)).includes(where.id), "he hears the next answer, it counts, and the thread is on his page");
  again.ws.close();
  away.ws.close();

  // the two words that call a room, in an answer
  // what the room itself told nina: another room's clock may ring meanwhile
  const denRang = () => ninaIn.heard("activity").filter((e) => e.data.channelId === den.id);
  await call(nina, "POST", `${D}/read`);
  await call(nina, "POST", `${W}/threads/read`);
  await set("call-room", "admins");
  let n0 = denRang().length;
  let both = (await call(marco, "POST", `${D}/messages`, { body: "@channel shall we go, kept for admins", replyTo: where.id, alsoInRoom: true })).body;
  await settle();
  let since = denRang().slice(n0);
  expect(both.alsoInRoom === true && both.callRefused === true, "an answer also said in the room is a message of the room: its @channel, from somebody who may not call, is marked");
  expect(since.length === 1 && since[0].data.mention === false && !(await waits(nina)).includes(both.body), "and rings the room as a message, nobody as a call");
  n0 = denRang().length;
  both = (await call(ada, "POST", `${D}/messages`, { body: "@channel an admin says go", replyTo: where.id, alsoInRoom: true })).body;
  await settle();
  since = denRang().slice(n0);
  expect(both.callRefused === false && since.length === 1 && since[0].data.mention === true && (await waits(nina)).includes(both.body), "an admin's, said in the room as well, calls it");
  const inside = (await call(marco, "POST", `${D}/messages`, { body: "@channel only in the thread", replyTo: where.id })).body;
  await settle();
  expect(inside.callRefused === false && inside.alsoInRoom === false && !(await waits(nina)).includes(inside.body) && denRang().length === n0 + 1, "kept in its thread the two words are words, whoever writes them: no call, and nothing to refuse");
  both = (await call(marco, "POST", `${D}/messages`, { body: "plain at first", replyTo: where.id, alsoInRoom: true })).body;
  r = await call(marco, "PATCH", `${D}/messages/${both.id}`, { body: "@here written in afterwards, in the room too" });
  expect(r.status === 200 && r.body.callRefused === true && !(await waits(nina)).includes(r.body.body), `an edit that writes the call into such an answer is as plain (${r.status})`);
  r = await call(marco, "PATCH", `${D}/messages/${inside.id}`, { body: "@channel still only in the thread" });
  expect(r.status === 200 && r.body.callRefused === false, "and into one kept in its thread, still only words");
  await set("call-room", "members");
  await call(ada, "PATCH", D, { calling: "admins" });
  both = (await call(marco, "POST", `${D}/messages`, { body: "@channel in a room that keeps its calls", replyTo: where.id, alsoInRoom: true })).body;
  expect(both.callRefused === true && !(await waits(nina)).includes(both.body), "the room's own setting holds for an answer said in it too");
  await call(ada, "PATCH", D, { calling: "everyone" });
  n0 = denRang().length;
  both = (await call(marco, "POST", `${D}/messages`, { body: "@channel as shipped, from a thread", replyTo: where.id, alsoInRoom: true })).body;
  await settle();
  expect(both.callRefused === false && denRang().slice(n0).some((e) => e.data.mention === true) && (await waits(nina)).includes(both.body), "and where members call, a member's answer said in the room calls it");

  // answering asks what writing in the room asks
  await call(ada, "PATCH", D, { posting: "admins" });
  for (const also of [false, true]) {
    r = await call(marco, "POST", `${D}/messages`, { body: "may I", replyTo: where.id, alsoInRoom: also });
    expect(r.status === 403 && /admins/.test(r.body.error), `in a room of announcements a member does not answer${also ? ", in the room as well" : " in a thread"} (${r.status})`);
  }
  expect((await call(ada, "POST", `${D}/messages`, { body: "its keepers do", replyTo: where.id })).status === 201, "its admins answer");
  await call(ada, "PATCH", D, { posting: "everyone" });
  await call(ada, "PATCH", D, { archived: true });
  r = await call(marco, "POST", `${D}/messages`, { body: "too late", replyTo: where.id });
  expect(r.status === 403 && /archived/.test(r.body.error) && (await call(marco, "GET", T(where.id))).status === 200, `nor anybody in an archived room, whose threads are still read (${r.status})`);
  await call(ada, "PATCH", D, { archived: false });
  ninaIn.ws.close();

  // put out of a private room, its threads go with it at once
  const nook = await room(ada, `nook-${run}`, "private");
  const K = `${W}/channels/${nook.id}`;
  await call(ada, "POST", `${K}/members`, { userId: nina.id });
  const hush = await say(ada, nook.id, "between us, wombat");
  await say(nina, nook.id, "understood, wombat", { replyTo: hush.id });
  const ninaThread = socket(nina, `thread:${hush.id}`);
  expect(await ninaThread.opened, "inside a private room, she holds a thread's topic");
  const ninaOut = await bell(nina);
  await say(ada, nook.id, "one she has not read, wombat", { replyTo: hush.id });
  const inNook = (await view(nina)).threads;
  await call(nina, "POST", `${K}/messages/${hush.id}/thread/read`);
  const readNook = (await view(nina)).threads;
  expect(inNook.unread === readNook.unread + 1, "while she is in it, an answer in its thread waits for her");
  await call(ada, "DELETE", `${K}/members/${nina.id}`);
  const cut = await Promise.race([ninaThread.closed, Bun.sleep(4000).then(() => 0)]);
  expect(cut !== 0 && (await refused(nina, `thread:${hush.id}`)) === 4403, `put out of the room, the socket she held on its thread is cut, and the topic refused when she asks again (${cut})`);
  const kept = ninaThread.events.length;
  await say(ada, nook.id, `@${nina.username} one more thing, wombat`, { replyTo: hush.id });
  await settle();
  fr = await view(nina);
  expect(ninaThread.events.length === kept && ninaOut.rung(nook.id).length === 1 && fr.threads.unread === readNook.unread && fr.threads.mentions === readNook.mentions && !(await waits(nina)).some((b) => /wombat/.test(b)), `a thread she followed there, and her name said in it, reach her by no road (${JSON.stringify(fr.threads)})`);
  expect((await call(nina, "GET", `${K}/messages/${hush.id}/thread`)).status === 404 && (await call(nina, "POST", `${K}/messages/${hush.id}/thread/read`)).status === 404 && !JSON.stringify((await call(nina, "GET", `${W}/threads`)).body).includes("wombat"), "she opens it no more, and it is not among her threads");
  ninaOut.ws.close();

  // a guest holds the threads of the rooms they were let into, and no other
  const inLobby = await say(olga, lobby.id, "a thread where the guest is");
  r = await call(gina, "POST", `${L}/messages`, { body: "a guest answers", replyTo: inLobby.id });
  const ginaThread = socket(gina, `thread:${inLobby.id}`);
  expect(r.status === 201 && (await ginaThread.opened), `a guest answers in a thread of a room she was let into, and holds its topic (${r.status})`);
  expect((await call(gina, "GET", T(where.id))).status === 404 && (await refused(gina, `thread:${where.id}`)) === 4403, "a thread of a public room she was not let into is not there for her");
  await call(ada, "DELETE", `${L}/members/${gina.id}`);
  const shut = await Promise.race([ginaThread.closed, Bun.sleep(4000).then(() => 0)]);
  await say(olga, lobby.id, `@${gina.username} still there?`, { replyTo: inLobby.id });
  fr = await view(gina);
  expect(shut !== 0 && (await refused(gina, `thread:${inLobby.id}`)) === 4403 && fr.threads.unread === 0 && fr.threads.mentions === 0 && (await call(gina, "GET", `${L}/messages/${inLobby.id}/thread`)).status === 404, `taken out of the room she loses the thread with it: its topic, its count, her name in it (${shut})`);
  await call(ada, "POST", `${L}/members`, { userId: gina.id });

  // removed from the workspace, the same
  const leaver = await newcomer("leaver");
  await say(leaver, den.id, "I follow this", { replyTo: where.id });
  const leaverThread = socket(leaver, `thread:${where.id}`);
  expect(await leaverThread.opened, "a member holds a thread's topic");
  await call(olga, "DELETE", `${W}/members/${leaver.id}`);
  const gone = await Promise.race([leaverThread.closed, Bun.sleep(4000).then(() => 0)]);
  expect(gone !== 0 && (await refused(leaver, `thread:${where.id}`)) === 4403 && (await call(leaver, "GET", `${W}/threads`)).status === 404, `removed from the workspace, the topic is taken at once (${gone})`);
}

// --- a call in a room is for the people in it ---------------------------------------------------------
// where this server lets people talk aloud: a seat in a call is held by the
// same right as the room's topic
if ((await view(olga)).voice) {
  const hall = await room(olga, `hall-${run}`);
  const H = `${W}/channels/${hall.id}`;
  expect((await call(nina, "DELETE", `${H}/members/${nina.id}`)).status === 200, "nina leaves a room before a call starts in it");
  const ninaOut = await bell(nina);
  const marcoIn = await bell(marco);
  r = await call(olga, "POST", `${H}/voice/join`);
  expect(r.status === 200 && r.body.state.on === true, `a call starts in the room (${r.status})`);
  const olgaSeat = r.body.peer as string;
  await settle();
  expect(marcoIn.rung(hall.id).length === 1 && ninaOut.rung(hall.id).length === 0, "whoever is in the room is told a call is on, whoever left it is not");
  r = await call(nina, "POST", `${H}/voice/join`);
  expect(r.status === 403 && /left this room/.test(r.body.error), `from outside the room she does not join its call (${r.status})`);
  expect((await call(nina, "GET", `${H}/voice`)).status === 200, "though she may read that one is on, as she reads the room");
  r = await call(marco, "POST", `${H}/voice/join`);
  expect(r.status === 200 && r.body.state.people.length === 2, `whoever is in the room joins (${r.status})`);
  await call(marco, "DELETE", `${H}/members/${marco.id}`);
  await settle();
  r = await call(olga, "GET", `${H}/voice`);
  expect((r.body.people as any[]).length === 1 && r.body.people[0].userId === olga.id, `walking out of the room is walking out of its call (${r.body.people?.length})`);
  expect((await call(nina, "POST", `${H}/join`)).status === 200 && (await call(nina, "POST", `${H}/voice/join`)).status === 200, "back in the room, she joins");
  await call(olga, "POST", `${H}/voice/leave`, { peer: olgaSeat });
  await call(marco, "POST", `${H}/join`);
  ninaOut.ws.close();
  marcoIn.ws.close();
}

// --- what was planned earlier, now that the clock has passed it -----------------------------------------
// the clock looks every fifteen seconds
await Bun.sleep(Math.max(0, plannedAt + 24_000 - Date.now()));
const planned = ((await call(ada, "GET", `${W}/channels/${hush.id}/messages`)).body.messages as any[]).find((x) => x.body === "@channel in a moment");
expect(planned?.callRefused === true && !(await waits(nina)).includes("@channel in a moment"), "a planned message is said at its time, and its call is as plain as one typed");
const unsent = ((await call(ada, "GET", `${W}/channels/${away.id}/messages`)).body.messages as any[]).some((x) => x.body === "planned, then he left");
const waiting = ((await call(marco, "GET", `${W}/scheduled`)).body.items as any[]).find((x) => x.body === "planned, then he left");
expect(!unsent && /left this room/.test(waiting?.failed ?? ""), `what was planned for a room since left is not said, and its author is told why (${waiting?.failed})`);

console.log(`(run ${run})`);
done();
