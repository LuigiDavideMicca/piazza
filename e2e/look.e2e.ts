// 0.9: the links at the top of a room, and how piazza looks - light or
// dark, the room between messages, and more contrast - chosen once for the
// account and painted from the first byte on every device; and the theme of
// the hour, dark at night, everybody's until they choose another.
import { expect } from "@playwright/test";
import { BASE, api, person, workspace, test } from "./kit";

test("links are kept at the top of a room, by whoever may pin, and everybody in it sees them at once", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const gina = await person(browser, "gina");
  const { W, general, room } = await workspace("lk1", "Links", olga, [
    [marco, "member"],
    [gina, "guest"],
  ]);
  await api(olga, "POST", `${W}/channels/${general.id}/members`, { userId: gina.id });

  // marco has the room open: what olga keeps at its top reaches him without a reload
  await marco.page.goto(room);
  await expect(marco.page.locator("nav.room-links")).toHaveCount(0);

  const page = olga.page;
  await page.goto(room);
  await page.getByRole("button", { name: "Pinned messages" }).click();
  await page.getByRole("button", { name: "Keep a link at the top of this room" }).click();
  const editor = page.getByRole("dialog", { name: "Links at the top of this room" });
  await editor.getByLabel("Name").fill("Board");
  await editor.getByLabel(/Address/).fill("https://board.example/plan");
  // the domain it goes to is said beside the address as it is written
  await expect(editor.locator(".link-host")).toHaveText(/board\.example/);
  await editor.getByRole("button", { name: "Add a link" }).click();
  await editor.getByLabel("Name").nth(1).fill("Specs");
  await editor.getByLabel(/Address/).nth(1).fill("javascript:alert(1)");
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(editor.getByRole("alert")).toHaveText("a link starts with https:// or http://");
  await editor.getByLabel(/Address/).nth(1).fill("https://specs.example/v2");
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(editor).toHaveCount(0);

  const bar = page.locator("nav.room-links");
  await expect(bar.locator(".room-link")).toHaveText([/Board\s*board\.example/, /Specs\s*specs\.example/]);
  // an address opens in a tab of its own and is told nothing of where it was opened from
  const board = bar.getByRole("link", { name: /Board/ });
  await expect(board).toHaveAttribute("href", "https://board.example/plan");
  await expect(board).toHaveAttribute("target", "_blank");
  await expect(board).toHaveAttribute("rel", "noopener noreferrer");
  await expect(marco.page.locator("nav.room-links .room-link")).toHaveText([/Board/, /Specs/]);

  // put in another order
  await bar.getByRole("button", { name: "Change the links at the top" }).click();
  await editor.getByRole("button", { name: "Move Specs up" }).click();
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(bar.locator(".room-link .link-title")).toHaveText(["Specs", "Board"]);
  await expect(marco.page.locator("nav.room-links .link-title")).toHaveText(["Specs", "Board"]);

  // a message of the room, from its menu: in the bar, and it leads back to the message
  const said = await api(marco, "POST", `${W}/channels/${general.id}/messages`, { body: "the plan for monday, written down" });
  const message = marco.page.locator(`#m-${said.id}`);
  await message.hover();
  await message.getByRole("button", { name: "More" }).click();
  await marco.page.getByRole("menuitem", { name: "Keep it at the top of the room" }).click();
  await expect(marco.page.getByText("It is at the top of the room now.")).toBeVisible();
  await expect(bar.locator(".link-title")).toHaveText(["Specs", "Board", "the plan for monday, written down"]);
  await page.locator("nav.room-links").getByRole("button", { name: /the plan for monday/ }).click();
  await expect(page.locator(`#m-${said.id}`)).toBeInViewport();

  // a guest reads the bar and is offered nothing to change it with
  await gina.page.goto(room);
  await expect(gina.page.locator("nav.room-links .room-link")).toHaveCount(3);
  await expect(gina.page.getByRole("button", { name: "Change the links at the top" })).toHaveCount(0);
  await expect(api(gina, "PUT", `${W}/channels/${general.id}/links`, { links: [] })).rejects.toThrow(/403/);

  // taken away, one by one, until the bar is gone
  await bar.getByRole("button", { name: "Change the links at the top" }).click();
  for (const name of ["Specs", "Board", "the plan for monday, written down"]) await editor.getByRole("button", { name: `Take ${name} away` }).click();
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("nav.room-links")).toHaveCount(0);
  await expect(marco.page.locator("nav.room-links")).toHaveCount(0);
});

test("light or dark, compact and more contrast are chosen once, and every device is painted in them from its first byte", async ({ browser }) => {
  const ada = await person(browser, "ada");
  const { room } = await workspace("lk2", "Look", ada);
  const page = ada.page;
  await page.goto("/settings");
  const look = page.locator("form.look-form");

  // taken at once in this tab, before the server answers
  await look.getByLabel("Light or dark").selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await look.getByLabel("Room between messages").selectOption("compact");
  await expect(page.locator(".piazza").first()).toHaveAttribute("data-density", "compact");
  await look.getByLabel("More contrast").selectOption("more");
  await expect(page.locator(".piazza").first()).toHaveAttribute("data-contrast", "more");
  await expect(look).toContainText("Saved.");
  // the paper is the night's, and the words on it stronger
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(27, 26, 34)");

  // another browser, signed in for the first time: its first page is
  // already dark, compact and in more contrast, as the server wrote it
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await otherPage.goto("/login");
  await api({ context: other }, "POST", "/api/login", { username: ada.username, password: "correct horse battery staple" });
  const html = await (await other.request.get(BASE + room)).text();
  expect(html).toMatch(/<html[^>]*data-theme="dark"/);
  expect(html).toMatch(/class="piazza" data-density="compact" data-contrast="more"/);
  await otherPage.goto(room);
  await expect(otherPage.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(otherPage.locator(".message, .beginning").first()).toBeVisible();

  // and the tab that is open there follows a choice made here
  await look.getByLabel("Light or dark").selectOption("light");
  await expect(otherPage.locator("html")).toHaveAttribute("data-theme", "light");
  await other.close();

  // followed by the system: data-theme says so, and the page follows the colour scheme asked
  await look.getByLabel("Light or dark").selectOption("system");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(27, 26, 34)");
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).not.toBe("rgb(27, 26, 34)");

  // by the hour: no cookie of borgo's at all, and the paper is the night's
  // at night - on a device that asks for light - and light again by day,
  // without a reload. The square pinned to an hour stands for the clock
  await look.getByLabel("Light or dark").selectOption("hour");
  await expect(look).toContainText("Saved.");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "system");
  await page.evaluate(() => window.piazzaPhase!.set("notte"));
  await expect(page.locator("html")).toHaveAttribute("data-paper", "night");
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(27, 26, 34)");
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe("dark");
  await page.evaluate(() => window.piazzaPhase!.set("giorno"));
  await expect(page.locator("html")).toHaveAttribute("data-paper", "day");
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(246, 239, 225)");
  expect((await page.context().cookies()).some((c) => c.name === "borgo_theme")).toBe(false);
  // and from the first paint, after a reload at night
  await page.evaluate(() => window.piazzaPhase!.set("notte"));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-paper", "night");
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(27, 26, 34)");
  await expect(look.getByLabel("Light or dark")).toHaveValue("hour");
  // a theme chosen again is borgo's, and the hour lets go of the paper
  await look.getByLabel("Light or dark").selectOption("light");
  await expect(page.locator("html")).not.toHaveAttribute("data-paper");
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).not.toBe("rgb(27, 26, 34)");
  await page.evaluate(() => window.piazzaPhase!.set("auto"));

  // Windows' high contrast: the page still reads, and a switch still says on or off
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "How piazza looks" })).toBeVisible();
  const border = await page.locator(".switch").first().evaluate((el) => getComputedStyle(el).borderTopStyle);
  expect(border).toBe("solid");
});

test("a visitor nobody signed in, and a new account, follow the hour: dark at night from the first paint", async ({ browser }) => {
  const visitor = await browser.newContext({ colorScheme: "light" });
  const page = await visitor.newPage();
  await page.addInitScript(() => localStorage.setItem("piazza-phase", "notte"));
  await page.goto("/login");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "system");
  await expect(page.locator("html")).toHaveAttribute("data-paper", "night");
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(27, 26, 34)");
  await page.evaluate(() => window.piazzaPhase!.set("giorno"));
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(246, 239, 225)");
  await visitor.close();

  const ben = await person(browser, "ben");
  await ben.page.goto("/settings");
  await expect(ben.page.locator("form.look-form").getByLabel("Light or dark")).toHaveValue("hour");
});
