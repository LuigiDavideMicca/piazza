// piazza in a hand: what must stay true on a phone. Run in the engine an
// iPhone runs, at an iPhone's size, with a finger for a pointer.
// e2e/phone.shots.ts takes the pictures; this file holds the promises.
import { expect, test, webkit, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { BASE, api, run, type Person } from "./kit";
// the phone the release is checked on: an iPhone 16 Pro, in a tab of Chrome
import { IPHONE } from "./iphone";

const WIDTH = IPHONE.viewport.width;
const HEIGHT = IPHONE.viewport.height;

let browser: Browser;
test.beforeAll(async () => {
  browser = await webkit.launch();
});
test.afterAll(async () => {
  await browser?.close();
});

async function someone(name: string): Promise<Person> {
  const context: BrowserContext = await browser.newContext({ ...IPHONE, baseURL: BASE, locale: "en-GB" });
  const page = await context.newPage();
  await page.goto("/login");
  const username = `${name.toLowerCase()}${run.slice(-5)}p`;
  const signed = await api({ context }, "POST", "/api/signup", { email: `${username}@example.test`, username, displayName: name, password: "correct horse battery staple" });
  return { context, page, id: signed.userId, username, name };
}

// where something is on the screen
const box = async (locator: Locator) => {
  const found = await locator.first().boundingBox();
  expect(found, "it is on the page").not.toBeNull();
  return found!;
};
// wholly on the screen: nothing of it past an edge, and nothing under the
// bottom of what is visible
const onScreen = async (locator: Locator, what: string, bottom = HEIGHT) => {
  const b = await box(locator);
  expect(b.x, `${what}: left edge`).toBeGreaterThanOrEqual(-0.5);
  expect(b.x + b.width, `${what}: right edge`).toBeLessThanOrEqual(WIDTH + 0.5);
  expect(b.y, `${what}: top`).toBeGreaterThanOrEqual(-0.5);
  expect(b.y + b.height, `${what}: bottom`).toBeLessThanOrEqual(bottom + 0.5);
  return b;
};
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
// the keyboard an iphone slides over the page: the visible part shrinks, and
// nothing else about the page changes
const keyboard = (page: Page, visible: number | null) =>
  page.evaluate((height) => {
    const view = window.visualViewport!;
    if (height === null) {
      delete (view as any).height;
    } else {
      Object.defineProperty(view, "height", { configurable: true, get: () => height });
    }
    view.dispatchEvent(new Event("resize"));
    return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null))));
  }, visible);

test("a room in a hand: every layer opens on the screen, closes at a touch, and the keyboard covers nothing", async () => {
  test.setTimeout(180_000);
  const ada = await someone("Ada");
  const piero = await someone("Piero");
  const slug = `mano-${run}`;
  const W = `/api/w/${slug}`;
  await api(ada, "POST", "/api/workspaces", { slug, name: "Bottega dei Fratelli Almirante & Figli" });
  const { token } = await api(ada, "POST", `${W}/invites`, { role: "member" });
  await api(piero, "POST", `/api/invites/${token}/accept`);
  const view = await api(ada, "GET", W);
  const general = view.channels.find((c: any) => c.slug === "general");
  const G = `${W}/channels/${general.id}`;
  const say = (who: Person, body: string, replyTo?: number) => api(who, "POST", `${G}/messages`, replyTo ? { body, replyTo } : { body });
  for (let k = 0; k < 16; k++) await say(k % 2 ? piero : ada, `Line ${k + 1} of an ordinary morning, long enough to wrap on a narrow screen once or twice.`);
  await say(piero, "https://example.test/a/very/long/address/that/does/not/break/anywhere/at/all/and/keeps/going/index.html?with=a&query=string Averyveryveryveryveryveryveryveryveryverylongwordwithoutanyspaces");
  const asked = await say(ada, `@${piero.username} can you read the notes before lunch?`);
  await say(piero, "Reading them now.", asked.id);
  const last = await say(piero, `@${ada.username} the notes read well.`);

  const page = ada.page;
  const wrong: string[] = [];
  page.on("pageerror", (e) => wrong.push(String(e).slice(0, 200)));
  await page.goto(`/w/${slug}/c/${general.id}`);
  await page.waitForLoadState("load");
  await page.waitForTimeout(900);

  // ---- the page itself
  expect(await sideways(page), "the room does not scroll sideways").toBeLessThanOrEqual(0);
  // a field under 16px makes ios zoom the page when it takes the keyboard
  const small = await page.evaluate(() =>
    Array.from(document.querySelectorAll("input, textarea, select"))
      .filter((el) => (el as HTMLElement).offsetParent !== null && !["checkbox", "radio", "file", "hidden"].includes((el as HTMLInputElement).type))
      .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16)
      .map((el) => `${el.tagName.toLowerCase()} ${getComputedStyle(el).fontSize}`),
  );
  expect(small, "fields that would make ios zoom").toEqual([]);
  // the name of the place does not push the room off the screen
  const head = await box(page.locator(".room-head"));
  expect(head.y + head.height, "the sky and the head of the room take a third of the screen at most").toBeLessThanOrEqual(HEIGHT / 3);
  await onScreen(page.locator(".horizon-title"), "the name of the workspace");
  await onScreen(page.locator(".composer"), "the field");

  // ---- the way back to the latest message stands above the field
  const field = page.locator(".room-foot").getByRole("textbox", { name: "Message" });
  const message = page.locator(`#m-${asked.id}`);
  await message.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await field.fill("A message written on a phone, long enough to take the field to a second line and then a third one.");
  const composer = await onScreen(page.locator(".room-foot .composer"), "the field with three lines in it");
  const latest = page.locator(".to-latest");
  if (await latest.count()) {
    const pill = await box(latest);
    expect(pill.y + pill.height, "the way back to the latest message is above the field, not over it").toBeLessThanOrEqual(composer.y + 0.5);
  }
  await field.fill("");

  // ---- a thread is a sheet as tall as the screen, with a field of its own at
  // its foot: answering a message opens it, and the keyboard covers nothing of it
  await message.locator(".body, .text, p").first().tap();
  await message.getByRole("button", { name: "Answer", exact: true }).tap();
  const thread = page.getByRole("dialog", { name: "Thread" });
  await expect(thread).toBeVisible();
  await page.waitForTimeout(260);
  const whole = await onScreen(thread, "the thread");
  expect(whole.height, "the thread takes the whole of what is visible").toBeGreaterThanOrEqual(HEIGHT - 1);
  expect(await page.evaluate(() => document.activeElement?.tagName), "the thread: no field took the focus by itself").not.toMatch(/^(INPUT|TEXTAREA)$/);
  await expect(thread).toContainText("Reading them now.");
  await expect(page.locator(".messages")).not.toContainText("Reading them now.");
  await onScreen(thread.locator(".composer"), "the field of the thread");
  expect(
    await thread.locator("textarea").evaluateAll((all) => all.filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16).length),
    "the field of the thread does not make ios zoom",
  ).toBe(0);
  const half = 330;
  const threadField = thread.getByRole("textbox", { name: "Message" });
  await threadField.tap();
  await keyboard(page, half);
  await expect(page.locator("html.keyboard-open")).toHaveCount(1);
  await threadField.fill("An answer written on a phone, long enough to take the field of the thread to a second line.");
  await onScreen(thread, "the thread, as tall as what the keyboard leaves", half);
  await onScreen(thread.locator(".composer"), "the field of the thread above the keyboard", half);
  await onScreen(thread.getByLabel("also say it in the room"), "the choice to say it in the room, above the keyboard", half);
  expect((await box(thread.locator(".thread-scroll"))).height, "the thread keeps room for its answers above the keyboard").toBeGreaterThan(80);
  // a layer opened from the thread stands above it, and above the keyboard
  await thread.locator(".composer").getByRole("button", { name: "Emoji", exact: true }).tap();
  const threadPicker = page.getByRole("dialog", { name: "Pick an emoji" });
  await expect(threadPicker).toBeVisible();
  await page.waitForTimeout(260);
  // the sheet takes the focus from the field, and on a phone the keyboard
  // goes with it: the sheet has the whole screen to stand on
  expect(await threadField.evaluate((el) => el === document.activeElement), "the sheet took the focus from the field").toBe(false);
  await expect(page.locator("html.keyboard-open"), "no field, no keyboard").toHaveCount(0);
  await keyboard(page, null);
  await onScreen(threadPicker, "the emoji of the thread");
  // its own search field brings the keyboard back: the sheet stands above it
  await threadPicker.getByRole("searchbox").tap();
  await keyboard(page, half);
  await expect(page.locator("html.keyboard-open")).toHaveCount(1);
  await onScreen(page.locator(".sheet-frame"), "the sheet of the emoji above the keyboard", half);
  await onScreen(page.locator(".sheet-close"), "the way out of the sheet above the keyboard", half);
  await page.locator(".sheet-close").tap();
  await keyboard(page, null);
  await expect(threadPicker).toHaveCount(0);
  await expect(thread, "closing a layer over the thread leaves the thread open").toBeVisible();
  await thread.getByRole("button", { name: "Send" }).tap();
  await expect(thread.locator(".thread-scroll")).toContainText("An answer written on a phone");
  await keyboard(page, null);
  await expect(page.locator("html.keyboard-open")).toHaveCount(0);
  await onScreen(thread.locator(".composer"), "the field of the thread, the keyboard gone");
  await thread.getByRole("button", { name: "Close the thread" }).tap();
  await expect(thread).toHaveCount(0);
  await expect(page.locator(".messages")).not.toContainText("An answer written on a phone");
  await expect(message.locator(".answers")).toContainText("2 answers");

  // ---- what a message opens: on the screen, and closed by a touch beside it
  const sheet = async (open: () => Promise<void>, dialog: string, what: string) => {
    await open();
    const layer = page.getByRole("dialog", { name: dialog });
    await expect(layer, what).toBeVisible();
    await page.waitForTimeout(260);
    await onScreen(layer, what);
    // the keyboard is not brought up unasked
    expect(await page.evaluate(() => document.activeElement?.tagName), `${what}: no field took the focus by itself`).not.toMatch(/^(INPUT|TEXTAREA)$/);
    // a touch on the page beside it, where there is nothing to press
    await page.touchscreen.tap(24, 60);
    await expect(layer, `${what} closes when the page beside it is touched`).toHaveCount(0);
  };
  for (const id of [asked.id, last.id]) {
    const at = page.locator(`#m-${id}`);
    await at.scrollIntoViewIfNeeded();
    const touch = async () => {
      if (!(await at.getByRole("button", { name: "More", exact: true }).isVisible().catch(() => false))) await at.locator(".body, .text, p").first().tap();
    };
    await sheet(async () => (await touch(), await at.getByRole("button", { name: "React", exact: true }).tap()), "Pick an emoji", `the emoji of message ${id}`);
    await sheet(async () => (await touch(), await at.getByRole("button", { name: "More", exact: true }).tap()), "More for this message", `the menu of message ${id}`);
  }
  // the answers of a message open the same thread
  await message.scrollIntoViewIfNeeded();
  await message.locator(".answers").tap();
  await expect(thread).toBeVisible();
  await thread.getByRole("button", { name: "Close the thread" }).tap();
  await expect(thread).toHaveCount(0);

  // ---- what the field opens
  const bar = page.locator(".room-foot .composer");
  await sheet(() => bar.getByRole("button", { name: "Emoji", exact: true }).tap(), "Pick an emoji", "the emoji of the field");
  await sheet(() => bar.getByRole("button", { name: "Send later", exact: true }).tap(), "Send later", "send later");
  // a form is asked for: its first field may take the keyboard
  await bar.getByRole("button", { name: "Ask the room", exact: true }).tap();
  const poll = page.getByRole("dialog", { name: "Ask the room" });
  await expect(poll).toBeVisible();
  await page.waitForTimeout(260);
  await onScreen(poll, "the question");
  await page.touchscreen.tap(24, 60);
  await expect(poll).toHaveCount(0);
  await sheet(() => page.getByRole("button", { name: "Pinned messages" }).tap(), "Pinned messages", "the pinned messages");

  // ---- the drawer, and the touch beside it that closes it
  await page.locator(".nav-toggle").tap();
  await expect(page.locator(".nav-open")).toHaveCount(1);
  // it slides in
  await page.waitForTimeout(400);
  await onScreen(page.locator(".portico"), "the drawer");
  await page.touchscreen.tap(WIDTH - 10, 320);
  await expect(page.locator(".nav-open")).toHaveCount(0);

  // ---- the keyboard: half the screen gone, and the field still on what is left
  const left = 330;
  await field.tap();
  await keyboard(page, left);
  await expect(page.locator("html.keyboard-open")).toHaveCount(1);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--vv-height").trim())).toBe(`${left}px`);
  await field.fill("typed with the keyboard up");
  await onScreen(page.locator(".composer"), "the field above the keyboard", left);
  await onScreen(page.locator(".shell"), "the whole app, as tall as what is visible", left);
  // the last message is still read above the field
  const log = await box(page.locator(".messages"));
  expect(log.height, "the room keeps room for its messages above the keyboard").toBeGreaterThan(110);
  // a layer opened now takes the focus, and the keyboard goes with the field
  await bar.getByRole("button", { name: "Emoji", exact: true }).tap();
  const picker = page.getByRole("dialog", { name: "Pick an emoji" });
  await expect(picker).toBeVisible();
  await page.waitForTimeout(260);
  await expect(page.locator("html.keyboard-open"), "no field, no keyboard").toHaveCount(0);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--vv-height").trim()), "without a keyboard the app goes by the edges of the screen").toBe("");
  await keyboard(page, null);
  await onScreen(picker, "the emoji");
  // its search field brings the keyboard back, and the sheet stands above it
  await picker.getByRole("searchbox").tap();
  await keyboard(page, left);
  await expect(page.locator("html.keyboard-open")).toHaveCount(1);
  await onScreen(page.locator(".sheet-frame"), "the sheet of the emoji above the keyboard", left);
  await onScreen(page.locator(".sheet-close"), "the way out of the sheet above the keyboard", left);
  await keyboard(page, null);
  await page.touchscreen.tap(24, 12);
  await expect(picker).toHaveCount(0);
  // answering with the keyboard up: the note of what is answered and the field both show
  await field.fill("");
  await keyboard(page, null);
  await expect(page.locator("html.keyboard-open")).toHaveCount(0);
  await onScreen(page.locator(".composer"), "the field, the keyboard gone");

  expect(wrong, "nothing broke in the page").toEqual([]);
  await ada.context.close();
  await piero.context.close();
});

test("the pages around the room, and the door, fit a phone", async () => {
  test.setTimeout(120_000);
  const eva = await someone("Eva");
  const slug = `tasca-${run}`;
  await api(eva, "POST", "/api/workspaces", { slug, name: "Una bottega dal nome lungo quanto una via" });
  const page = eva.page;
  for (const path of [`/w/${slug}/rooms`, `/w/${slug}/people`, `/w/${slug}/inbox`, `/w/${slug}/threads`, `/w/${slug}/later`, `/w/${slug}/saved`, `/w/${slug}/files`, `/w/${slug}/search?q=notes`, `/w/${slug}/settings`, `/w/${slug}/statistics`, "/settings", "/app"]) {
    await page.goto(path);
    await page.waitForLoadState("load");
    await page.waitForTimeout(250);
    expect(await sideways(page), `${path} does not scroll sideways`).toBeLessThanOrEqual(0);
    const small = await page.evaluate(() =>
      Array.from(document.querySelectorAll(".piazza input, .piazza textarea, .piazza select"))
        .filter((el) => (el as HTMLElement).offsetParent !== null && !["checkbox", "radio", "file", "hidden"].includes((el as HTMLInputElement).type))
        .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16).length,
    );
    expect(small, `${path}: fields that would make ios zoom`).toBe(0);
  }
  // a workspace's name has its own line in the list
  await page.goto("/app");
  const name = await box(page.locator(".squares a strong"));
  expect(name.height, "the name of a workspace is not folded into a column").toBeLessThan(70);

  const outside = await browser.newContext({ ...IPHONE, baseURL: BASE, locale: "en-GB" });
  const door = await outside.newPage();
  for (const path of ["/", "/login", "/signup", "/forgot", "/about", "/privacy", "/terms"]) {
    await door.goto(path);
    await door.waitForLoadState("load");
    expect(await sideways(door), `${path} does not scroll sideways`).toBeLessThanOrEqual(0);
  }
  await outside.close();
  await eva.context.close();
});

test("sections of the sidebar are made, filled and ordered by a finger", async () => {
  test.setTimeout(120_000);
  const ugo = await someone("Ugo");
  const slug = `sezioni-${run}`;
  await api(ugo, "POST", "/api/workspaces", { slug, name: "Sezioni" });
  const room = await api(ugo, "POST", `/api/w/${slug}/channels`, { slug: "clienti", name: "clienti", kind: "public", topic: "" });
  const page = ugo.page;
  await page.goto(`/w/${slug}/c/${room.id}`);
  const drawer = page.locator("nav.portico");
  await page.getByRole("button", { name: "Rooms and people" }).tap();
  await drawer.getByRole("button", { name: "New section" }).tap();
  const name = drawer.getByLabel("Name of the new section");
  await onScreen(name, "the name of a new section");
  expect(parseFloat(await name.evaluate((el) => getComputedStyle(el).fontSize)), "a field ios would not zoom into").toBeGreaterThanOrEqual(16);
  await name.fill("Clienti di Ugo con un nome lungo");
  await drawer.getByRole("button", { name: "Save" }).tap();
  const section = drawer.locator("section.side-section");
  await expect(section).toBeVisible();
  // its menu opens where a finger reaches it, with buttons a finger can press
  await section.getByRole("button", { name: /Options of the section/ }).tap();
  for (const label of ["Rename", "Move up", "Move down", "Delete the section"]) {
    const b = await onScreen(section.getByRole("button", { name: label }), label);
    expect(b.height, `${label} is tall enough for a finger`).toBeGreaterThanOrEqual(36);
  }
  expect(await sideways(page), "the drawer does not scroll sideways").toBeLessThanOrEqual(0);
  await drawer.getByRole("button", { name: "Close" }).first().tap();
  // the room goes in from its header, where a finger finds it
  const pick = page.getByLabel("The section of your sidebar clienti is in");
  await onScreen(pick, "the section of a room, in its header");
  await pick.selectOption({ label: "Clienti di Ugo con un nome lungo" });
  await page.getByRole("button", { name: "Rooms and people" }).tap();
  await expect(section.locator("a.row")).toContainText("clienti");
  await ugo.context.close();
});

test("a room read from outside, the way back in, and who may do what fit a phone", async () => {
  test.setTimeout(120_000);
  const olga = await someone("Olga");
  const marco = await someone("Marco");
  const slug = `fuori-${run}`;
  const W = `/api/w/${slug}`;
  await api(olga, "POST", "/api/workspaces", { slug, name: "Una bottega dal nome lungo quanto una via" });
  const { token } = await api(olga, "POST", `${W}/invites`, { role: "member" });
  await api(marco, "POST", `/api/invites/${token}/accept`);
  const side = await api(olga, "POST", `${W}/channels`, { slug: "la-stanza-dal-nome-piu-lungo-che-ci-sia", name: "la stanza dal nome piu lungo che ci sia", kind: "public", topic: "un argomento lungo quanto basta per andare a capo almeno una volta" });
  const said = await api(olga, "POST", `${W}/channels/${side.id}/messages`, { body: "a message with an answer under it" });
  await api(olga, "POST", `${W}/channels/${side.id}/messages`, { body: "the answer, in its thread", replyTo: said.id });

  // the door of a room one is in: the way out, and what leaving is, on the screen
  const page = marco.page;
  await page.goto(`/w/${slug}/c/${side.id}`);
  await page.getByLabel("Room settings").tap();
  const leave = page.getByRole("button", { name: "leave this room" });
  await leave.scrollIntoViewIfNeeded();
  await onScreen(leave, "the way out of a room");
  expect(await sideways(page), "the door does not scroll sideways").toBeLessThanOrEqual(0);
  await api(marco, "DELETE", `${W}/channels/${side.id}/members/${marco.id}`);

  // all rooms: the room he left, and the button back into it
  await page.goto(`/w/${slug}/rooms`);
  await page.waitForLoadState("load");
  const row = page.locator("#elsewhere li").first();
  await row.scrollIntoViewIfNeeded();
  await onScreen(row.getByRole("button", { name: /^Join/ }), "the way back into a room, on the list of all rooms");
  expect(await sideways(page), "the rooms one is not in do not scroll sideways").toBeLessThanOrEqual(0);

  // the room read from outside: what it is and the way in, at its foot
  await page.goto(`/w/${slug}/c/${side.id}`);
  await page.waitForLoadState("load");
  await onScreen(page.locator(".join-note"), "what a room read from outside says of itself");
  await onScreen(page.locator(".join-note").getByRole("button"), "the way in, in the room");
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toHaveCount(0);
  expect(await sideways(page), "a room read from outside does not scroll sideways").toBeLessThanOrEqual(0);

  // its thread, read from outside too: a sheet with no field
  await page.goto(`/w/${slug}/c/${side.id}#t-${said.id}`);
  const thread = page.getByRole("dialog", { name: "Thread" });
  await expect(thread).toBeVisible();
  await page.waitForTimeout(260);
  await onScreen(thread, "a thread read from outside");
  await expect(thread).toContainText("the answer, in its thread");
  await expect(thread.locator(".composer")).toHaveCount(0);

  // who may do what: every choice and the button within the width of the screen
  await olga.page.goto(`/w/${slug}/settings`);
  await olga.page.waitForLoadState("load");
  const panel = olga.page.locator("#permissions");
  for (const select of await panel.locator("select").all()) {
    await select.scrollIntoViewIfNeeded();
    await onScreen(select, "a choice of who may");
  }
  const set = panel.getByRole("button", { name: "Set who may do what" });
  await set.scrollIntoViewIfNeeded();
  await onScreen(set, "the button that sets who may do what");
  expect(await sideways(olga.page), "the settings do not scroll sideways").toBeLessThanOrEqual(0);
  await olga.context.close();
  await marco.context.close();
});

// The engine on a desk keeps nothing for a notch or a home bar, and an
// iPhone keeps 59 and 34 pixels: what only goes wrong with them was shipped
// once, unseen. The stylesheet reads them from four properties, set here.
test("with an iPhone's notch and home bar: the app fills the screen, and the field sits on the home bar, once", async () => {
  test.setTimeout(120_000);
  const TOP = 59;
  const BOTTOM = 34;
  const ines = await someone("Ines");
  const slug = `tacca-${run}`;
  await api(ines, "POST", "/api/workspaces", { slug, name: "Una bottega con la tacca" });
  const view = await api(ines, "GET", `/api/w/${slug}`);
  const general = view.channels.find((c: any) => c.slug === "general");
  const first = await api(ines, "POST", `/api/w/${slug}/channels/${general.id}/messages`, { body: "A message to answer under." });
  const page = ines.page;
  await page.goto(`/w/${slug}/c/${general.id}`);
  await page.waitForLoadState("load");
  await page.evaluate(
    ([top, bottom]) => {
      document.documentElement.style.setProperty("--safe-top", `${top}px`);
      document.documentElement.style.setProperty("--safe-bottom", `${bottom}px`);
    },
    [TOP, BOTTOM],
  );
  const shell = await box(page.locator(".shell"));
  expect(Math.round(shell.y), "the app starts at the top of the screen").toBe(0);
  expect(Math.round(shell.height), "the app is as tall as the screen").toBe(HEIGHT);
  const field = await box(page.locator(".room-foot .composer"));
  const under = HEIGHT - (field.y + field.height);
  expect(under, "the field keeps clear of the home bar").toBeGreaterThanOrEqual(BOTTOM - 1);
  expect(under, "and is not lifted off the bottom by the home bar counted twice").toBeLessThanOrEqual(BOTTOM + 10);
  expect((await box(page.locator(".nav-toggle"))).y, "the drawer's button is under the notch").toBeGreaterThanOrEqual(TOP);

  // the drawer: inside the screen, with a way out of its own
  await page.locator(".nav-toggle").tap();
  const close = page.locator(".portico-close");
  // it slides in
  await page.waitForTimeout(400);
  await onScreen(page.locator(".portico"), "the drawer");
  expect((await box(close)).y, "the way out of the drawer is under the notch").toBeGreaterThanOrEqual(TOP);
  await close.tap();
  await expect(page.locator(".nav-open")).toHaveCount(0);

  // a sheet: on the bottom edge, its way out on the screen, and closed by it
  await page.locator(".room-foot").getByRole("button", { name: "Emoji", exact: true }).tap();
  // it comes up
  await page.waitForTimeout(300);
  const frame = await onScreen(page.locator(".sheet-frame"), "the sheet");
  expect(Math.round(frame.y + frame.height), "the sheet stands on the bottom of the screen").toBe(HEIGHT);
  expect(frame.y, "the sheet leaves the page in sight under the notch").toBeGreaterThan(TOP + 40);
  await onScreen(page.locator(".sheet-close"), "the way out of the sheet");
  await page.locator(".sheet-close").tap();
  await expect(page.locator(".sheet-layer")).toHaveCount(0);

  // the thread: the size of the screen, its field on the home bar too
  const message = page.locator(`#m-${first.id}`);
  await message.locator(".body, .text, p").first().tap();
  await message.getByRole("button", { name: "Answer", exact: true }).tap();
  const thread = page.getByRole("dialog", { name: "Thread" });
  await page.waitForTimeout(300);
  const place = await box(thread);
  expect(Math.round(place.height), "the thread is as tall as the screen").toBe(HEIGHT);
  const answer = await box(thread.locator(".composer"));
  const below = HEIGHT - (answer.y + answer.height);
  expect(below, "the field of the thread keeps clear of the home bar").toBeGreaterThanOrEqual(BOTTOM - 1);
  expect(below, "and is not lifted by it twice").toBeLessThanOrEqual(BOTTOM + 10);
  expect((await box(thread.getByRole("button", { name: "Close the thread" }))).y, "the way out of the thread is under the notch").toBeGreaterThanOrEqual(TOP);
  await thread.getByRole("button", { name: "Close the thread" }).tap();
  await expect(thread).toHaveCount(0);
  await ines.context.close();
});
