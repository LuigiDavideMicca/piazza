import { expect, test } from "@playwright/test";
import { api, person, workspace } from "./kit";

// what 0.4 adds to a message's tools, as somebody uses them
test("a message is kept, carried, put back among the unread, and shows what it said before", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { slug, W, general, room } = await workspace("e2", "Ensemble", olga, [[marco, "member"]]);
  const G = `${W}/channels/${general.id}`;
  const said = await api(marco, "POST", `${G}/messages`, { body: "the rehearsal is at nine" });
  await api(marco, "PATCH", `${G}/messages/${said.id}`, { body: "the rehearsal is at ten" });
  const side = await api(olga, "POST", `${W}/channels`, { slug: "strings", name: "strings", kind: "public", topic: "" });

  const page = olga.page;
  await page.goto(room);
  const message = page.locator(`#m-${said.id}`);
  await expect(message).toContainText("the rehearsal is at ten");

  // kept for later: marked on the message, listed on its own page
  await message.hover();
  await message.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Keep for later" }).click();
  await expect(message).toContainText("kept for later");
  await page.goto(`/w/${slug}/saved`);
  await expect(page.locator(".hits")).toContainText("the rehearsal is at ten");
  await page.locator(".hits a").first().click();
  await expect(page).toHaveURL(new RegExp(`/c/${general.id}#m-${said.id}$`));
  await expect(page.locator(`#m-${said.id}`)).toContainText("kept for later");

  // what it said before
  await page.locator(`#m-${said.id}`).hover();
  await page.locator(`#m-${said.id}`).getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "What it said before" }).click();
  await expect(page.locator(".popover.more .past")).toContainText("the rehearsal is at nine");
  await page.keyboard.press("Escape");

  // carried to another room, with a word
  await page.locator(`#m-${said.id}`).hover();
  await page.locator(`#m-${said.id}`).getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Carry to another room" }).click();
  await page.locator(".popover.more select").selectOption(String(side.id));
  await page.locator(".popover.more input[type=text]").fill("strings, note the time");
  await page.getByRole("button", { name: "Carry it there" }).click();
  await expect(page.locator(".popover.more")).toContainText("carried");
  await page.goto(`/w/${slug}/c/${side.id}`);
  const carried = page.locator(".message").last();
  await expect(carried).toContainText("strings, note the time");
  await expect(carried.locator(".carried")).toContainText("marco, in #general");
  await expect(carried.locator(".carried")).toContainText("the rehearsal is at ten");

  // unread from here: the room is among the unread again in the frame
  await page.goto(room);
  await page.locator(`#m-${said.id}`).hover();
  await page.locator(`#m-${said.id}`).getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Unread from here" }).click();
  // the menu closes when the room has been put back
  await expect(page.locator(".popover.more")).toHaveCount(0);
  await page.goto(`/w/${slug}/people`);
  await expect(page.locator(`a.row[href$="/c/${general.id}"]`)).toHaveClass(/unread/);
});

test("where one is named waits in one place, and a conversation can be followed", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { slug, W, general, room } = await workspace("e3", "Ensemble", olga, [[marco, "member"]]);
  const G = `${W}/channels/${general.id}`;
  const question = await api(olga, "POST", `${G}/messages`, { body: "who brings the stands?" });
  await api(olga, "POST", `${G}/messages`, { body: `@${marco.username} can you bring the scores?` });

  const page = marco.page;
  await page.goto(`/w/${slug}/inbox`);
  await expect(page.locator("h1")).toHaveText("Waiting for you");
  await expect(page.locator(".hits")).toContainText("can you bring the scores?");
  await expect(page.locator(".hits li")).toHaveCount(1);

  // following a conversation one has not answered
  await page.goto(room);
  await api(olga, "POST", `${G}/messages`, { body: "I can bring two", replyTo: question.id });
  await page.reload();
  await page.locator(`#m-${question.id}`).getByRole("button", { name: /answer/i }).first().click();
  const thread = page.getByRole("dialog", { name: "Thread" });
  await expect(thread).toContainText("New answers here do not reach you.");
  await thread.getByRole("button", { name: "follow it" }).click();
  await expect(thread).toContainText("You hear of new answers here.");
  await page.keyboard.press("Escape");
  await api(olga, "POST", `${G}/messages`, { body: "and a third from the hall", replyTo: question.id });
  await page.goto(`/w/${slug}/inbox`);
  await expect(page.locator(".hits")).toContainText("and a third from the hall");
});

test("a message's grammar: lists, headings, coloured code and :shortcodes:", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const { W, general, room } = await workspace("e4", "Ensemble", olga);
  const said = await api(olga, "POST", `${W}/channels/${general.id}/messages`, {
    body: "## Friday\n- tune\n- **play**\n\n1. first\n2. second\n\n```go\n// count\nreturn 12\n```\ndone :tada:",
  });
  const page = olga.page;
  await page.goto(room);
  const body = page.locator(`#m-${said.id} .body`);
  await expect(body.getByRole("heading", { name: "Friday" })).toBeVisible();
  await expect(body.locator("ul > li")).toHaveText(["tune", "play"]);
  await expect(body.locator("ol > li")).toHaveText(["first", "second"]);
  await expect(body.locator("pre")).toHaveAttribute("data-lang", "go");
  await expect(body.locator("pre .tok-comment")).toHaveText("// count");
  await expect(body.locator("pre .tok-keyword")).toHaveText("return");
  await expect(body.locator("pre .tok-number")).toHaveText("12");
  await expect(body).toContainText("done 🎉");
  // the code itself is what was written
  expect(await body.locator("pre code").textContent()).toBe("// count\nreturn 12");
});
