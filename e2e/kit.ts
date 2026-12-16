import { test as base, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { crc32, deflateSync } from "node:zlib";

// The test of the desk specs. One browser serves a whole run, and a test
// opens a context in it for each person (person(), browser.newContext()):
// nothing closed them, so every page of every earlier test stayed open to
// the end of the run - drawing its sky, holding its socket, beating every
// twenty seconds. By the last files there were about a hundred, and a click
// waited seconds for a frame: commands, keys, sections and talk ran out of
// their 45 seconds now and then, more often on a busy machine. Each test
// now closes what it opened, passed or not.
export const test = base.extend<{ closesWhatItOpened: void }>({
  closesWhatItOpened: [
    async ({ browser }, use) => {
      await use();
      await Promise.all(browser.contexts().map((context) => context.close().catch(() => {})));
    },
    { auto: true },
  ],
});

export const run = Date.now().toString(36);
// where the app under test answers: playwright.config.ts starts it there
export const BASE = `http://localhost:${Number(process.env.E2E_PORT ?? 5100)}`;
let made = 0;

export type Person = { context: BrowserContext; page: Page; id: number; username: string; name: string };

// the api as this person's browser calls it: same cookies, with the token
// the double-submit check asks for
export async function api(person: Pick<Person, "context">, method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", path: string, data?: unknown) {
  const request: APIRequestContext = person.context.request;
  const base = BASE;
  const csrf = (await person.context.cookies(base)).find((c) => c.name === "borgo_csrf")?.value ?? "";
  const res = await request.fetch(base + path, {
    method,
    headers: { origin: base, "x-csrf-token": csrf, ...(data === undefined ? {} : { "content-type": "application/json" }) },
    data: data === undefined ? undefined : JSON.stringify(data),
  });
  const text = await res.text();
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {}
  if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${text.slice(0, 200)}`);
  return body;
}

// somebody new, signed in, in a browser of their own
export async function person(browser: Browser, name: string): Promise<Person> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/login"); // a rendered page mints the csrf cookie
  const username = `${name}${run}${(made += 1)}`;
  const signed = await api({ context }, "POST", "/api/signup", {
    email: `${username}@example.test`,
    username,
    displayName: name,
    password: "correct horse battery staple",
  });
  return { context, page, id: signed.userId, username, name };
}

export async function workspace(prefix: string, title: string, owner: Person, others: Array<[Person, "admin" | "member" | "guest"]> = []) {
  const slug = `${prefix}-${run}`;
  const W = `/api/w/${slug}`;
  await api(owner, "POST", "/api/workspaces", { slug, name: title });
  for (const [who, role] of others) {
    const { token } = await api(owner, "POST", `${W}/invites`, { role });
    await api(who, "POST", `/api/invites/${token}/accept`);
  }
  const view = await api(owner, "GET", W);
  const general = (view.channels as Array<{ id: number; slug: string }>).find((c) => c.slug === "general")!;
  return { slug, W, general, room: `/w/${slug}/c/${general.id}` };
}

// the instance admin playwright.config.ts names: made the first time, signed
// in as after that, in a browser of its own
export const ADMIN = "e2eadmin";
export async function instanceAdmin(browser: Browser, options: Parameters<Browser["newContext"]>[0] = {}): Promise<Person> {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  await page.goto("/login");
  const password = "correct horse battery staple";
  const signed =
    (await api({ context }, "POST", "/api/signup", { email: `${ADMIN}@example.test`, username: ADMIN, displayName: "Admin", password }).catch(() => null)) ??
    (await api({ context }, "POST", "/api/login", { username: ADMIN, password }));
  return { context, page, id: signed.userId, username: ADMIN, name: "Admin" };
}

// a png of w x h, red on its left half and blue on its right, made here
// byte by byte: a picture to upload without a file on the disk
export function png(w: number, h: number): Buffer {
  const chunk = (kind: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(kind, 4, "latin1");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) rows.set(x < w / 2 ? [200, 60, 40] : [40, 80, 190], y * (1 + w * 3) + 1 + x * 3);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

// a file sent up as the composer sends it, and the attachment it became
export async function uploadFile(person: Pick<Person, "context">, path: string, name: string, mimeType: string, buffer: Buffer) {
  const csrf = (await person.context.cookies(BASE)).find((c) => c.name === "borgo_csrf")?.value ?? "";
  const res = await person.context.request.post(BASE + path, {
    headers: { origin: BASE, "x-csrf-token": csrf },
    multipart: { file: { name, mimeType, buffer } },
  });
  if (!res.ok()) throw new Error(`upload ${name}: ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}
