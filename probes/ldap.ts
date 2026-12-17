// signing in with the name and password of an LDAP directory, checked against
// a running piazza and the OpenLDAP of probes/ldap/up.sh (its people are in
// probes/ldap/seed.ldif):
//   LDAP_URL=ldaps://127.0.0.1:6636 LDAP_CA_FILE=<what up.sh printed>
//   LDAP_BIND_DN=cn=admin,dc=example,dc=test LDAP_BIND_PASSWORD=admin-secret-1
//   LDAP_USER_BASE=ou=people,dc=example,dc=test LDAP_GROUP_ATTRIBUTE=memberOf
//   SIGNUP_DOMAINS=example.test RATE_LIMITS=0
//   bun probes/ldap.ts http://localhost:3000
// Each run needs a fresh database or the people of the directory already have
// their accounts: the probe accepts either.
import { browser, call, done, expect, run } from "./kit";

let r = await call(await browser(), "GET", "/api/instance");
expect(typeof r.body.ldap === "string" && r.body.ldap.length > 0, `the server says it signs people in with the directory (${r.body.ldap})`);

const page = await fetch(new URL("/login", process.argv[2] ?? "http://localhost:3000")).then((res) => res.text());
expect(page.includes('name="door" value="ldap"'), "the sign-in page asks for the directory's name and password");

const signIn = async (username: string, password: string, next = "/app") => {
  const c = await browser();
  const res = await call(c, "POST", "/api/login/ldap", { username, password, next });
  return { c, res };
};

// --- ada, with the directory's password --------------------------------------------
let { c, res } = await signIn("ada", "ada-secret-1", "/w/somewhere");
expect(res.status === 200 && res.body.next === "/w/somewhere" && res.body.held === false && c.cookies.has("borgo_session"), `the directory's password signs in (${res.status} ${JSON.stringify(res.body)})`);
r = await call(c, "GET", "/api/profile");
expect(r.status === 200 && r.body.email === "ada@example.test" && r.body.displayName === "Ada Lovelace" && r.body.emailVerified === true, `as the account of the directory's address and name (${r.body.username})`);
const adaId = r.body.userId;
r = await call(c, "GET", "/api/profile/sessions");
expect(r.status === 200 && r.body.sessions.length >= 1, "its browser is listed like any other");
({ c, res } = await signIn("ADA", "ada-secret-1"));
r = await call(c, "GET", "/api/me");
expect(res.status === 200 && r.body.userId === adaId, "the same person again is the same account, however the name is typed");

// --- what signs nobody in ---------------------------------------------------------
for (const [what, name, password, status] of [
  ["a wrong password", "ada", "not-the-password", 401],
  ["no password: LDAP would read it as anonymous, and say yes", "ada", "", 401],
  ["a star for a name", "*", "ada-secret-1", 401],
  ["a name that would widen the filter", "ada)(uid=*", "ada-secret-1", 401],
  ["a filter written into the name", "*)(|(uid=*", "ada-secret-1", 401],
  ["a name the directory does not know", `nobody${run}`, "x", 401],
  ["somebody the directory keeps no address for", "nomail", "nomail-secret-1", 403],
  ["an address at a domain this server does not take", "elsewhere", "elsewhere-secret-1", 403],
] as const) {
  const out = await signIn(name, password);
  expect(out.res.status === status && !out.c.cookies.has("borgo_session"), `${what} signs nobody in (${out.res.status} ${out.res.body?.error ?? ""})`);
}
r = await call(await browser(), "POST", "/api/login/ldap", { username: "bo", password: "bo-secret-1".repeat(200) });
expect(r.status === 401, `a password longer than any is refused before the directory is asked (${r.status})`);

// --- a token never signs in this way ------------------------------------------------
r = await call(await browser(), "POST", "/api/login/ldap", { username: "bo", password: "bo-secret-1" }, { authorization: "Bearer pz_" + "0".repeat(48) });
expect(r.status === 401 || r.status === 403, `a request with a token is not a sign-in (${r.status})`);

// --- bo, and his groups ---------------------------------------------------------------
({ c, res } = await signIn("bo", "bo-secret-1"));
expect(res.status === 200 && c.cookies.has("borgo_session"), `another person of the directory (${res.status})`);
r = await call(c, "GET", "/api/profile/export");
const groups = JSON.stringify(r.body?.directory?.providerGroups ?? null);
expect(r.status === 200 && groups === '["staff"]', `the groups the directory said are kept, and the person's own export holds them (${groups})`);

done();
