// The everyday things of 0.8 in a hand, on the release check's iPhone
// (e2e/iphone.ts): a table wider than the screen scrolls by itself and the
// page does not, every room is read from the drawer by a finger, somebody is
// added to a conversation by a finger, and the workspace's own picture is a
// reaction picked from the sheet.
import { expect, test, type Browser } from "@playwright/test";
import { BASE, api, png } from "./kit";
import { FINGER, IPHONE, WIDTHS, fingerSized, launchPhone, onPhone, sidewaysEverywhere } from "./iphone";

let browser: Browser;
test.beforeAll(async () => {
  browser = await launchPhone();
});
test.afterAll(async () => {
  await browser?.close();
});

const WIDE = [
  "| Who | Monday | Tuesday | Wednesday | Thursday | Friday | Saturday | Sunday | Total |",
  "| :-- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | --: |",
  "| Ada Lovelace | 4 | 6 | 2 | 8 | 1 | 0 | 0 | 21 |",
  "| https://example.test/a-very-long-address-without-a-break-at-all-anywhere | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 7 |",
].join("\n");

test("a wide table, every room read, somebody added and the workspace's own reaction, by a finger on an iPhone", async () => {
  test.setTimeout(240_000);
  const olga = await onPhone(browser, "Olga");
  const marco = await onPhone(browser, "Marco");
  const ada = await onPhone(browser, "Ada");
  const slug = `iev-${Date.now().toString(36)}`;
  const W = `/api/w/${slug}`;
  await api(olga, "POST", "/api/workspaces", { slug, name: "Everyday in a hand" });
  for (const p of [marco, ada]) {
    const { token } = await api(olga, "POST", `${W}/invites`, { role: "member" });
    await api(p, "POST", `/api/invites/${token}/accept`);
  }
  const csrf = (await olga.context.cookies(BASE)).find((c) => c.name === "borgo_csrf")?.value ?? "";
  const added = await olga.context.request.post(BASE + `${W}/emoji`, {
    headers: { origin: BASE, "x-csrf-token": csrf },
    multipart: { name: "ourparrot", file: { name: "p.png", mimeType: "image/png", buffer: png(8, 8) } },
  });
  expect(added.ok()).toBe(true);
  const view = await api(olga, "GET", W);
  const general = (view.channels as Array<{ id: number; slug: string }>).find((c) => c.slug === "general")!;
  const news = await api(olga, "POST", `${W}/channels`, { slug: "news", name: "news", kind: "public", topic: "" });
  const table = await api(olga, "POST", `${W}/channels/${general.id}/messages`, { body: WIDE });
  for (let i = 0; i < 3; i++) await api(olga, "POST", `${W}/channels/${news.id}/messages`, { body: `news ${i}` });

  const page = marco.page;
  // the table: its frame scrolls, the page does not, at every width a phone has
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: IPHONE.viewport.height });
    await page.goto(`/w/${slug}/c/${general.id}`);
    const frame = page.locator(`#m-${table.id} .table-wrap`);
    await expect(frame).toBeVisible();
    const { scroll, client } = await frame.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(scroll, `the table is wider than the screen at ${width}`).toBeGreaterThan(client);
    await sidewaysEverywhere(page, `a room with a wide table at ${width}`);
  }
  await page.setViewportSize(IPHONE.viewport);

  // every room read, from the drawer
  await page.goto(`/w/${slug}/c/${general.id}`);
  await page.getByRole("button", { name: "Rooms and people" }).tap();
  const drawer = page.locator("nav.portico");
  const readAll = drawer.getByRole("button", { name: /Mark every room read/ });
  await expect(readAll).toBeVisible();
  const box = (await readAll.boundingBox())!;
  expect(box.height, "mark every room read takes a finger").toBeGreaterThanOrEqual(FINGER - 0.5);
  await readAll.tap();
  await expect(drawer.locator("a.row", { hasText: "news" }).locator(".badge")).toHaveCount(0);
  await expect(readAll).toHaveCount(0);
  await sidewaysEverywhere(page, "the drawer");

  // the workspace's own picture, picked from the sheet as a reaction
  await page.getByRole("button", { name: "Close", exact: true }).first().tap().catch(() => {});
  await page.goto(`/w/${slug}/c/${general.id}`);
  const message = page.locator(`#m-${table.id}`);
  await message.locator(".body, .text, p").first().tap();
  await message.getByRole("button", { name: "React", exact: true }).tap();
  const picker = page.getByRole("dialog", { name: "Pick an emoji" });
  await expect(picker).toBeVisible();
  // the workspace's own sits in the grid as large as every glyph beside it
  const own = (await picker.getByRole("button", { name: ":ourparrot:" }).first().boundingBox())!;
  const glyph = (await picker.locator(".emoji-grid button").last().boundingBox())!;
  expect(Math.abs(own.width - glyph.width) < 1 && Math.abs(own.height - glyph.height) < 1, "the picture is a cell of the grid like the others").toBe(true);
  await picker.getByRole("button", { name: ":ourparrot:" }).first().tap();
  await expect(message.getByRole("button", { name: ":ourparrot:, 1" })).toBeVisible();
  await fingerSized(message.locator(".reactions"), "the reactions");
  // the pinned messages' button and a name in a message: drawn as they were,
  // pressed by a finger's 44 points (0.8's report had them at 31 x 40 and
  // a line of text)
  await fingerSized(page.locator(".room-tools"), "the pinned messages' button");
  await fingerSized(message.locator(".byline"), "a name in a message");

  // somebody added to a conversation, by a finger
  const pair = await api(marco, "POST", `${W}/dms`, { userId: olga.id });
  await api(marco, "POST", `${W}/channels/${pair.id}/messages`, { body: "between the two of us" });
  await page.goto(`/w/${slug}/c/${pair.id}`);
  await page.getByLabel("Room settings").tap();
  const door = page.locator(".door-panel");
  await expect(door.getByRole("heading", { name: "Add somebody" })).toBeVisible();
  await fingerSized(door.locator(".widen"), "adding somebody to a conversation");
  await sidewaysEverywhere(page, "the door of a conversation");
  await door.getByRole("checkbox", { name: /Ada/ }).tap();
  await expect(door.getByRole("checkbox", { name: /Ada/ })).toBeChecked();
  await door.getByRole("button", { name: "Open the new conversation" }).tap();
  await expect(page).not.toHaveURL(new RegExp(`/c/${pair.id}$`));
  await expect(page.locator(".messages")).not.toContainText("between the two of us");
  await sidewaysEverywhere(page, "the new conversation");
});
