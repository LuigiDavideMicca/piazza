import { expect } from "@playwright/test";
import { api, person, workspace, test } from "./kit";

const rooms = (page: import("@playwright/test").Page) => page.locator("nav.portico section").filter({ has: page.getByRole("heading", { name: "Rooms", exact: true }) });

test("a member leaves a public room, finds it under All rooms, reads it, and joins back", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { slug, W } = await workspace("p1", "Leaving", olga, [[marco, "member"]]);
  const side = await api(olga, "POST", `${W}/channels`, { slug: "watercooler", name: "watercooler", kind: "public", topic: "anything at all" });
  await api(olga, "POST", `${W}/channels/${side.id}/messages`, { body: "the kettle is on" });
  const room = `/w/${slug}/c/${side.id}`;

  const page = marco.page;
  await page.goto(room);
  await expect(rooms(page)).toContainText("watercooler");
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toBeVisible();

  // out, by the room's own door: asked twice, and told what leaving is and is not
  await page.getByLabel("Room settings").click();
  await expect(page.locator(".door-panel")).toContainText("A public room stays readable to every member");
  await page.getByRole("button", { name: "leave this room" }).click();
  await page.getByRole("button", { name: /yes, leave: I can still read it/ }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${slug}/rooms$`));
  await expect(rooms(page)).not.toContainText("watercooler");
  await expect(rooms(page)).toContainText("general");

  // there it is, among the rooms he is not in
  const elsewhere = page.locator("#elsewhere");
  await expect(elsewhere).toContainText("Rooms you are not in");
  await expect(elsewhere).toContainText("watercooler");

  // said meanwhile: it counts nothing for him
  await api(olga, "POST", `${W}/channels/${side.id}/messages`, { body: "@channel tea is ready" });
  await page.reload();
  await expect(page.locator("nav.portico .badge")).toHaveCount(0);

  // read from outside: the words are there, the composer is not
  await elsewhere.getByRole("link", { name: /watercooler/ }).click();
  await expect(page.locator(".message").filter({ hasText: "the kettle is on" })).toBeVisible();
  await expect(page.locator(".message").filter({ hasText: "tea is ready" })).toBeVisible();
  await expect(page.locator(".room-head")).toContainText("not joined");
  await expect(page.locator(".join-note")).toContainText("You are not in this room. It is public, so you can read it");
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("How watercooler rings for you")).toBeHidden();

  // and back in, from the room itself
  await page.getByRole("button", { name: "Join watercooler" }).click();
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toBeVisible();
  await expect(rooms(page)).toContainText("watercooler");
  await expect(page.locator(".join-note")).toHaveCount(0);
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("back for the tea");
  await page.keyboard.press("Enter");
  await expect(page.locator(".message").filter({ hasText: "back for the tea" })).toBeVisible();

  // or from All rooms: left once more, joined with the button beside its name
  await api(marco, "DELETE", `${W}/channels/${side.id}/members/${marco.id}`);
  await page.goto(`/w/${slug}/rooms`);
  await page.locator("#elsewhere").getByRole("button", { name: "Join watercooler" }).click();
  await expect(page).toHaveURL(new RegExp(`/c/${side.id}$`));
  await expect(rooms(page)).toContainText("watercooler");

  // the room everybody starts in has no such door for a member
  await page.goto(`/w/${slug}`);
  await rooms(page).getByRole("link", { name: "general" }).click();
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toBeVisible();
  await expect(page.getByLabel("Room settings")).toHaveCount(0);
});

test("an admin marks the room newcomers start in, and a newcomer starts there and in general only", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const { slug, W } = await workspace("p2", "Arrivals", olga);
  const welcome = await api(olga, "POST", `${W}/channels`, { slug: "welcome", name: "welcome", kind: "public", topic: "" });
  await api(olga, "POST", `${W}/channels`, { slug: "archive-talk", name: "archive-talk", kind: "public", topic: "" });
  await api(olga, "POST", `${W}/channels`, { slug: "lunch", name: "lunch", kind: "public", topic: "" });

  const page = olga.page;
  await page.goto(`/w/${slug}/rooms`);
  await expect(page.locator("#starts")).toContainText("No room is marked for newcomers");
  await page.goto(`/w/${slug}/c/${welcome.id}`);
  await page.getByLabel("Room settings").click();
  await page.getByRole("button", { name: "start newcomers in this room", exact: true }).click();
  await expect(page.locator(".door-panel")).toContainText("stop starting newcomers in this room");
  await page.goto(`/w/${slug}/rooms`);
  await expect(page.locator("#starts")).toContainText("Newcomers start in general and in: welcome.");
  await expect(page.locator(".room-list li").filter({ hasText: "welcome" })).toContainText("newcomers start here");

  // somebody arrives, by an invite
  const nina = await person(browser, "nina");
  const { token } = await api(olga, "POST", `${W}/invites`, { role: "member" });
  await api(nina, "POST", `/api/invites/${token}/accept`);
  await nina.page.goto(`/w/${slug}/rooms`);
  const list = rooms(nina.page);
  await expect(list.locator("a.row")).toHaveCount(2);
  await expect(list).toContainText("general");
  await expect(list).toContainText("welcome");
  const elsewhere = nina.page.locator("#elsewhere");
  await expect(elsewhere.locator("li")).toHaveCount(2);
  await expect(elsewhere).toContainText("archive-talk");
  await expect(elsewhere).toContainText("lunch");

  // the owner, who was here before, is where she was
  await page.reload();
  await expect(rooms(page).locator("a.row")).toHaveCount(4);
  await expect(page.locator("#elsewhere")).toHaveCount(0);
  await page.goto(`/w/${slug}/settings`);
  await expect(page.locator("#record")).toContainText("changed #welcome: made a room newcomers start in");
});

test("the owner keeps things for the admins, and a member finds them disabled, hidden, or plain words", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { slug, W, general, room } = await workspace("p3", "Allowed", olga, [[marco, "member"]]);
  const pinned = await api(olga, "POST", `${W}/channels/${general.id}/messages`, { body: "read this first" });

  // as shipped: a member opens a room, pins, and calls the room
  const page = marco.page;
  await page.goto(`/w/${slug}/rooms`);
  await expect(page.getByRole("button", { name: "Open the room" })).toBeEnabled();
  await page.goto(room);
  await page.locator(`#m-${pinned.id}`).hover();
  await expect(page.locator(`#m-${pinned.id}`).getByRole("button", { name: "Pin", exact: true })).toBeVisible();

  // the owner's page: three of them kept for the admins
  const settings = olga.page;
  await settings.goto(`/w/${slug}/settings`);
  const panel = settings.locator("#permissions");
  await expect(panel.getByLabel("Open a public room", { exact: true })).toHaveValue("members");
  await expect(panel.getByLabel("Invite people", { exact: true })).toHaveValue("admins");
  const kept = ["Open a public room", "Pin messages", "Call a whole room with @channel and @here"];
  for (const what of kept) await panel.getByLabel(what, { exact: true }).selectOption("admins");
  await panel.getByRole("button", { name: "Set who may do what" }).click();
  await expect(panel).toContainText("Saved.");
  for (const what of kept) await expect(panel.getByLabel(what, { exact: true })).toHaveValue("admins");
  await expect(panel.getByLabel("Open a private room", { exact: true })).toHaveValue("admins");
  await expect(panel.getByLabel("Add emoji", { exact: true })).toHaveValue("admins");
  const record = settings.locator("#record");
  await expect(record).toContainText("decided that public rooms are opened by the admins");
  await expect(record).toContainText("decided that messages are pinned by the admins");
  await expect(record).toContainText("decided that @channel and @here are used by the admins");
  // what was sent as it already was is not on the record
  await expect(record).not.toContainText("private rooms are opened by");
  await expect(record).not.toContainText("invites are written by");

  // the member: the form to open a room is there, disabled, and says whose it is
  await page.goto(`/w/${slug}/rooms`);
  await expect(page.getByRole("button", { name: "Open the room" })).toBeDisabled();
  await expect(page.locator("main")).toContainText("In this workspace rooms are opened by its admins.");
  await expect(page.getByLabel("Name")).toHaveCount(0);
  // the pin is gone from a message's tools
  await page.goto(room);
  await page.locator(`#m-${pinned.id}`).hover();
  await expect(page.locator(`#m-${pinned.id}`).getByRole("button", { name: "Answer" })).toBeVisible();
  await expect(page.locator(`#m-${pinned.id}`).getByRole("button", { name: "Pin", exact: true })).toHaveCount(0);
  // the two words are not offered, and typed all the same they are plain words: sent, and he is told
  const box = page.getByRole("textbox", { name: "Message", exact: true });
  await box.fill("@chan");
  await expect(page.getByRole("option", { name: /Everyone in this room/ })).toHaveCount(0);
  await box.fill("@channel lunch is here");
  await page.keyboard.press("Enter");
  const said = page.locator(".message").filter({ hasText: "@channel lunch is here" });
  await expect(said).toBeVisible();
  await expect(said.locator(".mention")).toHaveCount(0);
  await expect(page.locator(".composer-bar")).toContainText("@channel and @here are for the admins here");
  // the api is what refuses, whatever the page shows
  const csrf = (await marco.context.cookies()).find((c) => c.name === "borgo_csrf")?.value ?? "";
  const refused = await marco.context.request.post(`${W}/channels`, { headers: { "x-csrf-token": csrf, origin: new URL(page.url()).origin }, data: { slug: "mine", name: "mine", kind: "public", topic: "" } });
  expect(refused.status()).toBe(403);

  // the owner still does all of it, and her call is a call. He is elsewhere
  // when it is made: read in the room as it is said, it would not wait
  await page.goto(`/w/${slug}/rooms`);
  await settings.goto(room);
  await settings.getByRole("textbox", { name: "Message", exact: true }).fill("@channel thank you");
  await settings.keyboard.press("Enter");
  await expect(settings.locator(".message").filter({ hasText: "@channel thank you" }).locator(".mention")).toHaveText("@channel");
  await expect(page.locator("nav.portico .badge.mention").first()).toBeVisible();
  await page.goto(`/w/${slug}/inbox`);
  await expect(page.locator(".hits")).toContainText("@channel thank you");

  // an admin reads the settings and changes none; a member has no such page
  const ada = await person(browser, "ada");
  const { token } = await api(olga, "POST", `${W}/invites`, { role: "admin" });
  await api(ada, "POST", `/api/invites/${token}/accept`);
  await ada.page.goto(`/w/${slug}/settings`);
  const read = ada.page.locator("#permissions");
  await expect(read).toContainText("The owner of the workspace decides these.");
  await expect(read.locator("select")).toHaveCount(0);
  await expect(read.locator(".permission").filter({ hasText: "Pin messages" })).toContainText("admins only");
  await page.goto(`/w/${slug}/settings`);
  await expect(page).not.toHaveURL(/settings/);
});
