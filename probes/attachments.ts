// attachments on borgo.Uploads, checked against a running piazza:
//   bun probes/attachments.ts http://localhost:5100
const base = process.argv[2] ?? "http://localhost:3000";
const origin = new URL(base).origin;
const run = Date.now().toString(36);

type Client = { cookies: Map<string, string> };
const cookieHeader = (c: Client) => [...c.cookies].map(([k, v]) => `${k}=${v}`).join("; ");

async function call(c: Client, method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { origin, cookie: cookieHeader(c) };
  const csrf = c.cookies.get("borgo_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(base + path, { method, headers, body: payload, redirect: "manual" });
  for (const line of res.headers.getSetCookie()) {
    const [pair] = line.split(";");
    const at = pair.indexOf("=");
    c.cookies.set(pair.slice(0, at), pair.slice(at + 1));
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  let parsed: any = null;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {}
  return { status: res.status, headers: res.headers, bytes, body: parsed };
}

const failures: string[] = [];
const expect = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
};

async function user(name: string) {
  const c: Client = { cookies: new Map() };
  await call(c, "GET", "/login"); // a rendered page mints the csrf cookie; the landing is served from the shared cache and mints none
  const username = `${name}${run}`;
  await call(c, "POST", "/api/signup", { email: `${username}@example.test`, username, displayName: name, password: "correct horse battery staple" });
  return c;
}

const owner = await user("owner");
const stranger = await user("stranger");
const slug = `att-${run}`;
await call(owner, "POST", "/api/workspaces", { slug, name: "probe" });
const channel = await call(owner, "POST", `/api/w/${slug}/channels`, { slug: "files", name: "files", kind: "private" });
const path = `/api/w/${slug}/channels/${channel.body.id}/attachments`;

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
let form = new FormData();
form.append("file", new File([png], "../../shot.png", { type: "text/html" }));
const up = await call(owner, "POST", path, form);
expect(up.status === 201 && up.body?.mime === "image/png", `a png is stored as what it is, not what it claimed (${up.status} ${up.body?.mime})`);
expect(up.body?.filename === "shot.png", `the client's path is not kept (${up.body?.filename})`);

let got = await call(owner, "GET", up.body.url);
expect(got.status === 200 && got.bytes.length === png.length, `the owner downloads it (${got.status} ${got.bytes.length} bytes)`);
expect(got.headers.get("x-content-type-options") === "nosniff", "nosniff on the download");
expect((got.headers.get("content-disposition") ?? "").startsWith("inline"), `an image shows inline (${got.headers.get("content-disposition")})`);

got = await call(stranger, "GET", up.body.url);
expect(got.status === 404, `a stranger gets a 404 (${got.status})`);

form = new FormData();
form.append("file", new File(["<script>alert(1)</script>"], "page.html", { type: "image/png" }));
const html = await call(owner, "POST", path, form);
got = await call(owner, "GET", html.body.url);
expect((got.headers.get("content-disposition") ?? "").startsWith("attachment"), `html is a download, never a page (${got.headers.get("content-disposition")})`);

form = new FormData();
form.append("file", new File([], ""));
const empty = await call(owner, "POST", path, form);
expect(empty.status === 400 && empty.body?.field === "file", `an empty file field is a 400 naming it (${empty.status} ${JSON.stringify(empty.body)})`);

console.log(failures.length ? `\n${failures.length} failed` : "\nall held");
process.exit(failures.length ? 1 : 0);
