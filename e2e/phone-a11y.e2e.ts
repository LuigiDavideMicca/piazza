// WCAG 2.1 AA on the phone a release is checked on (e2e/iphone.ts), as
// axe-core reads it (e2e/axe.ts): the public pages, a workspace and an
// account, and the sheets a finger opens - in light and in dark. The desk's
// half is e2e/a11y.e2e.ts.
import { expect, type Browser, type Page } from "@playwright/test";
import { auditPublic, audit, furnish, paint, summary, workspacePages, type Found, type PublicTheme, type Theme } from "./axe";
import { BASE, test } from "./kit";
import { IPHONE, launchPhone, onPhone, sidewaysEverywhere } from "./iphone";

const THEMES: Theme[] = ["light", "dark"];

let browser: Browser;
test.beforeAll(async () => {
  browser = await launchPhone();
});
test.afterAll(async () => {
  await browser?.close();
});

// a sheet opened by a finger, read, and put away by its own button
async function sheet(page: Page, open: () => Promise<unknown>, name: string, state: string, found: Found[]) {
  await open();
  const dialog = page.getByRole("dialog", { name });
  await expect(dialog).toBeVisible();
  await page.waitForTimeout(260);
  await audit(page, state, found);
  await page.locator(".sheet-close").tap();
  await expect(dialog).toHaveCount(0);
}

// signed out, the hour's paper too: dark at night, light by day
const PUBLIC_THEMES: PublicTheme[] = [...THEMES, "hour"];

for (const theme of PUBLIC_THEMES) {
  test(`the public pages meet WCAG 2.1 AA on a phone, in ${theme}`, { tag: "@axe" }, async () => {
    test.setTimeout(180_000);
    const found: Found[] = [];
    const context = await browser.newContext({ ...IPHONE, baseURL: BASE, locale: "en-GB" });
    const page = await context.newPage();
    await paint({ context }, theme, false);
    await auditPublic(page, `phone ${theme}`, found);
    console.log(summary(found));
    // the phone is one browser for the whole file: what a test opened, it closes
    await context.close();
  });
}

for (const theme of THEMES) {
  test(`a workspace, an account and their sheets meet WCAG 2.1 AA on a phone, in ${theme}`, { tag: "@axe" }, async () => {
    test.setTimeout(300_000);
    const found: Found[] = [];
    const ada = await onPhone(browser, "Ada");
    const piero = await onPhone(browser, "Piero");
    await paint(ada, theme, true);
    const { slug, room, asked } = await furnish(ada, [[piero, "member"]], `axp${theme[0]}`);
    const page = ada.page;

    await page.goto("/app");
    await audit(page, `phone ${theme} /app`, found);
    await page.goto(room);
    const message = page.locator(`#m-${asked.id}`);
    await expect(message).toBeVisible();
    await audit(page, `phone ${theme} a room`, found);
    // the drawer
    await page.locator(".nav-toggle").tap();
    await expect(page.locator("nav.portico")).toBeVisible();
    await audit(page, `phone ${theme} a room, the drawer open`, found);
    await page.goto(room);

    const touch = async () => {
      await message.scrollIntoViewIfNeeded();
      if (!(await message.getByRole("button", { name: "More", exact: true }).isVisible().catch(() => false))) await message.locator(".body, .text, p").first().tap();
    };
    await sheet(page, async () => (await touch(), await message.getByRole("button", { name: "React", exact: true }).tap()), "Pick an emoji", `phone ${theme} the emoji picker`, found);
    await sheet(page, async () => (await touch(), await message.getByRole("button", { name: "More", exact: true }).tap()), "More for this message", `phone ${theme} a message's menu`, found);
    const bar = page.locator(".room-foot .composer");
    await sheet(page, () => bar.getByRole("button", { name: "Send later", exact: true }).tap(), "Send later", `phone ${theme} send later`, found);
    await sheet(page, () => page.getByRole("button", { name: "Pinned messages" }).tap(), "Pinned messages", `phone ${theme} the pinned messages`, found);

    // the thread
    await message.scrollIntoViewIfNeeded();
    await message.locator(".answers").tap();
    await expect(page.getByRole("button", { name: "Close the thread" })).toBeVisible();
    await audit(page, `phone ${theme} a thread`, found);

    for (const path of [...workspacePages(slug), "/settings", "/import"]) {
      await page.goto(path);
      await audit(page, `phone ${theme} ${path.replace(slug, "{slug}")}`, found);
    }
    console.log(summary(found));

    // reflow (WCAG 1.4.10): at 320 CSS pixels - a desk at 400% - nothing
    // scrolls sideways but what is made to (a table, a block of code)
    if (theme === "light") {
      await page.setViewportSize({ width: 320, height: 640 });
      for (const path of [room, `/w/${slug}/people`, `/w/${slug}/settings`, "/settings", "/accessibility"]) {
        await page.goto(path);
        await sidewaysEverywhere(page, `${path.replace(slug, "{slug}")} at 320`);
      }
    }
    await ada.context.close();
    await piero.context.close();
  });
}
