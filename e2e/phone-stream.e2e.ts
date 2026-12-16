// Where a token listens and where the api is written down, on the phone the
// release is checked on: the long address breaks instead of widening the
// page, at every width, on the page of one's own tokens and on the bots of a
// workspace's settings.
import { expect, test, type Browser } from "@playwright/test";
import { api, run } from "./kit";
import { WIDTHS, launchPhone, onPhone, sidewaysEverywhere } from "./iphone";

let browser: Browser;
test.beforeAll(async () => {
  browser = await launchPhone();
});
test.afterAll(async () => {
  await browser?.close();
});

for (const width of WIDTHS) {
  test(`at ${width} points the address a token listens on fits the screen`, async () => {
    test.setTimeout(90_000);
    const olga = await onPhone(browser, "olga", { viewport: { width, height: 700 } });
    // the longest slug a workspace may have, for the longest address
    const slug = `ps${width}-${run}`.padEnd(39, "x").slice(0, 39);
    await api(olga, "POST", "/api/workspaces", { slug, name: "Listening in a hand" });
    const page = olga.page;
    for (const [path, where] of [
      [`/w/${slug}/tokens`, "#tokens .api-ways"],
      [`/w/${slug}/settings`, ".api-ways"],
    ] as const) {
      await page.goto(path);
      const ways = page.locator(where).first();
      await ways.scrollIntoViewIfNeeded();
      await expect(ways).toContainText(`/api/w/${slug}/events`);
      const b = (await ways.boundingBox())!;
      expect(b.x, `${path}: left`).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, `${path}: right`).toBeLessThanOrEqual(width + 0.5);
      await sidewaysEverywhere(page, `${path} at ${width}`);
    }
    await olga.context.close();
  });
}
