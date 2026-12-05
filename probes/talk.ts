// what 0.4 added to talking, checked against a running piazza:
//   bun probes/talk.ts http://localhost:5100
import { call, done, expect, user, workspace } from "./kit";

const olga = await user("olga");
const marco = await user("marco");
const nina = await user("nina");
const piero = await user("piero");
const gina = await user("gina");
const sam = await user("sam"); // never joins
const { W } = await workspace("tk", "Talk", olga, [[marco, "member"], [nina, "member"], [piero, "member"], [gina, "guest"]]);

// --- a conversation of several ----------------------------------------------
let r = await call(olga, "POST", `${W}/dms`, { userId: 0, userIds: [marco.id, nina.id] });
expect(r.status === 200 && r.body.kind === "dm" && r.body.group === true && r.body.peerName === "marco, nina" && r.body.peerId === 0, `three people open one conversation, named by the others (${r.status} ${r.body.peerName})`);
const trio = r.body.id;
r = await call(nina, "POST", `${W}/dms`, { userId: marco.id, userIds: [olga.id, marco.id, nina.id] });
expect(r.status === 200 && r.body.id === trio && r.body.peerName === "marco, olga", `the same people, in any order and said twice, find the same one (${r.body.id} vs ${trio})`);
r = await call(olga, "POST", `${W}/dms`, { userId: marco.id });
expect(r.status === 200 && r.body.id !== trio && r.body.group === false && r.body.peerId === marco.id, `two of them alone are another conversation (${r.status})`);
r = await call(marco, "POST", `${W}/channels/${trio}/messages`, { body: "all three of us" });
expect(r.status === 201, `one of the three writes in it (${r.status})`);
r = await call(piero, "GET", `${W}/channels/${trio}/messages`);
expect(r.status === 404, `a member who is not one of them cannot read it (${r.status})`);
r = await call(nina, "GET", W);
const seen = (r.body.channels as any[]).find((c) => c.id === trio);
expect(seen?.group === true && seen.peerName === "marco, olga" && seen.unread === 1, `it is listed for each of them under the others' names, with what is unread (${seen?.peerName} ${seen?.unread})`);
r = await call(nina, "GET", `${W}/channels/${trio}`);
expect(r.status === 200 && r.body.channel.group === true && r.body.channel.peerName === "marco, olga" && r.body.members.length === 3, `and opened, it says the same (${r.body.channel?.peerName})`);
r = await call(olga, "POST", `${W}/dms`, { userId: 0, userIds: [marco.id, sam.id] });
expect(r.status === 404, `nobody outside the workspace is written to (${r.status})`);
r = await call(olga, "POST", `${W}/dms`, { userId: 0, userIds: [olga.id] });
expect(r.status === 400, `a conversation with oneself is none (${r.status})`);
r = await call(olga, "POST", `${W}/dms`, { userId: 0, userIds: Array.from({ length: 9 }, (_, i) => 900000 + i) });
expect(r.status === 400 && r.body.field === "userIds", `nine others is one too many (${r.status})`);
r = await call(gina, "POST", `${W}/dms`, { userId: 0, userIds: [marco.id, nina.id] });
expect(r.status === 403, `a guest opens none (${r.status})`);

done();
