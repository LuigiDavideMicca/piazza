// 0.9's demo in a hand, on the release check's iPhone (e2e/iphone.ts): the
// door fits the screen, the banner stays on every page without covering
// the composer, and everything a finger touches is a finger's size.
import { expect, test, type Browser } from "@playwright/test";
import { BASE } from "./kit";
import { IPHONE, fingerSized, launchPhone, sidewaysEverywhere } from "./iphone";

let browser: Browser;
test.beforeAll(async () => {
  browser = await launchPhone();
});
test.afterAll(async () => {
  await browser?.close();
});

test("the demo by a finger on an iPhone: the door, the banner, and writing under it", async () => {
  test.setTimeout(180_000);
  const context = await browser.newContext({ ...IPHONE, baseURL: BASE, locale: "en-GB" });
  context.setDefaultTimeout(30_000);
  const page = await context.newPage();
  await page.goto("/demo");
  await sidewaysEverywhere(page, "the door of the demo");
  await fingerSized(page.locator("main, body").first(), "the door of the demo");
  await page.getByRole("button", { name: "Enter the demo" }).tap();
  await expect(page).toHaveURL(/\/w\/demo/);

  const banner = page.getByRole("note").filter({ hasText: "This is a demo" });
  await expect(banner).toBeVisible();
  await fingerSized(banner, "the demo's banner");
  await sidewaysEverywhere(page, "a room of the demo");

  // the composer is not under the banner, and what is written is sent
  const composer = page.getByRole("textbox", { name: "Message", exact: true });
  const [b, c] = [await banner.boundingBox(), await composer.boundingBox()];
  expect(b && c && b.y + b.height <= c.y, "the banner sits above the composer, not over it").toBeTruthy();
  await composer.tap();
  await composer.fill("Written on a phone in the demo");
  await page.keyboard.press("Enter");
  await expect(page.locator(".message").filter({ hasText: "Written on a phone in the demo" })).toBeVisible();
  await expect(banner).toBeInViewport();
  await context.close();
});
