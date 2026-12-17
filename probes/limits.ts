// the attempt limits, checked against a running piazza started as anybody
// would start it, with RATE_LIMITS on:  bun probes/limits.ts http://localhost:3000
// every other probe runs with them off, so this is the only place a 429 is seen
const base = process.argv[2] ?? "http://localhost:3000";
const origin = new URL(base).origin;
const run = Date.now().toString(36);
const password = "correct horse battery staple";

type Client = { cookies: Map<string, string>; username: string };
const cookieHeader = (c: Client) => [...c.cookies].map(([k, v]) => `${k}=${v}`).join("; ");

async function call(c: Client, method: string, path: string, body?: unknown, from?: string) {
  const headers: Record<string, string> = { origin, cookie: cookieHeader(c) };
  // as a proxy borgo believes would say it: the probe runs on this machine
  if (from) headers["x-forwarded-for"] = from;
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
  return { status: res.status, retryAfter: res.headers.get("retry-after"), body: parsed };
}

const failures: string[] = [];
const expect = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
};

// how many of the same request are answered before the first 429
async function until429(send: () => Promise<{ status: number; retryAfter: string | null }>, most: number) {
  for (let n = 0; n < most; n++) {
    const r = await send();
    if (r.status === 429) return { passed: n, retryAfter: Number(r.retryAfter) };
  }
  return { passed: most, retryAfter: 0 };
}

const ada: Client = { cookies: new Map(), username: `limits${run}` };
await call(ada, "GET", "/login");
const made = await call(ada, "POST", "/api/signup", { email: `${ada.username}@example.test`, username: ada.username, displayName: "ada", password });
if (made.status !== 201) throw new Error(`signup: ${made.status}: is this a fresh boot with SIGNUPS open?`);
const slug = `lim-${run}`;
await call(ada, "POST", "/api/workspaces", { slug, name: "Limits" });
const general = (await call(ada, "GET", `/api/w/${slug}`)).body.channels.find((c: any) => c.slug === "general").id;
const room = `/api/w/${slug}/channels/${general}`;

// --- a stolen session does not guess the password at its leisure --------------------------------
let got = await until429(() => call(ada, "POST", "/api/profile/password", { current: "not the password", next: "another long password" }), 40);
expect(got.passed === 10 && got.retryAfter > 0, `ten guesses at the current password, then a wait (${got.passed} answered, retry after ${got.retryAfter}s)`);
const right = await call(ada, "POST", "/api/profile/password", { current: password, next: "another long password" });
expect(right.status === 429, `the right one waits too: the limit counts attempts, not failures (${right.status})`);
expect((await call(ada, "GET", "/api/profile")).status === 200, "and the session is still the account's");

// --- what a page sends by itself has room, and a script does not -------------------------------
got = await until429(() => call(ada, "POST", `${room}/typing`), 80);
expect(got.passed === 40, `forty "is writing" a minute (${got.passed})`);
got = await until429(() => call(ada, "POST", `/api/w/${slug}/presence`), 80);
// forty since 0.8: a page also beats when it is looked at, put away, and come back to
expect(got.passed === 40, `forty heartbeats a minute (${got.passed})`);
const said = (await call(ada, "POST", `${room}/messages`, { body: "one line" })).body;
got = await until429(() => call(ada, "PATCH", `${room}/messages/${said.id}`, { body: "one line, again" }), 60);
expect(got.passed === 30, `thirty edits a minute (${got.passed})`);
expect((await call(ada, "GET", `${room}/messages`)).status === 200, "reading is not counted with them");

// --- signing in, by ip address ------------------------------------------------------------------
// since 0.8 the failed sign-ins are counted in the database, and a restart
// forgives nobody: what the probes before this boot spent from this address
// is still counted until its minute is over. The minute is let pass
await Bun.sleep(61_000);
const guesser: Client = { cookies: new Map(), username: "guesser" };
await call(guesser, "GET", "/login");
got = await until429(() => call(guesser, "POST", "/api/login", { username: ada.username, password: "a wrong guess" }), 40);
expect(got.passed === 10 && got.retryAfter > 0, `ten tries a minute at signing in, from one ip address (${got.passed})`);

// --- signing in, by account, from every address together (0.9) ------------------------------
// a guesser with many addresses - or a forged X-Forwarded-For past a proxy
// that believes it - is stopped by the account's own count: twenty failed an
// hour, the ten above among them
let address = 0;
got = await until429(() => call(guesser, "POST", "/api/login", { username: ada.username, password: "a wrong guess" }, `198.51.100.${++address}`), 40);
expect(got.passed === 10 && got.retryAfter > 0, `twenty failed sign-ins an hour for one account, from every address together (${got.passed} after the ten)`);

console.log(failures.length ? `\n${failures.length} failed` : "\nall held");
process.exit(failures.length ? 1 : 0);
