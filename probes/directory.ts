// the identity provider deciding who is in, and SCIM, checked against a
// running piazza started with:
//   OIDC_ISSUER=http://127.0.0.1:5190 OIDC_CLIENT_ID=piazza OIDC_CLIENT_SECRET=s3cret
//   PUBLIC_URL=http://localhost:5100 SIGNUP_DOMAINS=example.test RATE_LIMITS=0
//   OIDC_GROUPS_CLAIM=groups SCIM=on BORGO_WS_ALLOW_NO_ORIGIN=1
//   bun probes/directory.ts http://localhost:5100
// The provider is probes/provider.ts, as for probes/sso.ts.
//
// From the side of whoever should be kept out: a member writing rules, an
// admin writing a rule that makes admins, a token of a person's own at the
// directory's routes, a cookie or a bot's token at SCIM, one workspace's SCIM
// token at another's people, a form posted at SCIM, and somebody the
// provider no longer puts in a group, who keeps nothing - not the workspace,
// not its socket.
import { base, browser, call, done, expect, run, settle, socket, user, workspace, type Client } from "./kit";
import { startProvider } from "./provider";

const provider = await startProvider();
const olga = await user("dirolga"); // owner
const ada = await user("dirada"); // admin
const marco = await user("dirmarco"); // member
const { W, general } = await workspace("dir", "Directory", olga, [
  [ada, "admin"],
  [marco, "member"],
]);
const other = await workspace("dirx", "Elsewhere", marco);

// --- who writes the rules ------------------------------------------------------
let r = await call(olga, "GET", `${W}/directory`);
expect(r.status === 200 && r.body.groupsClaim === "groups" && r.body.scim === true && r.body.scimUrl.endsWith("/api/scim/v2"), `the owner reads the directory (${r.status})`);
r = await call(marco, "GET", `${W}/directory`);
expect(r.status === 403, `a member does not (${r.status})`);
r = await call(marco, "PUT", `${W}/directory/rules`, { group: "eng", role: "member", rooms: [] });
expect(r.status === 403, `nor writes a rule (${r.status})`);
r = await call(ada, "PUT", `${W}/directory/rules`, { group: "leads", role: "admin", rooms: [] });
expect(r.status === 403 && r.body.field === "role", `an admin writes no rule that makes admins (${r.status})`);
r = await call(ada, "PUT", `${W}/directory/rules`, { group: "eng", role: "owner", rooms: [] });
expect(r.status === 400, `nor one that makes owners (${r.status})`);
r = await call(ada, "PUT", `${W}/directory/rules`, { group: "eng", role: "member", rooms: [general.id] });
expect(r.status === 200, `an admin writes a rule that makes members (${r.status})`);
r = await call(olga, "PUT", `${W}/directory/rules`, { group: "leads", role: "admin", rooms: [] });
expect(r.status === 200, `the owner one that makes admins (${r.status})`);
const rules = (await call(olga, "GET", `${W}/directory`)).body.rules as any[];
const leads = rules.find((x) => x.group === "leads");
r = await call(ada, "DELETE", `${W}/directory/rules/${leads.id}`);
expect(r.status === 403, `which an admin does not take away (${r.status})`);
r = await call(ada, "PUT", `${W}/directory/decides`, { decides: true });
expect(r.status === 403, `nor says the provider decides (${r.status})`);
r = await call(ada, "POST", `${W}/directory/tokens`);
expect(r.status === 403, `nor makes a SCIM token (${r.status})`);
// a token of a person's own opens none of it, the owner's included
const own = (await call(olga, "POST", `${W}/tokens`, { name: "probe", scopes: ["read", "write"], days: 7 })).body.secret as string;
for (const [method, path] of [["GET", `${W}/directory`], ["PUT", `${W}/directory/decides`], ["POST", `${W}/directory/tokens`], ["GET", "/api/scim/v2/Users"]] as const) {
  const res = await fetch(base + path, { method, headers: { authorization: `Bearer ${own}`, "content-type": "application/json" }, body: method === "GET" ? undefined : "{}" });
  expect(res.status === 403, `a token of the owner's own: ${method} ${path} (${res.status})`);
}

// --- somebody the provider puts in a group ---------------------------------------------
// a rule lets in only whom the workspace asked for: an invite waits for
// Nora's address. Somebody in the same group whom nobody invited is not
// pulled in (attack round A8)
r = await call(olga, "POST", `${W}/invites`, { role: "member", email: `nora.dir.${run}@example.test` });
expect(r.status === 201, `the owner invites Nora by her address (${r.status})`);
const stray = await browser();
await provider.walk(stray, { sub: `dir-${run}-stray`, email: `stray.dir.${run}@example.test`, email_verified: true, groups: ["eng", "leads"] });
r = await call(stray, "GET", W);
expect(r.status === 404, `somebody in the group of a rule whom the workspace never asked for is not let in (${r.status})`);
const nora = await browser();
let w = await provider.walk(nora, { sub: `dir-${run}-nora`, email: `nora.dir.${run}@example.test`, email_verified: true, name: "Nora", groups: ["eng"] });
r = await call(nora, "GET", W);
expect(w.end.location === "/app" && r.status === 200 && r.body.workspace.role === "member", `a new account in the group of a rule is in the workspace, a member (${r.status} ${r.body?.workspace?.role})`);
const noraID = (await call(nora, "GET", "/api/me")).body.userId;
w = await provider.walk(nora, { sub: `dir-${run}-nora`, email: `nora.dir.${run}@example.test`, email_verified: true, groups: ["eng", "LEADS"] });
r = await call(nora, "GET", W);
expect(r.body.workspace?.role === "admin", `in the group of a rule that makes admins, an admin (${r.body.workspace?.role})`);
r = await call(nora, "GET", `${other.W}`);
expect(r.status === 404, `and in no workspace whose rules do not name her group (${r.status})`);

// --- the owner says the provider decides ------------------------------------------
const kept = await browser();
await provider.walk(kept, { sub: `dir-${run}-kim`, email: `kim.dir.${run}@example.test`, email_verified: true, groups: ["sales"] });
r = await call(kept, "GET", W);
expect(r.status === 404, `somebody in no group of a rule is not let in (${r.status})`);
r = await call(olga, "GET", `${W}/directory/preview`);
expect(r.status === 200 && r.body.count === 0, `nobody the provider knows would be put away yet (${JSON.stringify(r.body)})`);
r = await call(olga, "PUT", `${W}/directory/decides`, { decides: true });
expect(r.status === 200, `the owner says the provider decides (${r.status})`);
const viewNow = (await call(olga, "GET", W)).body;
const held = socket(nora, `workspace:${viewNow.workspace.id}`);
expect(await Promise.race([held.opened, settle(3000).then(() => false)]), "Nora holds the workspace's socket");
// out of every group, at her next sign-in
await provider.walk(nora, { sub: `dir-${run}-nora`, email: `nora.dir.${run}@example.test`, email_verified: true, groups: [] });
r = await call(nora, "GET", W);
expect(r.status === 404, `in no group any more, she is put away at once (${r.status})`);
expect((await Promise.race([held.closed, settle(4000).then(() => 0)])) !== 0, "and the socket she held is cut");
r = await call(olga, "GET", `${W}/members/away`);
expect((r.body.people as any[]).some((p) => p.id === noraID && p.why === "directory"), "the admins see her away, put there by the directory");
// a provider that sends no groups says nothing, and puts nobody away
await provider.walk(nora, { sub: `dir-${run}-nora`, email: `nora.dir.${run}@example.test`, email_verified: true, groups: ["eng"] });
r = await call(nora, "GET", W);
expect(r.status === 200, `in the group again, she is brought back (${r.status})`);
await provider.walk(nora, { sub: `dir-${run}-nora`, email: `nora.dir.${run}@example.test`, email_verified: true });
r = await call(nora, "GET", W);
expect(r.status === 200, `a token with no groups claim leaves her where she is (${r.status})`);

// --- SCIM ----------------------------------------------------------------------
const made = await call(olga, "POST", `${W}/directory/tokens`);
expect(made.status === 201 && made.body.secret.startsWith("pzscim_"), `the owner makes a SCIM token (${made.status})`);
const scimToken = made.body.secret as string;
const otherToken = (await call(marco, "POST", `${other.W}/directory/tokens`)).body.secret as string;
const scim = async (method: string, path: string, body?: unknown, token = scimToken, type = "application/scim+json") => {
  const res = await fetch(`${base}/api/scim/v2${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": type }) },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: any = text;
  try {
    parsed = JSON.parse(text);
  } catch {}
  return { status: res.status, type: res.headers.get("content-type"), body: parsed };
};
let s = await scim("GET", "/ServiceProviderConfig");
expect(s.status === 200 && s.type === "application/scim+json" && s.body.patch.supported === true, `the provider reads what the server speaks (${s.status} ${s.type})`);
const ivy = `ivy.dir.${run}@example.test`;
s = await scim("POST", "/Users", { schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"], userName: ivy, name: { givenName: "Ivy", familyName: "Ng" }, emails: [{ primary: true, value: ivy, type: "work" }], active: true });
expect(s.status === 201 && s.body.id && s.body.active === true, `the provider makes somebody nobody had (${s.status})`);
const ivyID = s.body.id as string;
s = await scim("GET", `/Users?filter=${encodeURIComponent(`userName eq "${ivy}"`)}`);
expect(s.status === 200 && s.body.totalResults === 1, `and finds them (${s.body.totalResults})`);
// what one workspace's directory reaches of another: nothing
s = await scim("GET", `/Users/${ivyID}`, undefined, otherToken);
expect(s.status === 404, `another workspace's token reads nobody of this one (${s.status})`);
s = await scim("GET", `/Users?filter=${encodeURIComponent(`userName eq "${ivy}"`)}`, undefined, otherToken);
expect(s.status === 200 && s.body.totalResults === 0, "nor finds them");
// nor pulls in an account of this server that is not in it
s = await scim("POST", "/Users", { userName: `${olga.username}@example.test` }, otherToken);
expect(s.status === 409 && s.body.scimType === "uniqueness", `a workspace's directory does not pull in somebody of this server who is not in it (${s.status})`);
r = await call(olga, "GET", other.W);
expect(r.status === 404, `and Olga is not in the other workspace (${r.status})`);
// the doors that are not a SCIM token
for (const [what, token] of [["no token", ""], ["a bot's token", `pz_${"0".repeat(48)}`], ["a made-up one", `pzscim_${"a".repeat(64)}`], ["a person's own", own]] as const) {
  s = await scim("GET", "/Users", undefined, token);
  expect(s.status === 401 || s.status === 403, `${what} opens nothing of SCIM (${s.status})`);
}
const cookie = await call(olga, "GET", "/api/scim/v2/Users");
expect(cookie.status === 401, `nor does the owner's own cookie (${cookie.status})`);
s = await scim("POST", "/Users", `{"userName": "form.${run}@example.test"}`, scimToken, "text/plain");
expect(s.status === 400 || s.status === 403, `a body a form could send is not taken (${s.status})`);
// deactivated over SCIM: away, and every door shut
s = await scim("PATCH", `/Users/${ivyID}`, { schemas: ["urn:ietf:params:scim:api:messages:2.0:PatchOp"], Operations: [{ op: "Replace", path: "active", value: "False" }] });
expect(s.status === 200 && s.body.active === false, `the provider deactivates somebody (${s.status})`);
r = await call(olga, "GET", `${W}/members/away`);
expect((r.body.people as any[]).some((p) => p.username.startsWith("ivy") && p.why === "directory"), "who is then away from the workspace");
// the security log has what was done, and never a token
r = await call(olga, "GET", `${W}/security?kind=directory`);
const said = JSON.stringify(r.body);
expect(r.status === 200 && said.includes("directory.out") && said.includes("directory.token-created") && !said.includes(scimToken) && !said.includes("pzscim_"), "the security log says what the directory did, and holds no token");
// a token withdrawn opens nothing
const tokens = (await call(olga, "GET", `${W}/directory`)).body.tokens as any[];
r = await call(olga, "DELETE", `${W}/directory/tokens/${tokens[0].id}`);
s = await scim("GET", "/Users");
expect(r.status === 200 && s.status === 401, `a withdrawn token opens nothing (${s.status})`);

provider.stop();
done();
