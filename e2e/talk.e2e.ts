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
  // away from the room: an answer that arrives while it is being read is read
  await page.goto(`/w/${slug}/saved`);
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

test("the room is asked a question, and a message is kept for a time ahead", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { slug, room } = await workspace("e5", "Ensemble", olga, [[marco, "member"]]);
  const page = olga.page;
  await page.goto(room);

  // a question with choices
  await page.getByRole("button", { name: "Ask the room" }).click();
  const ask = page.getByRole("dialog", { name: "Ask the room" });
  await ask.getByLabel("The question").fill("Which evening?");
  await ask.getByLabel("Choice 1").fill("Tuesday");
  await ask.getByLabel("Choice 2").fill("Thursday");
  await ask.getByRole("button", { name: "Ask" }).click();
  const poll = page.locator(".message .poll").last();
  await expect(poll.getByRole("button", { name: /Tuesday/ })).toBeVisible();

  // somebody else chooses; this page sees the count move without a reload
  await marco.page.goto(room);
  await marco.page.locator(".poll").getByRole("button", { name: /Thursday/ }).click();
  await expect(marco.page.locator(".poll").getByRole("button", { name: /Thursday/ })).toHaveAttribute("aria-pressed", "true");
  await expect(poll.getByRole("button", { name: /Thursday/ }).locator(".count")).toHaveText("1");
  await expect(poll).toContainText("1 person chose");
  await poll.getByRole("button", { name: "close it" }).click();
  await expect(poll).toContainText("closed");
  await expect(marco.page.locator(".poll").getByRole("button", { name: /Tuesday/ })).toBeDisabled();

  // kept for later from the composer, listed under Later, and let go there
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("the hall is booked");
  await page.getByRole("button", { name: "Send later" }).click();
  const later = page.getByRole("dialog", { name: "Send later" });
  await later.getByRole("button", { name: "in an hour" }).click();
  await later.getByRole("button", { name: "Keep it for then" }).click();
  await expect(later).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toHaveValue("");
  await page.goto(`/w/${slug}/later`);
  await expect(page.locator(".later-list")).toContainText("the hall is booked");
  await page.getByRole("button", { name: "let it go" }).click();
  await expect(page.locator("main")).toContainText("Nothing. The clock beside the composer");

  // a reminder of one's own
  await page.getByLabel("Remind me to").fill("call the notary");
  const tomorrow = new Date(Date.now() + 86_400_000);
  const two = (n: number) => String(n).padStart(2, "0");
  await page.getByLabel("At").fill(`${tomorrow.getFullYear()}-${two(tomorrow.getMonth() + 1)}-${two(tomorrow.getDate())}T09:00`);
  await page.getByRole("button", { name: "Remind me", exact: true }).click();
  await expect(page.locator("main")).toContainText("call the notary");
});

test("a word somebody asked to be called by makes a message wait for them", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { slug, W, general } = await workspace("e6", "Ensemble", olga, [[marco, "member"]]);
  const page = marco.page;
  await page.goto(`/w/${slug}/inbox`);
  await page.getByText("Words that call you").click();
  await page.getByRole("textbox").fill("invoice, purchase order");
  await page.getByRole("button", { name: "Save" }).click();
  // saved, not merely typed: the field holds the words before the server does
  await expect.poll(async () => (await api(marco, "GET", `${W}/keywords`)).words).toEqual(["invoice", "purchase order"]);
  await expect(page.getByRole("textbox")).toHaveValue("invoice, purchase order");
  await api(olga, "POST", `${W}/channels/${general.id}/messages`, { body: "the invoice is in" });
  await page.reload();
  await expect(page.locator(".hits")).toContainText("the invoice is in");
});
