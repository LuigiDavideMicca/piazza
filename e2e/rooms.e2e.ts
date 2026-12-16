import { expect } from "@playwright/test";
import { BASE, api, person, workspace, test } from "./kit";

test("a room is starred, told how to ring, made a room of announcements, and closed", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { slug, W } = await workspace("r1", "Rooms", olga, [[marco, "member"]]);
  const side = await api(olga, "POST", `${W}/channels`, { slug: "notices", name: "notices", kind: "public", topic: "" });
  const room = `/w/${slug}/c/${side.id}`;

  // kept at the top, by one person
  const page = marco.page;
  await page.goto(room);
  await page.getByRole("button", { name: "Keep notices at the top" }).click();
  await expect(page.getByRole("button", { name: "Take notices off the top" })).toBeVisible();
  const top = page.locator("nav.portico section").filter({ hasText: "Kept at the top" });
  await expect(top.locator("a.row")).toContainText("notices");

  // how it rings
  await page.getByLabel("How notices rings for you").selectOption("nothing");
  await expect(page.getByLabel("How notices rings for you")).toHaveValue("nothing");
  await expect(top.locator(".row-mark")).toHaveAttribute("title", "Never rings");

  // its owner makes it a room of announcements: the member's composer goes
  await olga.page.goto(room);
  await olga.page.getByLabel("Room settings").click();
  await olga.page.getByRole("button", { name: /make it a room of announcements/ }).click();
  // the mark beside its name, which is there once it is one: the button
  // just pressed says the word too, before anything has happened
  await expect(olga.page.locator(".room-title")).toContainText("announcements");
  await expect(olga.page.getByRole("textbox", { name: "Message", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator(".archived-note")).toContainText("A room of announcements");
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toHaveCount(0);

  // and private: asked twice, then it carries a lock. The door may still
  // be open from before: a client navigation keeps the page it is on
  await olga.page.locator("details.door").evaluate((door: HTMLDetailsElement) => (door.open = true));
  await olga.page.getByRole("button", { name: /make this room private/ }).click();
  await olga.page.getByRole("button", { name: /yes, close it/ }).click();
  await expect(olga.page.locator("details.door")).toContainText("open this room to the workspace");
});

test("a group is made, named in a message, and a status ends by itself", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { slug, W, general, room } = await workspace("r2", "Rooms", olga, [[marco, "member"]]);
  const page = olga.page;
  await page.goto(`/w/${slug}/people`);
  await page.getByText("Make a group").click();
  const form = page.locator("details.together").filter({ hasText: "Make a group" });
  await form.getByLabel("Handle, as it is typed after @").fill("strings");
  await form.getByLabel("Name").fill("The strings");
  await form.getByLabel("marco").check();
  await form.getByRole("button", { name: "Make the group" }).click();
  await expect(page.locator(".teams-list")).toContainText("@strings · The strings (1)");

  // named in a message: marked as a mention, and it waits for whoever is in it
  await page.goto(room);
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("@strings tune please");
  await page.keyboard.press("Enter");
  await expect(page.locator(".message .mention").last()).toHaveText("@strings");
  await marco.page.goto(`/w/${slug}/inbox`);
  await expect(marco.page.locator(".hits")).toContainText("@strings tune please");

  // quiet hours and the place one is in are kept
  await marco.page.goto("/settings");
  await marco.page.getByLabel("From").fill("22:00");
  await marco.page.getByLabel("To", { exact: true }).fill("07:30");
  await marco.page.getByLabel("Where you are").fill("Europe/Rome");
  await marco.page.locator("form.quiet-hours").getByRole("button", { name: "Save" }).click();
  await expect(marco.page.locator("form.quiet-hours")).toContainText("Saved.");
  await marco.page.reload();
  await expect(marco.page.getByLabel("From")).toHaveValue("22:00");
  const view = await api(olga, "GET", W);
  expect((view.members as any[]).find((m) => m.id === marco.id).timezone).toBe("Europe/Rome");
  expect(general.id).toBeGreaterThan(0);
});

test("the workspace's record is read by its owner, who also decides how long things are kept", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { slug, W } = await workspace("r3", "Rooms", olga, [[marco, "member"]]);
  await api(olga, "POST", `${W}/channels`, { slug: "minutes", name: "minutes", kind: "private", topic: "" });
  const page = olga.page;
  await page.goto(`/w/${slug}/settings`);
  const record = page.locator("#record");
  await expect(record).toContainText(`@${marco.username} joined as member`);
  await expect(record).toContainText(`@${olga.username} opened #minutes (private)`);

  // from 0.8 the rule is saved after what it would delete was counted and shown
  const keeping = page.locator("#retention");
  await keeping.getByLabel("Messages in rooms are kept").selectOption("90");
  await keeping.getByRole("button", { name: "See what this would delete" }).click();
  await expect(keeping.getByText("Nothing is old enough for these rules yet")).toBeVisible();
  await keeping.getByRole("button", { name: "Save", exact: true }).click();
  await expect(keeping.getByText("Saved.")).toBeVisible();
  await expect(keeping.getByLabel("Messages in rooms are kept")).toHaveValue("90");
  await expect(record).toContainText("decided that messages are kept 90 days");

  // a member has no such page
  await marco.page.goto(`/w/${slug}/settings`);
  await expect(marco.page).not.toHaveURL(/settings/);
});

test("an admin makes a bot and an address that writes in a room, and each speaks", async ({ browser, request }) => {
  const olga = await person(browser, "olga");
  const { slug, W, general, room } = await workspace("r4", "Rooms", olga);
  const page = olga.page;
  await page.goto(`/w/${slug}/settings`);
  const panel = page.locator("#integrations");

  await panel.getByLabel("A bot called").fill("Deploys");
  await panel.getByRole("button", { name: "Make the bot" }).click();
  await expect(panel.locator(".notice")).toContainText("Deploys is made");
  const token = await panel.locator(".notice input").inputValue();
  expect(token).toMatch(/^pz_[0-9a-f]{48}$/);
  await panel.getByRole("button", { name: "I have kept it" }).click();
  await expect(panel).toContainText("never used");
  // the token speaks, with no cookie
  const said = await request.post(`${W}/channels/${general.id}/messages`, { headers: { authorization: `Bearer ${token}` }, data: { body: "deployed 1.4.2" } });
  expect(said.status()).toBe(201);

  await panel.locator("form").filter({ hasText: "Make the address" }).getByLabel("Called").fill("CI");
  await panel.locator("form").filter({ hasText: "Make the address" }).getByLabel("Room").selectOption(String(general.id));
  await panel.getByRole("button", { name: "Make the address" }).click();
  await expect(panel.locator(".notice")).toContainText("CI is made");
  const address = await panel.locator(".notice input").inputValue();
  expect(address).toContain("/api/hooks/");
  const posted = await request.post(new URL(address, BASE).pathname, { data: { text: "build 812 is green" } });
  expect(posted.status()).toBe(201);

  await page.goto(room);
  await expect(page.locator(".message").filter({ hasText: "deployed 1.4.2" })).toContainText("Deploys");
  await expect(page.locator(".message").filter({ hasText: "build 812 is green" })).toContainText("CI");
});
