import { expect } from "@playwright/test";
import { api, person, workspace, test } from "./kit";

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

test("where one is named waits in one place, and a conversation followed waits among the threads", async ({ browser }) => {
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
  await expect(thread).toHaveCount(0);
  // away from the room: an answer that arrives while its thread is open is read
  await page.goto(`/w/${slug}/saved`);
  await api(olga, "POST", `${G}/messages`, { body: "and a third from the hall", replyTo: question.id });
  // it names nobody: it waits among the threads, and not where one is named
  await page.goto(`/w/${slug}/inbox`);
  await expect(page.locator(".hits")).not.toContainText("and a third from the hall");
  await expect(page.locator('nav.portico a[href$="/threads"] .badge')).toHaveText("1");
  await page.goto(`/w/${slug}/threads`);
  await expect(page.locator(".thread-list")).toContainText("and a third from the hall");
  // marked read from the page, it stays listed and waits no more
  await page.getByRole("button", { name: "Mark all as read" }).click();
  await expect(page.locator(".thread-list > li")).toHaveCount(1);
  await expect(page.locator(".thread-list .badge")).toHaveCount(0);
  await expect(page.locator('nav.portico a[href$="/threads"] .badge')).toHaveCount(0);
  // an answer that names him waits where he is named, and is not counted twice
  await api(olga, "POST", `${G}/messages`, { body: `@${marco.username} and you, the lamps`, replyTo: question.id });
  await page.goto(`/w/${slug}/inbox`);
  await expect(page.locator(".hits")).toContainText("and you, the lamps");
  await expect(page.locator('nav.portico a[href$="/threads"] .badge')).toHaveCount(0);
  await page.locator(".hits a", { hasText: "and you, the lamps" }).click();
  await expect(page.getByRole("dialog", { name: "Thread" })).toContainText("and you, the lamps");
  // opened, the thread is read: asked of the api, so that leaving the page does not race it
  await expect.poll(async () => (await api(marco, "GET", `${W}/inbox`)).items.length).toBe(0);
  await page.goto(`/w/${slug}/inbox`);
  await expect(page.locator(".hits")).not.toContainText("and you, the lamps");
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

// a thread as a place: what is written in it stays in it
test("an answer stays in its thread: the room shows how many, whoever follows finds it unread, and it can be said in the room as well", async ({ browser }) => {
  test.setTimeout(90_000);
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { slug, W, general, room } = await workspace("e7", "Ensemble", olga, [[marco, "member"]]);
  const G = `${W}/channels/${general.id}`;
  const question = await api(olga, "POST", `${G}/messages`, { body: "who brings the stands?" });
  await olga.page.goto(room);
  const page = marco.page;
  await page.goto(room);

  // answering opens the thread, with a field of its own
  const asked = page.locator(`#m-${question.id}`);
  await asked.hover();
  await asked.getByRole("button", { name: "Answer", exact: true }).click();
  const thread = page.getByRole("dialog", { name: "Thread" });
  await expect(thread).toBeVisible();
  const field = thread.getByRole("textbox", { name: "Message" });
  await expect(field).toBeFocused();
  await expect(thread.getByLabel("also say it in the room")).not.toBeChecked();
  await field.fill("I can bring two");
  await field.press("Enter");
  await expect(thread.locator(".thread-scroll")).toContainText("I can bring two");
  // it is not in the room's flow: the room says how many answers, and when the last
  await expect(page.locator(".messages")).not.toContainText("I can bring two");
  await expect(asked.locator(".answers")).toContainText("1 answer");
  await expect(asked.locator(".answers")).toContainText("last at");
  await expect(asked.locator(".answers .tile")).toHaveCount(1);

  // whoever said the message follows its thread: the count arrives, unread, and the room stays read
  const hers = olga.page.locator(`#m-${question.id} .answers`);
  await expect(hers).toContainText("1 answer");
  await expect(hers).toContainText("1 new");
  await expect(olga.page.locator(".messages")).not.toContainText("I can bring two");
  const badge = olga.page.locator('nav.portico a[href$="/threads"] .badge');
  await expect(badge).toHaveText("1");

  // the page of threads lists it, with its last answer, and opens it
  await olga.page.goto(`/w/${slug}/threads`);
  await expect(olga.page.locator("h1")).toHaveText("Threads");
  await expect(olga.page.locator(`a.row[href$="/c/${general.id}"]`)).not.toHaveClass(/unread/);
  const listed = olga.page.locator(".thread-list > li");
  await expect(listed).toHaveCount(1);
  await expect(listed).toContainText("who brings the stands?");
  await expect(listed).toContainText("I can bring two");
  await expect(listed).toContainText("1 new");
  await listed.locator("a").first().click();
  const hersThread = olga.page.getByRole("dialog", { name: "Thread" });
  await expect(hersThread).toContainText("I can bring two");
  await expect(hersThread).toContainText("new since you were here");
  // opened, it is read
  await expect(badge).toHaveCount(0);
  await expect(olga.page.locator(`#m-${question.id} .answers .badge`)).toHaveCount(0);

  // said in the room as well, once: there with what it answers, and in the thread of whoever has it open
  const hersField = hersThread.getByRole("textbox", { name: "Message" });
  await hersField.fill("bring three, and I say so to everyone");
  await hersThread.getByLabel("also say it in the room").check();
  await hersField.press("Enter");
  await expect(olga.page.locator(".messages")).toContainText("bring three, and I say so to everyone");
  await expect(hersThread.getByLabel("also say it in the room")).not.toBeChecked();
  await expect(thread.locator(".thread-scroll")).toContainText("bring three, and I say so to everyone");
  await expect(page.locator(".messages")).toContainText("bring three, and I say so to everyone");
  await expect(asked.locator(".answers")).toContainText("2 answers");
  // in the room it leads to its thread
  await hersThread.getByRole("button", { name: "Close the thread" }).click();
  await expect(hersThread).toHaveCount(0);
  await olga.page.locator(".messages .message", { hasText: "bring three" }).locator(".quote").click();
  await expect(hersThread).toBeVisible();

  // an answer is edited, reacted to and deleted in the thread as a message is in the room
  const first = (await api(marco, "GET", `${G}/messages/${question.id}/thread`)).answers[0];
  const his = thread.locator(`#t-${first.id}`);
  await his.hover();
  await his.getByRole("button", { name: "Edit", exact: true }).click();
  await his.getByRole("textbox", { name: "Edit message" }).fill("I can bring four");
  await his.getByRole("button", { name: "Save" }).click();
  const theirs = hersThread.locator(`#t-${first.id}`);
  await expect(theirs).toContainText("I can bring four");
  await theirs.hover();
  await theirs.locator(".tools .glyph").first().click();
  await expect(his.locator(".reaction").first()).toContainText("1");
  await expect(page.locator(".messages")).not.toContainText("I can bring four");
  await his.hover();
  await his.getByRole("button", { name: "Delete", exact: true }).click();
  await his.getByRole("button", { name: "delete it" }).click();
  await expect(hersThread).not.toContainText("I can bring four");
  await expect(olga.page.locator(`#m-${question.id} .answers`)).toContainText("1 answer");

  // by address: a link to an answer that stayed in its thread opens the thread at it
  const apart = await api(marco, "POST", `${G}/messages`, { body: "said apart, and linked to", replyTo: question.id });
  await olga.page.goto(`/w/${slug}/saved`);
  await olga.page.goto(`${room}#m-${apart.id}`);
  await expect(olga.page.getByRole("dialog", { name: "Thread" }).locator(`#t-${apart.id}`)).toBeVisible();
  await expect(olga.page.locator(".messages")).not.toContainText("said apart, and linked to");

  // a message deleted with answers under it stays as the place they hang from
  await api(olga, "DELETE", `${G}/messages/${question.id}`);
  await expect(asked).toContainText("This message was deleted.");
  await expect(asked).not.toContainText("who brings the stands?");
  await expect(asked.locator(".answers")).toContainText("2 answers");
});
