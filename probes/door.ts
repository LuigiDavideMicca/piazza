// SIGNUPS=invite: one link lets one account in. Checked against a running
// piazza, in two boots, because nobody signs up on an invite-only server to
// write the first invite:
//   bun probes/door.ts http://localhost:3000 prepare   (SIGNUPS=open)
//   bun probes/door.ts http://localhost:3000           (SIGNUPS=invite RATE_LIMITS=0)
import { tmpdir } from "node:os";
import { join } from "node:path";

const base = process.argv[2] ?? "http://localhost:3000";
const origin = new URL(base).origin;
const run = Date.now().toString(36);
const password = "correct horse battery staple";
const kept = join(tmpdir(), "piazza-door-probe.json");

type Client = { cookies: Map<string, string>; id: number; username: string };
const cookieHeader = (c: Client) => [...c.cookies].map(([k, v]) => `${k}=${v}`).join("; ");

async function call(c: Client, method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { origin, cookie: cookieHeader(c) };
  const csrf = c.cookies.get("borgo_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
  for (const line of res.headers.getSetCookie()) {
    const [pair] = line.split(";");
    const at = pair.indexOf("=");
    c.cookies.set(pair.slice(0, at), pair.slice(at + 1));
  }
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {}
  return { status: res.status, body: parsed };
}

async function visitor(name: string): Promise<Client> {
  const c: Client = { cookies: new Map(), id: 0, username: `${name}${run}` };
  await call(c, "GET", "/login");
  return c;
}

const signup = async (c: Client, invite?: string) => {
  const res = await call(c, "POST", "/api/signup", {
    email: `${c.username}@example.test`,
    username: c.username,
    displayName: c.username,
    password,
    invite,
  });
  if (res.status === 201) c.id = res.body.userId;
  return res;
};

if (process.argv[3] === "prepare") {
  const host = await visitor("host");
  const made = await signup(host);
  if (made.status !== 201) throw new Error(`prepare: signup ${made.status}: is the app running with SIGNUPS=open?`);
  const slug = `door-${run}`;
  await call(host, "POST", "/api/workspaces", { slug, name: "The Door" });
  await Bun.write(kept, JSON.stringify({ username: host.username, slug }));
  console.log(`prepared: ${host.username} holds ${slug}`);
  process.exit(0);
}

const failures: string[] = [];
const expect = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
};

const { username, slug } = await Bun.file(kept).json();
const host = await visitor("host");
host.username = username;
const signedIn = await call(host, "POST", "/api/login", { username, password });
if (signedIn.status !== 200) throw new Error(`the prepared account does not sign in (${signedIn.status}): run the prepare step first`);
const W = `/api/w/${slug}`;
const invite = async () => (await call(host, "POST", `${W}/invites`, { role: "member" })).body.token as string;
const members = async () => (await call(host, "GET", W)).body.members.length as number;

// --- no link, no account -----------------------------------------------------------
let r = await signup(await visitor("nolink"));
expect(r.status === 403, `without an invite nobody signs up (${r.status})`);
r = await signup(await visitor("blank"), "");
expect(r.status === 403, `nor with an empty one (${r.status})`);
r = await signup(await visitor("guess"), "0".repeat(48));
expect(r.status === 403, `nor with one nobody wrote (${r.status})`);
const revoked = await invite();
await call(host, "DELETE", `${W}/invites/${revoked}`);
r = await signup(await visitor("revoked"), revoked);
expect(r.status === 403, `nor with a revoked one (${r.status})`);

// --- one link, one account -----------------------------------------------------------
const link = await invite();
const ada = await visitor("ada");
r = await signup(ada, link);
expect(r.status === 201, `the holder of an invite signs up (${r.status})`);
const second = await visitor("second");
r = await signup(second, link);
expect(r.status === 403, `a second account does not start from the same link (${r.status})`);
r = await signup(await visitor("upper"), link.toUpperCase());
expect(r.status === 403, `nor from the same link in capitals (${r.status})`);
r = await call(await visitor("reader"), "GET", `/api/invites/${link}`);
expect(r.status === 404, `to anybody else the link reads as used (${r.status})`);
r = await call(host, "POST", `/api/invites/${link}/accept`);
expect(r.status === 404, `somebody already inside does not spend it either (${r.status})`);
r = await call(ada, "GET", `/api/invites/${link}`);
expect(r.status === 200 && r.body.slug === slug, `the account it let in still reads it (${r.status})`);
const before = await members();
r = await call(ada, "POST", `/api/invites/${link}/accept`);
expect(r.status === 200 && (await members()) === before + 1, `and walks in through it (${r.status})`);
r = await call(ada, "POST", `/api/invites/${link}/accept`);
expect(r.status === 404, `once (${r.status})`);

// --- the link goes with the account it let in -------------------------------------------
const brief = await invite();
const passing = await visitor("passing");
r = await signup(passing, brief);
expect(r.status === 201, `an account starts from a link (${r.status})`);
r = await call(passing, "POST", "/api/profile/delete", { password });
expect(r.status === 200, `and is deleted (${r.status})`);
r = await signup(await visitor("heir"), brief);
expect(r.status === 403, `its link lets nobody else in (${r.status})`);
r = await call(await visitor("peek"), "GET", `/api/invites/${brief}`);
expect(r.status === 404, `and reads as gone (${r.status})`);

// --- a refused form does not burn the link ----------------------------------------------
const spare = await invite();
const clash = await visitor("clash");
clash.username = ada.username;
r = await signup(clash, spare);
expect(r.status === 409, `a taken username is refused (${r.status})`);
const late = await visitor("late");
r = await signup(late, spare);
expect(r.status === 201, `and the link still lets the next person in (${r.status})`);

// --- twelve people, one link, at once ---------------------------------------------------
// several rounds: the first finds the hashes cold and the signups arrive one by one
let orderly = 0;
for (; orderly < 5; orderly++) {
  const raced = await invite();
  const crowd = await Promise.all(Array.from({ length: 12 }, (_, i) => visitor(`crowd${orderly}x${i}x`)));
  const answers = await Promise.all(crowd.map((c) => signup(c, raced)));
  const inside = answers.filter((a) => a.status === 201).length;
  const refused = answers.filter((a) => a.status === 403 || a.status === 503).length;
  if (inside !== 1 || refused !== 11) break;
}
expect(orderly === 5, `five times over, twelve people race one link and exactly one gets an account (${orderly} held)`);

console.log(failures.length ? `\n${failures.length} failed` : "\nall held");
process.exit(failures.length ? 1 : 0);
