import type { APIRequestContext, Browser, BrowserContext, Page } from "@playwright/test";

export const run = Date.now().toString(36);
// where the app under test answers: playwright.config.ts starts it there
export const BASE = `http://localhost:${Number(process.env.E2E_PORT ?? 5100)}`;
let made = 0;

export type Person = { context: BrowserContext; page: Page; id: number; username: string; name: string };

// the api as this person's browser calls it: same cookies, with the token
// the double-submit check asks for
export async function api(person: Pick<Person, "context">, method: "GET" | "POST" | "PATCH" | "DELETE", path: string, data?: unknown) {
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
