// how a room behaves for one person, who may speak in it, quiet hours and
// groups, checked against a running piazza:  bun probes/rooms.ts http://localhost:5100
import { call, done, expect, settle, socket, user, workspace } from "./kit";

const olga = await user("olga");
const ada = await user("ada"); // admin
const marco = await user("marco");
const nina = await user("nina");
const gina = await user("gina"); // guest
const sam = await user("sam");
const { W, general } = await workspace("rm", "Rooms", olga, [[ada, "admin"], [marco, "member"], [nina, "member"], [gina, "guest"]]);
const G = `${W}/channels/${general.id}`;
const mine = async (who: typeof olga, id: number) => ((await call(who, "GET", W)).body.channels as any[]).find((c) => c.id === id);

// --- kept at the top ---------------------------------------------------------------
const side = (await call(olga, "POST", `${W}/channels`, { slug: "side", name: "side", kind: "public", topic: "" })).body;
await call(olga, "POST", `${W}/channels/${side.id}/messages`, { body: "one" });
await call(olga, "POST", `${W}/channels/${side.id}/messages`, { body: "two" });
let r = await call(marco, "POST", `${W}/channels/${side.id}/star`, { starred: true });
expect(r.status === 200 && r.body.starred === true, `a room is kept at the top (${r.status})`);
let seen = await mine(marco, side.id);
expect(seen.starred === true && seen.unread === 0, `starred for him, and starring a room never opened does not make its past unread (${seen.unread})`);
expect((await mine(nina, side.id)).starred === false, "and for nobody else");
r = await call(gina, "POST", `${W}/channels/${side.id}/star`, { starred: true });
expect(r.status === 404, `nobody stars a room they cannot read (${r.status})`);

// --- how loudly it rings -------------------------------------------------------------
r = await call(marco, "POST", `${G}/notify`, { level: "nothing" });
expect(r.status === 200 && r.body.level === "nothing", `a room is told to ring for nothing (${r.status})`);
seen = await mine(marco, general.id);
expect(seen.notify === "nothing" && seen.muted === true, `the frame says so (${seen.notify})`);
r = await call(marco, "POST", `${G}/notify`, { level: "loud" });
expect(r.status === 400, `a level is one of three (${r.status})`);
await call(marco, "POST", `${G}/mute`, { muted: false });
expect((await mine(marco, general.id)).notify === "all", "the old mute switch and the level agree");
await call(marco, "POST", `${G}/mute`, { muted: true });
expect((await mine(marco, general.id)).notify === "mentions", "muted is the middle level");
await call(marco, "POST", `${G}/notify`, { level: "all" });

// --- a room of announcements -----------------------------------------------------------
r = await call(marco, "PATCH", `${W}/channels/${side.id}`, { posting: "admins" });
expect(r.status === 403, `a member does not decide who speaks (${r.status})`);
r = await call(ada, "PATCH", `${W}/channels/${side.id}`, { posting: "admins" });
expect(r.status === 200 && r.body.posting === "admins", `an admin makes a room of announcements (${r.status})`);
r = await call(marco, "POST", `${W}/channels/${side.id}/messages`, { body: "can I?" });
expect(r.status === 403 && /admins/.test(r.body.error), `where a member reads and does not write (${r.status})`);
r = await call(marco, "POST", `${W}/channels/${side.id}/polls`, { question: "q", options: ["a", "b"], multiple: false });
expect(r.status === 403, `nor asks (${r.status})`);
r = await call(marco, "POST", `${W}/channels/${side.id}/scheduled`, { body: "later then", sendAt: new Date(Date.now() + 60_000).toISOString() });
expect(r.status === 403, `nor plans to (${r.status})`);
const told = (await call(ada, "POST", `${W}/channels/${side.id}/messages`, { body: "the office is closed on Friday" })).body;
expect(told.id > 0, "its keepers write in it");
r = await call(marco, "POST", `${G}/messages/${(await call(marco, "POST", `${G}/messages`, { body: "carry me" })).body.id}/forward`, { channelId: side.id, body: "" });
expect(r.status === 403, `nothing is carried into it by a member (${r.status})`);
r = await call(marco, "POST", `${W}/channels/${side.id}/messages/${told.id}/reactions`, { emoji: "👍" });
expect(r.status === 200, `a reaction is still everybody's (${r.status})`);
r = await call(ada, "PATCH", `${W}/channels/${side.id}`, { posting: "sometimes" });
expect(r.status === 400, `who speaks is everyone or the admins (${r.status})`);
await call(ada, "PATCH", `${W}/channels/${side.id}`, { posting: "everyone" });
r = await call(marco, "POST", `${W}/channels/${side.id}/messages`, { body: "now I can" });
expect(r.status === 201, `opened again, a member writes (${r.status})`);

// --- opened and closed ---------------------------------------------------------------
// nina has read the side room, marco has (he posted), a later member has not
await call(nina, "POST", `${W}/channels/${side.id}/read`);
const listening = socket(nina, `channel:${side.id}`);
const outside = socket(ada, `channel:${side.id}`);
await Promise.all([listening.opened, outside.opened]);
const late = await user("late");
const token = (await call(olga, "POST", `${W}/invites`, { role: "member" })).body.token;
await call(late, "POST", `/api/invites/${token}/accept`);
r = await call(ada, "PATCH", `${W}/channels/${side.id}`, { kind: "private" });
expect(r.status === 200 && r.body.kind === "private", `an admin closes a room (${r.status})`);
r = await call(nina, "GET", `${W}/channels/${side.id}/messages`);
expect(r.status === 200, `whoever had been in it stays in it (${r.status})`);
r = await call(ada, "GET", `${W}/channels/${side.id}/messages`);
expect(r.status === 200, `and so does whoever closed it (${r.status})`);
r = await call(late, "GET", `${W}/channels/${side.id}/messages`);
expect(r.status === 404, `whoever had not is outside (${r.status})`);
expect((await mine(late, side.id)) === undefined, "and no longer sees it listed");
r = await call(ada, "PATCH", `${W}/channels/${general.id}`, { kind: "private" });
expect(r.status === 409, `the room everybody starts in is not closed (${r.status})`);
r = await call(ada, "PATCH", `${W}/channels/${side.id}`, { kind: "dm" });
expect(r.status === 400, `a room does not become a conversation (${r.status})`);
r = await call(ada, "PATCH", `${W}/channels/${side.id}`, { kind: "public" });
expect(r.status === 200 && r.body.kind === "public", `opened again (${r.status})`);
r = await call(late, "GET", `${W}/channels/${side.id}/messages`);
expect(r.status === 200 && r.body.messages.length >= 3, `everybody reads it, its past included (${r.status})`);
listening.ws.close();
outside.ws.close();

// --- a name for several people ---------------------------------------------------------
r = await call(marco, "POST", `${W}/groups`, { handle: "strings", name: "Strings", userIds: [marco.id] });
expect(r.status === 403, `a member makes no group (${r.status})`);
r = await call(ada, "POST", `${W}/groups`, { handle: "Strings", name: "The strings", userIds: [marco.id, nina.id, gina.id, sam.id, 999999999] });
expect(r.status === 201 && r.body.handle === "strings", `an admin does (${r.status})`);
const strings = r.body.id;
r = await call(marco, "GET", W);
const listed = (r.body.groups as any[]).find((g) => g.id === strings);
expect(listed && JSON.stringify(listed.userIds) === JSON.stringify([marco.id, nina.id, gina.id].sort((a, b) => a - b)), `its people are the ones of the workspace, a stranger left out (${JSON.stringify(listed?.userIds)})`);
for (const [what, handle] of [["a member's username", marco.username], ["@channel", "channel"], ["a space", "two words"], ["one letter", "x"], ["the same again", "strings"]] as const) {
  r = await call(ada, "POST", `${W}/groups`, { handle, name: "x", userIds: [] });
  expect(r.status === 400 || r.status === 409, `a handle is not ${what} (${r.status})`);
}
await call(nina, "POST", `${G}/read`);
await call(marco, "POST", `${G}/read`);
await call(olga, "POST", `${G}/messages`, { body: "@strings, tune please." });
const waits = async (who: typeof olga) => ((await call(who, "GET", `${W}/inbox`)).body.items as any[]).map((i) => i.message.body);
expect((await waits(nina)).includes("@strings, tune please.") && (await waits(marco)).includes("@strings, tune please."), "the group's name names each of its people");
expect(!(await waits(ada)).includes("@strings, tune please."), "and nobody else");
expect((await mine(gina, general.id)) === undefined, "a guest in the group who cannot read the room is not let in by it");
r = await call(ada, "PUT", `${W}/groups/${strings}`, { handle: "ignored", name: "Strings", userIds: [nina.id] });
expect(r.status === 200 && r.body.handle === "strings" && r.body.userIds.length === 1, `its people are changed, its handle stays (${r.status})`);
await call(marco, "POST", `${G}/read`);
await call(olga, "POST", `${G}/messages`, { body: "@strings again" });
expect(!(await waits(marco)).includes("@strings again"), "whoever left the group is no longer named by it");
r = await call(marco, "DELETE", `${W}/groups/${strings}`);
expect(r.status === 403, `a member removes none (${r.status})`);

// --- a status that ends, and the hour it is somewhere -------------------------------------
const soon = new Date(Date.now() + 2500).toISOString();
r = await call(nina, "PATCH", "/api/profile", { displayName: "nina", statusEmoji: "🍝", statusText: "at lunch", bio: "", statusUntil: soon });
expect(r.status === 200 && r.body.statusText === "at lunch" && r.body.statusUntil !== null, `a status is set to end (${r.status})`);
const person = async (id: number) => ((await call(olga, "GET", W)).body.members as any[]).find((p) => p.id === id);
expect((await person(nina.id)).statusText === "at lunch", "others see it");
await Bun.sleep(3200);
expect((await person(nina.id)).statusText === "" && (await person(nina.id)).statusEmoji === "", "and when its time is over, it is gone for them");
r = await call(nina, "GET", "/api/profile");
expect(r.body.statusText === "" && r.body.statusUntil === null, "and for its owner");
r = await call(nina, "PUT", "/api/profile/quiet", { timezone: "Europe/Rome", from: "", to: "", until: null });
expect(r.status === 200 && (await person(nina.id)).timezone === "Europe/Rome", `where one lives is said, for the hour it is there (${r.status})`);
for (const [what, body] of [["a made-up zone", { timezone: "Mars/Olympus", from: "", to: "", until: null }], ["one hour of two", { timezone: "", from: "22:00", to: "", until: null }], ["an hour that is none", { timezone: "", from: "25:00", to: "07:00", until: null }]] as const) {
  r = await call(nina, "PUT", "/api/profile/quiet", body);
  expect(r.status === 400, `not ${what} (${r.status})`);
}

// --- not to be rung -----------------------------------------------------------------------
const bell = socket(nina, `user:${nina.id}`);
await bell.opened;
await call(olga, "POST", `${G}/messages`, { body: `@${nina.username} before` });
await settle();
expect(bell.heard("activity").at(-1)?.data.quiet === false, "somebody who asked for no quiet is rung");
r = await call(nina, "PUT", "/api/profile/quiet", { timezone: "Europe/Rome", from: "", to: "", until: new Date(Date.now() + 3600_000).toISOString() });
expect(r.status === 200, `quiet for an hour (${r.status})`);
await call(olga, "POST", `${G}/messages`, { body: `@${nina.username} during` });
await settle();
const during = bell.heard("activity").at(-1)?.data;
expect(during?.quiet === true && during.mention === true, "then what is said is counted for her and marked not to ring");
// quiet hours that hold the present moment, whatever the hour is: all day but one minute
const now = new Date();
const rome = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
const [h, m] = rome.split(":").map(Number);
const two = (n: number) => String(n).padStart(2, "0");
const minuteBefore = (h * 60 + m + 1439) % 1440;
const clock = (minute: number) => `${two(Math.floor(minute / 60))}:${two(minute % 60)}`;
await call(nina, "PUT", "/api/profile/quiet", { timezone: "Europe/Rome", from: clock((h * 60 + m + 1438) % 1440), to: clock((h * 60 + m + 2) % 1440), until: null });
await call(olga, "POST", `${G}/messages`, { body: "inside the hours" });
await settle();
expect(bell.heard("activity").at(-1)?.data.quiet === true, `hours that hold this minute keep her quiet (${rome})`);
await call(nina, "PUT", "/api/profile/quiet", { timezone: "Europe/Rome", from: clock((h * 60 + m + 60) % 1440), to: clock((h * 60 + m + 120) % 1440), until: null });
await call(olga, "POST", `${G}/messages`, { body: "outside the hours" });
await settle();
expect(bell.heard("activity").at(-1)?.data.quiet === false, `hours that do not hold it ring (${clock(minuteBefore)})`);
r = await call(nina, "GET", "/api/profile");
expect(r.body.quiet.timezone === "Europe/Rome" && /^\d\d:\d\d$/.test(r.body.quiet.from), `her profile says what she set (${r.body.quiet.from})`);
bell.ws.close();

// --- an invite is worth what its writer is worth today ---------------------------------------
const writer = await user("writer");
await call(writer, "POST", `/api/invites/${(await call(olga, "POST", `${W}/invites`, { role: "admin" })).body.token}/accept`);
const theirs = (await call(writer, "POST", `${W}/invites`, { role: "member" })).body.token;
r = await call(sam, "GET", `/api/invites/${theirs}`);
expect(r.status === 200, `an admin's invite for a member stands while they are an admin (${r.status})`);
await call(olga, "POST", `${W}/members/role`, { username: writer.username, role: "member" });
r = await call(sam, "GET", `/api/invites/${theirs}`);
expect(r.status === 404, `demoted, the doors they left open are shut (${r.status})`);
r = await call(sam, "POST", `/api/invites/${theirs}/accept`);
expect(r.status === 404, `and nobody walks through one (${r.status})`);
await call(olga, "POST", `${W}/members/role`, { username: writer.username, role: "admin" });
r = await call(sam, "GET", `/api/invites/${theirs}`);
expect(r.status === 200, `an admin again, the invite stands again (${r.status})`);
await call(olga, "DELETE", `${W}/members/${writer.id}`);
r = await call(sam, "GET", `/api/invites/${theirs}`);
expect(r.status === 404, `removed, it is gone (${r.status})`);

// --- a role taken away while its last act is on the way ------------------------------------------
// an admin deletes somebody else's message at the moment an owner makes them a member: the
// deletion goes through only if it was decided while they were still an admin
let wrongly = 0;
for (let i = 0; i < 10; i++) {
  const racer = await user(`racer${i}`);
  await call(racer, "POST", `/api/invites/${(await call(olga, "POST", `${W}/invites`, { role: "admin" })).body.token}/accept`);
  const target = (await call(olga, "POST", `${G}/messages`, { body: `not theirs to delete ${i}` })).body;
  const [demoted] = await Promise.all([
    call(olga, "POST", `${W}/members/role`, { username: racer.username, role: "member" }),
    call(racer, "DELETE", `${G}/messages/${target.id}`),
  ]);
  const after = await call(racer, "DELETE", `${G}/messages/${(await call(olga, "POST", `${G}/messages`, { body: `afterwards ${i}` })).body.id}`);
  if (demoted.status !== 200 || after.status !== 403) wrongly++;
}
expect(wrongly === 0, `ten times over, an admin demoted mid-request deletes nothing afterwards (${wrongly} wrong)`);
done();
