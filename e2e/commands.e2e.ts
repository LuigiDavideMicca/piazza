// Slash commands, typed as a person types them: the menu a slash opens, by
// the keyboard; each command done through the api, which says no where it
// says no; and a slash that names no command, said so instead of sent.
import { expect, type Page } from "@playwright/test";
import { api, person, workspace, test } from "./kit";

const field = (page: Page) => page.locator(".composer").getByRole("textbox", { name: "Message" });
const notice = (page: Page) => page.locator(".composer .notice-quiet");
const alert = (page: Page) => page.locator(".composer [role=alert]");

async function say(page: Page, text: string) {
  await field(page).fill(text);
  await field(page).press("Enter");
}

test("the menu a slash opens is filtered and taken by the keyboard", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const { room } = await workspace("cm1", "Commands", olga);
  const page = olga.page;
  await page.goto(room);
  await field(page).fill("/");
  const menu = page.getByRole("listbox", { name: "Commands" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("option")).toHaveCount(8);
  await field(page).fill("/re");
  await expect(menu.getByRole("option")).toHaveText([/\/remind/]);
  await field(page).fill("/m");
  await expect(menu.getByRole("option").first()).toContainText("/mute");
  await field(page).press("ArrowDown");
  await expect(menu.getByRole("option", { selected: true })).toContainText("/me");
  await field(page).press("Tab");
  await expect(field(page)).toHaveValue("/me ");
  await expect(menu).toHaveCount(0);
  await field(page).fill("/sta");
  await field(page).press("Escape");
  await expect(menu).toHaveCount(0);
  await olga.context.close();
});

test("commands are done through the api, in the room and on the person, and refused where the api refuses", async ({ browser }) => {
  test.setTimeout(120_000);
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { slug, W, general, room } = await workspace("cm2", "Commands", olga, [[marco, "member"]]);
  const page = olga.page;
  await page.goto(room);

  await say(page, "/status 🌴 on holiday for 2h");
  await expect(notice(page)).toContainText("Your status is set until");
  await expect(field(page)).toHaveValue("");
  const profile = await api(olga, "GET", "/api/profile");
  expect([profile.statusEmoji, profile.statusText, profile.statusUntil !== null]).toEqual(["🌴", "on holiday", true]);

  await say(page, "/mute");
  await expect(notice(page)).toHaveText("This room rings only when you are named.");
  await expect(page.locator(".ring-form select")).toHaveValue("mentions");
  await say(page, "/unmute");
  await expect(page.locator(".ring-form select")).toHaveValue("all");

  await say(page, "/topic Where the plan is made");
  await expect(page.locator(".room-topic")).toContainText("Where the plan is made");

  await say(page, "/shrug no idea");
  await expect(page.locator(".message").last()).toContainText("no idea ¯\\_(ツ)_/¯");
  await say(page, "/me waves");
  await expect(page.locator(".message").last().locator("em")).toHaveText("waves");
  await say(page, '/poll "Lunch where?" "Pizza" "Sushi"');
  await expect(page.locator(".message").last()).toContainText("Lunch where?");
  await expect(page.locator(".message").last()).toContainText("Sushi");

  await say(page, "/remind 30m call the printer");
  await expect(notice(page)).toContainText("You will be reminded on");
  const reminders = await api(olga, "GET", `${W}/reminders`);
  expect((reminders.items as Array<{ note: string }>).some((r) => r.note === "call the printer")).toBe(true);

  await say(page, "/away");
  await expect(notice(page)).toContainText("nothing rings until you write /back");
  expect((await api(olga, "GET", "/api/profile")).quiet.until).not.toBeNull();
  await say(page, "/back");
  await expect(notice(page)).toContainText("You are back");
  const back = await api(olga, "GET", "/api/profile");
  expect([back.quiet.until, back.statusEmoji]).toEqual([null, ""]);

  // a slash that names nothing is said so, and nothing is sent
  const before = await page.locator(".message").count();
  await say(page, "/frobnicate now");
  await expect(alert(page)).toHaveText("There is no command /frobnicate. To send it as words, begin with //.");
  await expect(field(page)).toHaveValue("/frobnicate now");
  await say(page, "//frobnicate now");
  await expect(page.locator(".message").last()).toContainText("/frobnicate now");
  expect(await page.locator(".message").count()).toBe(before + 1);
  // a path is words, not a command
  await say(page, "/etc/hosts is the file");
  await expect(page.locator(".message").last()).toContainText("/etc/hosts is the file");

  // a member may not change the topic: the api says no, and the composer says why
  await marco.page.goto(room);
  await say(marco.page, "/topic mine now");
  await expect(alert(marco.page)).not.toHaveText("");
  await expect(marco.page.locator(".room-topic")).toContainText("Where the plan is made");

  // a private room: somebody let in, and the room left
  const vault = await api(olga, "POST", `${W}/channels`, { slug: "vault", name: "vault", kind: "private" });
  await page.goto(`/w/${slug}/c/${vault.id}`);
  await say(page, `/invite @${marco.username}`);
  await expect(notice(page)).toHaveText("marco is in this room now.");
  await say(page, "/invite @nobody-here");
  await expect(alert(page)).toHaveText("There is nobody here called @nobody-here.");
  await marco.page.goto(`/w/${slug}/c/${vault.id}`);
  await say(marco.page, "/leave");
  await expect(marco.page).toHaveURL(new RegExp(`/w/${slug}/rooms`));
  const inside = await api(olga, "GET", `${W}/channels/${vault.id}`);
  expect((inside.members ?? []).some((m: any) => m.id === marco.id)).toBe(false);
  void general;
  await olga.context.close();
  await marco.context.close();
});
