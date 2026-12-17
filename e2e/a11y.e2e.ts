// WCAG 2.1 AA on a desk, as axe-core reads it (e2e/axe.ts): every public
// page, every page of a workspace and of an account, the admin's, and the
// layers that open over them - in light and in dark. The phone's half is
// e2e/phone-a11y.e2e.ts. Zero violations is the bar.
import { expect, type Page } from "@playwright/test";
import { ADMIN_TABS, auditPublic, audit, furnish, paint, summary, workspacePages, type Found, type PublicTheme, type Theme } from "./axe";
import { instanceAdmin, person, test } from "./kit";

const THEMES: Theme[] = ["light", "dark"];

// a layer opened, read, and put away by Escape - which must work
async function layer(page: Page, open: () => Promise<unknown>, name: string, state: string, found: Found[]) {
  await open();
  const dialog = page.getByRole("dialog", { name });
  await expect(dialog).toBeVisible();
  await audit(page, state, found);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
}

// signed out, the hour's paper too: dark at night, light by day
const PUBLIC_THEMES: PublicTheme[] = [...THEMES, "hour"];

for (const theme of PUBLIC_THEMES) {
  test(`the public pages meet WCAG 2.1 AA on a desk, in ${theme}`, { tag: "@axe" }, async ({ browser }) => {
    test.setTimeout(180_000);
    const found: Found[] = [];
    const context = await browser.newContext();
    const page = await context.newPage();
    await paint({ context }, theme, false);
    await auditPublic(page, `${theme}`, found);
    // a password that is not right: the error is said, and tied to the form
    await page.goto("/login");
    await page.getByLabel("Username or email").fill("nobody-at-all");
    await page.getByLabel("Password", { exact: true }).fill("not the password");
    await page.getByRole("button", { name: "Log in", exact: true }).click();
    await expect(page.locator(".error, [role=alert]").first()).toBeVisible();
    await audit(page, `${theme} /login, refused`, found);
    console.log(summary(found));
  });
}

for (const theme of THEMES) {
  test(`a workspace, an account and their layers meet WCAG 2.1 AA on a desk, in ${theme}`, { tag: "@axe" }, async ({ browser }) => {
    test.setTimeout(300_000);
    const found: Found[] = [];
    const olga = await person(browser, "olga");
    const marco = await person(browser, "marco");
    await paint(olga, theme, true);
    const { slug, room, asked } = await furnish(olga, [[marco, "member"]], `ax${theme[0]}`);
    const page = olga.page;

    await page.goto("/app");
    await audit(page, `${theme} /app`, found);
    await page.goto(room);
    await expect(page.locator(`#m-${asked.id}`)).toBeVisible();
    await audit(page, `${theme} a room`, found);
    await page.goto(`${room}#t-${asked.id}`);
    await expect(page.getByRole("dialog").filter({ has: page.locator("[role=log]") })).toBeVisible();
    await audit(page, `${theme} a room, with a thread open`, found);

    // the layers of a room
    await page.goto(room);
    const message = page.locator(`#m-${asked.id}`);
    await layer(page, async () => (await message.hover(), await message.getByRole("button", { name: "React", exact: true }).click()), "Pick an emoji", `${theme} the emoji picker`, found);
    await layer(page, async () => (await message.hover(), await message.getByRole("button", { name: "More", exact: true }).click()), "More for this message", `${theme} a message's menu`, found);
    await layer(page, () => page.getByRole("button", { name: "Pinned messages" }).click(), "Pinned messages", `${theme} the pinned messages`, found);
    const go = page.getByRole("button", { name: /Go to/ });
    await go.focus();
    await layer(page, () => page.keyboard.press("?"), "Keyboard shortcuts", `${theme} the keyboard shortcuts`, found);
    await layer(page, () => page.keyboard.press("Control+k"), "Go to a room or a person", `${theme} go to a room or a person`, found);
    await layer(page, () => page.locator(".composer").getByRole("button", { name: "Send later", exact: true }).click(), "Send later", `${theme} send later`, found);
    await layer(page, () => page.locator(".composer").getByRole("button", { name: "Ask the room", exact: true }).click(), "Ask the room", `${theme} a poll being written`, found);
    // a picture, closer
    await page.locator("img[alt='quay.png'], .picture img").first().click();
    await expect(page.locator(".lightbox")).toBeVisible();
    await audit(page, `${theme} a picture, closer`, found);
    await page.keyboard.press("Escape");

    for (const path of workspacePages(slug)) {
      await page.goto(path);
      await audit(page, `${theme} ${path.replace(slug, "{slug}")}`, found);
    }
    await page.goto("/settings");
    await audit(page, `${theme} /settings`, found);
    // the second step, being set up
    await page.locator(".two-step").getByLabel("Your password").fill("correct horse battery staple");
    await page.getByRole("button", { name: "Set it up" }).click();
    await expect(page.locator(".two-step .secret")).toBeVisible();
    await audit(page, `${theme} /settings, a second step being set up`, found);
    await page.goto("/import");
    await audit(page, `${theme} /import`, found);

    // the instance's admin
    const admin = await instanceAdmin(browser);
    // borgo's cookie alone: the account is shared with other tests, and its look stays as it was
    await paint(admin, theme, false);
    for (const path of ADMIN_TABS) {
      await admin.page.goto(path);
      await audit(admin.page, `${theme} ${path}`, found);
    }
    console.log(summary(found));
  });
}

// what axe cannot see: the way a keyboard alone goes through a room
test("by keyboard alone: past the rooms, through Go to…, into a message's tools and a thread, and the focus back each time", { tag: "@axe" }, async ({ browser }) => {
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { room, asked } = await furnish(olga, [[marco, "member"]], "axk");
  const page = olga.page;
  await page.goto(room);
  await expect(page.locator(`#m-${asked.id}`)).toBeVisible();
  const focused = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent?.trim() || "");

  // the first Tab is the way past the header and the rooms, seen when it has the focus
  await page.locator("body").focus();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to the content" });
  await expect(skip).toBeFocused();
  expect((await skip.boundingBox())!.y).toBeGreaterThanOrEqual(0);
  await page.keyboard.press("Enter");
  expect(await focused()).toBe("content");

  // Go to…: a combobox whose arrows a screen reader follows; Escape gives the focus back
  await page.keyboard.press("Control+k");
  const field = page.getByRole("combobox", { name: "Go to" });
  await expect(field).toBeFocused();
  const first = await field.getAttribute("aria-activedescendant");
  expect(first).toBeTruthy();
  await expect(page.locator(`#${first}`)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(field).toHaveCount(0);
  expect(await focused()).toBe("content");

  // a message's tools are reached by Tab and shown when they have the focus
  const message = page.locator(`#m-${asked.id}`);
  const react = message.getByRole("button", { name: "React", exact: true });
  await react.focus();
  await expect(react).toBeVisible();
  await page.keyboard.press("Enter");
  const picker = page.getByRole("dialog", { name: "Pick an emoji" });
  await expect(picker).toBeVisible();
  expect(await picker.evaluate((box) => box.contains(document.activeElement))).toBe(true);
  // Tab stays inside
  for (let i = 0; i < 4; i++) await page.keyboard.press("Tab");
  expect(await picker.evaluate((box) => box.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await expect(react).toBeFocused();

  // a thread opened from the keyboard gives the focus back to what opened it when it closes
  const answers = message.locator(".answers");
  await answers.focus();
  await page.keyboard.press("Enter");
  const close = page.getByRole("button", { name: "Close the thread" });
  await expect(close).toBeVisible();
  await close.focus();
  await page.keyboard.press("Enter");
  await expect(close).toHaveCount(0);
  await expect(answers).toBeFocused();
});
