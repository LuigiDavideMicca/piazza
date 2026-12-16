// What the server says of its files at rest, on the phone a release is
// checked on: the privacy page anybody reads and the line of the admin page,
// at every width, nothing scrolling sideways.
import { expect, test, type Browser } from "@playwright/test";
import { ADMIN, BASE, api } from "./kit";
import { IPHONE, PASSWORD, WIDTHS, launchPhone, sidewaysEverywhere } from "./iphone";

let browser: Browser;
test.beforeAll(async () => {
  browser = await launchPhone();
});
test.afterAll(async () => {
  await browser?.close();
});

test("the privacy page and the admin page say how the files are kept, at every width", async () => {
  test.setTimeout(120_000);
  for (const width of WIDTHS) {
    const context = await browser.newContext({ ...IPHONE, viewport: { width, height: IPHONE.viewport.height }, baseURL: BASE, locale: "en-GB" });
    const page = await context.newPage();
    await page.goto("/privacy");
    const instance = await api({ context }, "GET", "/api/instance");
    await expect(page.locator("article.prose")).toContainText(instance.filesSealed ? "kept encrypted where this server stores them" : "Files are kept as they were sent");
    await sidewaysEverywhere(page, `the privacy page at ${width}`);

    // the instance admin playwright.config.ts names, signed in on the phone
    await page.goto("/login");
    await api({ context }, "POST", "/api/signup", { email: `${ADMIN}@example.test`, username: ADMIN, displayName: "Admin", password: PASSWORD }).catch(() =>
      api({ context }, "POST", "/api/login", { username: ADMIN, password: PASSWORD }),
    );
    await page.goto("/admin");
    const fact = page.locator("ul.facts li").filter({ hasText: "Files at rest:" });
    await expect(fact).toBeVisible();
    const box = (await fact.boundingBox())!;
    expect(box.x + box.width, `the line ends on the screen at ${width}`).toBeLessThanOrEqual(width + 0.5);
    await sidewaysEverywhere(page, `the admin page at ${width}`);
    await context.close();
  }
});
