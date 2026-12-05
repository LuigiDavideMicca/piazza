import { expect, test } from "@playwright/test";
import { api, person, workspace } from "./kit";

test("the keyboard reaches everything: the list of keys, what opens over the page, and a message's tools on a narrow screen", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const { W, general, room } = await workspace("k1", "Keys", olga);
  const said = await api(olga, "POST", `${W}/channels/${general.id}/messages`, { body: "reach me by keyboard" });
  const page = olga.page;
  await page.goto(room);

  // ? opens the list from anywhere that is not a place to type, and Esc hands the focus back
  const go = page.getByRole("button", { name: /Go to/ });
  await go.focus();
  await page.keyboard.press("?");
  const keys = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(keys).toBeVisible();
  await expect(keys).toContainText("Go to a room or a person");
  // Tab stays inside it
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[aria-label="Keyboard shortcuts"]')))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(keys).toHaveCount(0);
  await expect(go).toBeFocused();
  // typed in a message, ? is a question mark
  const composer = page.getByRole("textbox", { name: "Message", exact: true });
  await composer.fill("really");
  await composer.press("?");
  await expect(keys).toHaveCount(0);
  await expect(composer).toHaveValue("really?");
  await composer.fill("");

  // a popover holds the keyboard and returns it to what opened it
  const message = page.locator(`#m-${said.id}`);
  const more = message.getByRole("button", { name: "More" });
  await more.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("dialog", { name: "More for this message" });
  await expect(menu).toBeVisible();
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest(".popover.more")))).toBe(true);
  for (let i = 0; i < 8; i++) await page.keyboard.press("Tab");
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest(".popover.more")))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();

  // on a narrow screen, where tools open at a touch, the keyboard has a door of its own
  await page.setViewportSize({ width: 420, height: 800 });
  await expect(message.locator(".tools")).toBeHidden();
  const door = message.getByRole("button", { name: /Tools for/ });
  await door.focus();
  await page.keyboard.press("Enter");
  await expect(message.locator(".tools")).toBeVisible();
  await expect(door).toHaveAttribute("aria-expanded", "true");
  await message.getByRole("button", { name: "Answer" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".replying")).toBeVisible();
});

// the app runs under a policy that allows no inline script and nothing from elsewhere: a page
// that needed either would break here, silently, for whoever opens it
test("no page asks the browser for something its content security policy refuses", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const { slug, room } = await workspace("k2", "Keys", olga);
  const refused: string[] = [];
  olga.page.on("console", (m) => {
    if (/Content Security Policy|Refused to (load|execute|apply|connect|frame)/i.test(m.text())) refused.push(m.text().slice(0, 200));
  });
  for (const path of [room, `/w/${slug}/people`, `/w/${slug}/settings`, `/w/${slug}/inbox`, `/w/${slug}/later`, `/w/${slug}/files`, `/w/${slug}/search?q=hello`, "/settings", "/app", "/about"]) {
    await olga.page.goto(path);
    await olga.page.waitForLoadState("networkidle");
  }
  expect(refused).toEqual([]);
});
