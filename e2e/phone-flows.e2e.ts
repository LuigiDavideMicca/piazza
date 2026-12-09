// piazza's key flows on the release check's phone, by a finger: sign in,
// rooms, sending, the voice message, search, slash commands, sections,
// drafts, statistics, the notifications of the settings - in WebKit, with
// the iPhone 16 Pro's profile (e2e/iphone.ts). The voice message is recorded
// in Chromium with the same profile, because the WebKit that runs on a desk
// has no microphone to fake, and heard in WebKit. And every page is checked
// for sideways scrolling at each width a phone has, at every scroll position
// of the page and of its scrolling parts.
import { chromium, expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { ADMIN, BASE, api, run, type Person } from "./kit";
import { FINGER, IPHONE, PASSWORD, WIDTHS, fingerSized, launchPhone, sidewaysEverywhere, signIn } from "./iphone";

let browser: Browser;
test.beforeAll(async () => {
  browser = await launchPhone();
});
test.afterAll(async () => {
  await browser?.close();
});

let made = 0;
// an account, made and signed out again: the test signs in through the door
async function account(name: string, on: Browser = browser, width = IPHONE.viewport.width): Promise<Person> {
  const context: BrowserContext = await on.newContext({ ...IPHONE, viewport: { width, height: IPHONE.viewport.height }, baseURL: BASE, locale: "en-GB" });
  // a step that cannot be done says so in half a minute, not when the whole test runs out
  context.setDefaultTimeout(30_000);
  const page = await context.newPage();
  await page.goto("/login");
  const username = `${name.toLowerCase()}${run.slice(-5)}i${(made += 1)}`;
  const signed = await api({ context }, "POST", "/api/signup", { email: `${username}@example.test`, username, displayName: name, password: PASSWORD });
  await api({ context }, "POST", "/api/logout");
  return { context, page, id: signed.userId, username, name };
}

test("the key flows by a finger on an iPhone: sign in, rooms, sending, search, slash commands, sections, drafts, statistics, the voice message's button, the settings", async () => {
  test.setTimeout(480_000);
  const olga = await account("Olga");
  const marco = await account("Marco");
  const gina = await account("Gina");
  const page = olga.page;
  await signIn(page, olga);
  for (const p of [marco, gina]) await signIn(p.page, p);

  const slug = `iph-${run}`;
  const W = `/api/w/${slug}`;
  await api(olga, "POST", "/api/workspaces", { slug, name: "A workspace on a phone" });
  for (const p of [marco, gina]) {
    const { token } = await api(olga, "POST", `${W}/invites`, { role: "member" });
    await api(p, "POST", `/api/invites/${token}/accept`);
  }
  const clients = await api(olga, "POST", `${W}/channels`, { slug: "clients", name: "clients", kind: "public", topic: "" });

  // rooms: the list, and a room opened from it
  await page.goto(`/w/${slug}/rooms`);
  // the list of the page, not the drawer, which is off the screen until it is opened
  await page.locator(".stage").getByRole("link", { name: /clients/ }).first().tap();
  await expect(page).toHaveURL(new RegExp(`/w/${slug}/c/${clients.id}`));
  const field = page.locator(".room-foot").getByRole("textbox", { name: "Message" });

  // sending
  await field.tap();
  await field.fill("Written with a thumb");
  await page.locator(".room-foot").getByRole("button", { name: "Send", exact: true }).tap();
  await expect(page.locator(".message").filter({ hasText: "Written with a thumb" })).toBeVisible();

  // the voice message: its button is there, takes a finger, and opens the
  // recorder, which says so when the phone gives no microphone (this engine
  // has none; the recording itself is the next test's)
  const record = page.locator(".room-foot .composer").getByRole("button", { name: "Record a voice message" });
  if (await record.count()) {
    const mic = (await record.boundingBox())!;
    expect(Math.min(mic.width, mic.height), "the microphone takes a finger").toBeGreaterThanOrEqual(FINGER - 8);
    await sidewaysEverywhere(page, "the room, the microphone in its field");
  }

  // search: what was just said is found, from the field of the drawer
  await page.getByRole("button", { name: "Rooms and people" }).tap();
  const search = page.locator("nav.portico").getByRole("searchbox", { name: "Search messages" });
  await search.fill("thumb");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/search\?q=thumb/);
  await expect(page.locator("main")).toContainText("Written with a thumb");
  await sidewaysEverywhere(page, "a search that found a message");
  await page.goto(`/w/${slug}/c/${clients.id}`);

  // slash commands: the menu, narrowed, taken by a finger
  await field.fill("/shr");
  const menu = page.getByRole("listbox", { name: "Commands" });
  await expect(menu.getByRole("option")).toHaveCount(1);
  await menu.getByRole("option").first().tap();
  await field.fill(`${await field.inputValue()}fine by me`);
  await page.locator(".room-foot").getByRole("button", { name: "Send", exact: true }).tap();
  await expect(page.locator(".message").filter({ hasText: "¯\\_(ツ)_/¯" })).toBeVisible();

  // a file found by the words inside it
  const word = `ukulele${run}`;
  await page.locator('.composer input[type="file"]').setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from(`The ${word} plan for the year.`) });
  await expect(page.locator(".composer .pending")).toContainText("notes.txt");
  await page.locator(".room-foot").getByRole("button", { name: "Send", exact: true }).tap();
  await expect(page.locator(".message").last()).toContainText("notes.txt");
  await expect
    .poll(async () => {
      await page.goto(`/w/${slug}/search?q=${encodeURIComponent(word)}`);
      return page.locator(".found-files li").count();
    }, { timeout: 20_000 })
    .toBe(1);
  await expect(page.locator(".found-files .file-snippet mark")).toHaveText(word);
  await sidewaysEverywhere(page, "a search that found a file");

  // sections, made in the drawer and filled from the room's header picker
  await page.goto(`/w/${slug}/c/${clients.id}`);
  await page.getByRole("button", { name: "Rooms and people" }).tap();
  const drawer = page.locator("nav.portico");
  await drawer.getByRole("button", { name: "New section" }).tap();
  await drawer.getByLabel("Name of the new section").fill("Customers of a rather long name");
  await drawer.getByRole("button", { name: "Save" }).tap();
  await expect(drawer.locator("section.side-section")).toBeVisible();
  await sidewaysEverywhere(page, "the drawer with a section");
  await drawer.getByRole("button", { name: "Close" }).first().tap();
  const pick = page.getByLabel("The section of your sidebar clients is in");
  await pick.selectOption({ label: "Customers of a rather long name" });
  await page.getByRole("button", { name: "Rooms and people" }).tap();
  await expect(drawer.locator("section.side-section a.row")).toContainText("clients");
  await drawer.getByRole("button", { name: "Close" }).first().tap();

  // drafts: half written, the page closed, and found again - here and on the server
  await field.fill("half a thought, on the phone");
  await expect.poll(async () => (await api(olga, "GET", `${W}/channels/${clients.id}/draft`)).body).toBe("half a thought, on the phone");
  await page.reload();
  await expect(field).toHaveValue("half a thought, on the phone");
  await field.fill("");
  await expect.poll(async () => (await api(olga, "GET", `${W}/channels/${clients.id}/draft`)).body).toBe("");

  // statistics, for the owner, with marco and gina writing too
  for (const p of [marco, gina]) await api(p, "POST", `${W}/channels/${clients.id}/messages`, { body: `from ${p.name}` });
  await page.goto(`/w/${slug}/statistics`);
  await expect(page.getByRole("heading", { name: "Statistics", level: 1 })).toBeVisible();
  // a workspace is counted within the hour: one made a moment ago says so,
  // and one that was counted opens its numbers as a table
  const numbers = page.getByText("The same numbers as a table");
  if (await numbers.count()) {
    await numbers.tap();
    await expect(page.locator(".stats-table table").first()).toBeVisible();
  } else await expect(page.getByText(/Nothing counted in this range yet/)).toBeVisible();
  await sidewaysEverywhere(page, "the statistics");

  // the settings: what a notification says and the sound, each a finger wide
  await page.goto("/settings");
  const says = page.getByLabel("What a notification says");
  await says.scrollIntoViewIfNeeded();
  await expect(says).toHaveValue("full");
  await expect(page.getByRole("switch", { name: "A sound for a message" })).toHaveAttribute("aria-checked", "false");
  await fingerSized(page.locator(".settings-block").filter({ has: says }), "the notifications of the settings");
  await sidewaysEverywhere(page, "the settings");

  // signing out forgets what this browser kept of drafts
  await field.page().goto(`/w/${slug}/c/${clients.id}`);
  await field.fill("left behind");
  await page.waitForTimeout(1200);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("piazza-draft-")).length)).toBeGreaterThan(0);
  await page.goto("/settings");
  await page.getByRole("button", { name: "log out" }).first().tap();
  await page.waitForURL((u) => !u.pathname.startsWith("/settings"));
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("piazza-draft-")).length)).toBe(0);
  for (const p of [olga, marco, gina]) await p.context.close();
});

test("a voice message recorded and sent on a phone (Chromium with an iPhone's profile), and played in WebKit", async () => {
  test.setTimeout(120_000);
  const chrome = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
  try {
    const context = await chrome.newContext({ ...IPHONE, baseURL: BASE, locale: "en-GB", permissions: ["microphone"] });
    const page = await context.newPage();
    await page.goto("/login");
    const username = `vera${run.slice(-5)}i${(made += 1)}`;
    await api({ context }, "POST", "/api/signup", { email: `${username}@example.test`, username, displayName: "Vera", password: PASSWORD });
    const slug = `iphv-${run}`;
    const W = `/api/w/${slug}`;
    await api({ context }, "POST", "/api/workspaces", { slug, name: "Voices" });
    const listener = await account("Leo");
    const { token } = await api({ context }, "POST", `${W}/invites`, { role: "member" });
    await signIn(listener.page, listener);
    await api(listener, "POST", `/api/invites/${token}/accept`);
    const general = ((await api({ context }, "GET", W)).channels as Array<{ id: number; slug: string }>).find((c) => c.slug === "general")!;
    await page.goto(`/w/${slug}/c/${general.id}`);
    const composer = page.locator(".room-foot .composer");
    await composer.getByRole("button", { name: "Record a voice message" }).tap();
    await expect(composer.getByRole("button", { name: "Stop and send the voice message" })).toBeEnabled();
    await page.waitForTimeout(2500);
    await composer.getByRole("button", { name: "Stop and send the voice message" }).tap();
    await expect(page.locator(".message .voice-player")).toBeVisible();
    await sidewaysEverywhere(page, "a room with a voice message (Chromium)");
    // heard on an iPhone's own engine
    await listener.page.goto(`/w/${slug}/c/${general.id}`);
    const heard = listener.page.locator(".message .voice-player");
    await expect(heard).toBeVisible();
    await expect(heard.locator(".voice-time")).toHaveText(/^0:0\d$/);
    await sidewaysEverywhere(listener.page, "a room with a voice message (WebKit)");
    await listener.context.close();
    await context.close();
  } finally {
    await chrome.close();
  }
});

// Every page is loaded once and looked at at each width a phone has: the
// narrowest Android, the release check's iPhone, the 16 Pro by Apple's
// figure, and the widest iPhone.
{
  test(`nothing scrolls sideways at ${WIDTHS.join(", ")} wide, on any page, at any scroll position`, async () => {
    test.setTimeout(900_000);
    const width = WIDTHS[0];
    const everyWidth = async (page: Page, what: string) => {
      for (const wide of WIDTHS) {
        await page.setViewportSize({ width: wide, height: IPHONE.viewport.height });
        await sidewaysEverywhere(page, `${what} at ${wide}`);
      }
      await page.setViewportSize({ width, height: IPHONE.viewport.height });
    };
    const owner = await account("Wanda", browser, width);
    const other = await account("Walt", browser, width);
    const third = await account("Wes", browser, width);
    const page = owner.page;
    await signIn(page, owner);
    const slug = `wide-${run}`;
    const W = `/api/w/${slug}`;
    await api(owner, "POST", "/api/workspaces", { slug, name: "A workspace with a name as long as a whole street, to fill a line" });
    for (const p of [other, third]) {
      await signIn(p.page, p);
      const { token } = await api(owner, "POST", `${W}/invites`, { role: "member" });
      await api(p, "POST", `/api/invites/${token}/accept`);
    }
    const view = await api(owner, "GET", W);
    const general = (view.channels as Array<{ id: number; slug: string }>).find((c) => c.slug === "general")!;
    const room = await api(owner, "POST", `${W}/channels`, { slug: "a-room-with-a-very-long-name-indeed", name: "a-room-with-a-very-long-name-indeed", kind: "public", topic: "A topic long enough to need more than one line on any phone held upright" });
    for (let i = 0; i < 30; i++) {
      const who = [owner, other, third][i % 3];
      await api(who, "POST", `${W}/channels/${general.id}/messages`, { body: i % 7 === 0 ? `https://example.test/${"a-very-long-address-without-a-break-".repeat(4)}` : `Message ${i} with words enough to wrap across the width of a small phone` });
    }
    await api(owner, "POST", `${W}/sections`, { name: "A section named with forty characters!!" });
    const thread = (await api(owner, "GET", `${W}/channels/${general.id}/messages`)).messages?.[0];

    const inside = [
      `/w/${slug}/c/${general.id}`,
      `/w/${slug}/c/${room.id}`,
      `/w/${slug}/rooms`,
      `/w/${slug}/people`,
      `/w/${slug}/inbox`,
      `/w/${slug}/threads`,
      `/w/${slug}/later`,
      `/w/${slug}/saved`,
      `/w/${slug}/files`,
      `/w/${slug}/search?q=message`,
      `/w/${slug}/settings`,
      `/w/${slug}/security`,
      `/w/${slug}/statistics`,
      `/w/${slug}/statistics?by=week&from=${new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10)}`,
      "/settings",
      "/app",
      "/import",
    ];
    for (const path of inside) {
      await page.goto(path);
      await page.waitForLoadState("load");
      await page.waitForTimeout(300);
      await everyWidth(page, path);
    }
    // the drawer, open
    await page.goto(`/w/${slug}/c/${general.id}`);
    await page.getByRole("button", { name: "Rooms and people" }).tap();
    await everyWidth(page, "the drawer");
    if (thread?.id) {
      await page.goto(`/w/${slug}/c/${general.id}?thread=${thread.id}`);
      await page.waitForTimeout(300);
      await everyWidth(page, "a room with a thread asked for");
    }
    // the instance's admin pages
    const admin = await browser.newContext({ ...IPHONE, viewport: { width, height: IPHONE.viewport.height }, baseURL: BASE, locale: "en-GB" });
    const ap = await admin.newPage();
    await ap.goto("/login");
    await api({ context: admin }, "POST", "/api/signup", { email: `${ADMIN}@example.test`, username: ADMIN, displayName: "Admin", password: PASSWORD }).catch(() => api({ context: admin }, "POST", "/api/login", { username: ADMIN, password: PASSWORD }));
    for (const tab of ["", "?tab=statistics", "?tab=work", "?tab=log"]) {
      await ap.goto(`/admin${tab}`);
      await ap.waitForLoadState("load");
      await ap.waitForTimeout(300);
      await everyWidth(ap, `/admin${tab}`);
    }
    await admin.close();
    // and the pages anybody reads
    const outside = await browser.newContext({ ...IPHONE, viewport: { width, height: IPHONE.viewport.height }, baseURL: BASE, locale: "en-GB" });
    const door = await outside.newPage();
    for (const path of ["/", "/login", "/signup", "/forgot", "/about", "/privacy", "/terms", "/a-page-that-is-not-there"]) {
      for (const lang of ["en-GB", "ru", "ja"]) {
        await door.setExtraHTTPHeaders({ "accept-language": lang });
        await door.goto(path);
        await door.waitForLoadState("load");
        await door.waitForTimeout(200);
        await everyWidth(door, `${path} (${lang})`);
      }
    }
    await outside.close();
    for (const p of [owner, other, third]) await p.context.close();
  });
}
