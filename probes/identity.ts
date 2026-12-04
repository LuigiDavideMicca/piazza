// signup refusals and the page guard, checked against a running piazza:
//   bun probes/identity.ts http://localhost:5100
const base = process.argv[2] ?? "http://localhost:3000";
const origin = new URL(base).origin;
const run = Date.now().toString(36);

type Client = { cookies: Map<string, string> };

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
  let parsed: any = text;
  try {
    parsed = JSON.parse(text);
  } catch {}
  return { status: res.status, location: res.headers.get("location"), body: parsed };
}

const failures: string[] = [];
const expect = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
};

async function fresh() {
  const c: Client = { cookies: new Map() };
  await call(c, "GET", "/login"); // a rendered page mints the csrf cookie; the landing is served from the shared cache and mints none
  return c;
}

const form = (name: string, extra: Record<string, string> = {}) => ({
  email: `${name}${run}@example.test`,
  username: `${name}${run}`,
  displayName: name,
  password: "correct horse battery staple",
  ...extra,
});

const anon = await fresh();
let r = await call(anon, "POST", "/api/signup", form("ada", { email: "not-an-email" }));
expect(r.status === 400 && r.body?.field === "email", `a bad email is a 400 naming the field (${r.status} ${JSON.stringify(r.body)})`);
r = await call(anon, "POST", "/api/signup", form("ada", { password: "short" }));
expect(r.status === 400 && r.body?.field === "password", `a short password is a 400 naming the field (${r.status})`);

const ada = await fresh();
r = await call(ada, "POST", "/api/signup", form("ada"));
expect(r.status === 201, `a good form signs up (${r.status})`);
const again = await fresh();
r = await call(again, "POST", "/api/signup", form("bob", { email: `ada${run}@example.test` }));
expect(r.status === 409 && r.body?.field === "email", `an email already registered is a 409 naming the email (${r.status} ${JSON.stringify(r.body)})`);

r = await call(anon, "GET", "/app");
expect(r.status === 303 && (r.location ?? "").startsWith("/login"), `/app signed out goes to /login (${r.status} ${r.location})`);
r = await call(ada, "GET", "/app");
expect(r.status === 200, `/app signed in renders (${r.status})`);

const slug = `ws-${run}`;
r = await call(ada, "POST", "/api/workspaces", { slug, name: "probe" });
expect(r.status === 201, `ada creates a workspace (${r.status})`);
r = await call(ada, "GET", `/w/${slug}`);
expect(r.status === 303 && (r.location ?? "").startsWith(`/w/${slug}/c/`), `a workspace's address leads a member to its first room (${r.status} ${r.location})`);
r = await call(ada, "GET", r.location ?? "/");
expect(r.status === 200, `and the room renders (${r.status})`);

const bob = await fresh();
r = await call(bob, "POST", "/api/signup", form("bob"));
r = await call(bob, "GET", `/w/${slug}`);
expect(r.status === 303 && r.location === "/app", `a stranger is sent to /app (${r.status} ${r.location})`);
r = await call(bob, "GET", `/w/${slug}?__borgo=props`);
expect(r.body?.redirect === "/app", `the props door is guarded too (${JSON.stringify(r.body).slice(0, 80)})`);

// F9: a session issued by the api carries no csrf cookie, and a form-shaped
// post riding that session is what a cross-site form would send: refused
const apiOnly: Client = { cookies: new Map() };
await call(apiOnly, "POST", "/api/signup", form("cara"));
const forged = await fetch(base + "/api/workspaces", {
  method: "POST",
  headers: { cookie: cookieHeader(apiOnly), "content-type": "application/x-www-form-urlencoded", origin },
  body: "slug=forged-" + run + "&name=forged",
  redirect: "manual",
});
expect(!apiOnly.cookies.has("borgo_csrf") && forged.status === 403, `a form post on an api-issued session is refused (${forged.status})`);

console.log(failures.length ? `\n${failures.length} failed` : "\nall held");
process.exit(failures.length ? 1 : 0);
