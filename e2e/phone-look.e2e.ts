// 0.9 in a hand, on the release check's iPhone (e2e/iphone.ts): the links
// at the top of a room fold into one button and open as a list a finger
// can use, their editor is a sheet that fits, and compact messages and the
// settings of the look keep every target a finger's size.
import { expect, test, type Browser } from "@playwright/test";
import { api } from "./kit";
import { FINGER, IPHONE, WIDTHS, fingerSized, launchPhone, onPhone, sidewaysEverywhere } from "./iphone";

let browser: Browser;
test.beforeAll(async () => {
  browser = await launchPhone();
});
test.afterAll(async () => {
  await browser?.close();
});

test("the links at the top of a room, and a compact, dark room, by a finger on an iPhone", async () => {
  test.setTimeout(240_000);
  const olga = await onPhone(browser, "Olga");
  const slug = `ilk-${Date.now().toString(36)}`;
  const W = `/api/w/${slug}`;
  await api(olga, "POST", "/api/workspaces", { slug, name: "Links in a hand" });
  const view = await api(olga, "GET", W);
  const general = (view.channels as Array<{ id: number; slug: string }>).find((c) => c.slug === "general")!;
  const said = [];
  for (let i = 0; i < 12; i++) said.push(await api(olga, "POST", `${W}/channels/${general.id}/messages`, { body: `message ${i} of the day` }));
  await api(olga, "PUT", `${W}/channels/${general.id}/links`, {
    links: [
      { title: "The board everybody works from, with a long name", url: "https://board.example/a/very/long/address/that/goes/on", messageId: 0 },
      { title: "Specs", url: "https://specs.example", messageId: 0 },
      { title: "The first message", url: "", messageId: said[0].id },
    ],
  });
  const page = olga.page;
  const room = `/w/${slug}/c/${general.id}`;

  // folded: one button a finger's size, that says how many; nothing scrolls sideways
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: IPHONE.viewport.height });
    await page.goto(room);
    const fold = page.getByRole("button", { name: "3 links" });
    await expect(fold).toBeVisible();
    await expect(page.locator("nav.room-links .room-link").first()).toBeHidden();
    await sidewaysEverywhere(page, `a room with links at its top at ${width}`);
  }
  await page.setViewportSize(IPHONE.viewport);
  await page.goto(room);
  const bar = page.locator("nav.room-links");
  await page.getByRole("button", { name: "3 links" }).tap();
  await expect(bar.locator(".room-link")).toHaveCount(3);
  await fingerSized(bar, "the links at the top, opened");
  await sidewaysEverywhere(page, "the links at the top, opened");
  // a message of the room, and the list folds again
  await bar.getByRole("button", { name: /The first message/ }).tap();
  await expect(page.locator(`#m-${said[0].id}`)).toBeInViewport();
  await expect(bar.locator(".room-link").first()).toBeHidden();

  // the editor is a sheet: every row, every button a finger's size, nothing off the screen
  await page.getByRole("button", { name: "3 links" }).tap();
  await bar.getByRole("button", { name: "Change the links at the top" }).tap();
  const sheet = page.locator(".sheet-frame");
  await expect(sheet.getByRole("dialog", { name: "Links at the top of this room" })).toBeVisible();
  await fingerSized(sheet, "the editor of the links");
  await sidewaysEverywhere(page, "the editor of the links");
  await sheet.getByRole("button", { name: "Move Specs up" }).tap();
  await sheet.getByRole("button", { name: "Save" }).tap();
  await expect(sheet).toHaveCount(0);
  await page.getByRole("button", { name: "3 links" }).tap();
  await expect(bar.locator(".link-title").first()).toHaveText("Specs");

  // nobody chose yet: by the hour, and at night the phone's first paint is dark
  await page.evaluate(() => window.piazzaPhase!.set("notte"));
  await page.goto(room);
  await expect(page.locator("html")).toHaveAttribute("data-paper", "night");
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(27, 26, 34)");
  await sidewaysEverywhere(page, "a room at night, by the hour");
  await page.evaluate(() => window.piazzaPhase!.set("auto"));

  // compact and dark: smaller faces, and still a finger's size to the touch
  await api(olga, "PUT", "/api/profile/look", { theme: "dark", density: "compact", contrast: "system" });
  await page.goto(room);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator(".piazza").first()).toHaveAttribute("data-density", "compact");
  const face = page.locator(".message .face").first();
  const box = (await face.boundingBox())!;
  expect(box.width, "a face is drawn smaller when compact").toBeLessThan(FINGER - 8);
  await fingerSized(page.locator(".message .gutter").first(), "a face, compact");
  await sidewaysEverywhere(page, "a compact room");

  // the settings of the look, by a finger
  await page.goto("/settings");
  await fingerSized(page.locator("form.look-form"), "the settings of the look");
  await sidewaysEverywhere(page, "the settings, dark");
});
