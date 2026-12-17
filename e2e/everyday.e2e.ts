// The everyday things of 0.8 on a desk: a workspace's own picture as a
// reaction, every room read at once, somebody added to a conversation, a
// table in a message, and a word found without its accents.
import { expect, type Page } from "@playwright/test";
import { BASE, api, person, png, test, workspace, type Person } from "./kit";

async function addPicture(owner: Person, W: string, name: string) {
  const csrf = (await owner.context.cookies(BASE)).find((c) => c.name === "borgo_csrf")?.value ?? "";
  const res = await owner.context.request.post(BASE + `${W}/emoji`, {
    headers: { origin: BASE, "x-csrf-token": csrf },
    multipart: { name, file: { name: "p.png", mimeType: "image/png", buffer: png(8, 8) } },
  });
  if (!res.ok()) throw new Error(`emoji: ${res.status()} ${await res.text()}`);
}

const side = (page: Page) => page.locator("nav.portico");

test("a workspace's own picture is a reaction, picked from the picker and seen by the room", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { W, general, room } = await workspace("evr", "Reactions", olga, [[marco, "member"]]);
  await addPicture(olga, W, "ourparrot");
  const said = await api(olga, "POST", `${W}/channels/${general.id}/messages`, { body: "the release is out" });

  await marco.page.goto(room);
  await olga.page.goto(room);
  const message = marco.page.locator(`#m-${said.id}`);
  await message.hover();
  await message.getByRole("button", { name: "React", exact: true }).click();
  const picker = marco.page.getByRole("dialog", { name: "Pick an emoji" });
  await expect(picker.getByRole("heading", { name: "This workspace's" })).toBeVisible();
  await picker.getByRole("button", { name: ":ourparrot:" }).first().click();
  const mine = message.getByRole("button", { name: ":ourparrot:, 1" });
  await expect(mine).toBeVisible();
  await expect(mine.locator("img")).toHaveAttribute("alt", ":ourparrot:");
  // the room sees it as it happens
  await expect(olga.page.locator(`#m-${said.id}`).getByRole("button", { name: ":ourparrot:, 1" })).toBeVisible();

  // found by its name in the picker's search, and kept among the recent
  await message.hover();
  await message.getByRole("button", { name: "React", exact: true }).click();
  await picker.getByRole("searchbox").fill("parrot");
  await expect(picker.getByRole("button", { name: ":ourparrot:" })).toBeVisible();
  await marco.page.keyboard.press("Escape");

  // removed by the workspace, the reaction stays as its name, and is taken back
  await api(olga, "DELETE", `${W}/emoji/ourparrot`);
  await marco.page.reload();
  const gone = marco.page.locator(`#m-${said.id}`).getByRole("button", { name: ":ourparrot:, 1" });
  await expect(gone.locator(".glyph.gone")).toHaveText(":ourparrot:");
  await gone.click();
  await expect(gone).toHaveCount(0);
});

test("every room is read at once, from the sidebar, from the keys, and in every workspace", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { slug, W, general, room } = await workspace("evm", "Holiday", olga, [[marco, "member"]]);
  const news = await api(olga, "POST", `${W}/channels`, { slug: "news", name: "news", kind: "public", topic: "" });
  const other = await workspace("evm2", "Elsewhere", olga, [[marco, "member"]]);
  const fill = async () => {
    for (let i = 0; i < 2; i++) {
      await api(olga, "POST", `${W}/channels/${news.id}/messages`, { body: `news ${i}` });
      await api(olga, "POST", `${other.W}/channels/${other.general.id}/messages`, { body: `elsewhere ${i}` });
    }
  };
  await fill();
  const page = marco.page;
  const tab = await marco.context.newPage();
  await page.goto(`/w/${slug}/rooms`);
  await tab.goto(`/w/${slug}/rooms`);
  const newsRow = (p: Page) => side(p).locator("a.row", { hasText: "news" });
  // the number the eye reads on the badge, without the word kept for a screen reader
  const seen = (p: Page) =>
    newsRow(p)
      .locator(".badge")
      .evaluate((el) => [...el.childNodes].filter((n) => !(n instanceof Element && n.classList.contains("sr-only"))).map((n) => n.textContent).join("").trim(), undefined, { timeout: 2000 })
      .catch(() => "");
  await expect.poll(() => seen(page)).toBe("2");
  await side(page).getByRole("button", { name: /Mark every room read/ }).click();
  await expect(newsRow(page).locator(".badge")).toHaveCount(0);
  // the other tab hears of it
  await expect(newsRow(tab).locator(".badge")).toHaveCount(0);
  await expect(side(page).getByRole("button", { name: /Mark every room read/ })).toHaveCount(0);

  // Shift Esc does the same
  await fill();
  await expect.poll(() => seen(page)).toBe("2");
  await page.locator("main, .stage").first().click({ position: { x: 5, y: 5 } }).catch(() => {});
  await page.keyboard.press("Shift+Escape");
  await expect(newsRow(page).locator(".badge")).toHaveCount(0);
  await expect(page.locator("kbd", { hasText: "Shift Esc" })).toHaveCount(0);

  // the list of workspaces reads every one of them
  await page.goto("/app");
  await page.getByRole("button", { name: "Mark every room read, in every workspace" }).click();
  await expect(page.getByRole("status")).toContainText(/1 room read|rooms read/);
  const elsewhere = await api(marco, "GET", other.W);
  expect((elsewhere.channels as Array<{ unread: number }>).every((c) => c.unread === 0)).toBe(true);
  await page.goto(room);
  await expect(side(page).getByRole("button", { name: /Mark every room read/ })).toHaveCount(0);
});

test("somebody added to a conversation is in a new one, and reads nothing of the old", async ({ browser }) => {
  const marco = await person(browser, "marco");
  const nina = await person(browser, "nina");
  const ada = await person(browser, "ada");
  const { W } = await workspace("evd", "Together", marco, [[nina, "member"], [ada, "member"]]);
  const pair = await api(marco, "POST", `${W}/dms`, { userId: nina.id });
  const whispered = "only for the two of us";
  await api(marco, "POST", `${W}/channels/${pair.id}/messages`, { body: whispered });
  const page = marco.page;
  await page.goto(`/w/${W.split("/").pop()}/c/${pair.id}`);
  await expect(page.locator(".messages")).toContainText(whispered);
  await page.getByLabel("Room settings").click();
  const door = page.locator(".door-panel");
  await expect(door.getByRole("heading", { name: "In this conversation" })).toBeVisible();
  await expect(door).toContainText("whoever you add does not read it");
  await door.getByRole("checkbox", { name: /ada/ }).check();
  await door.getByRole("button", { name: "Open the new conversation" }).click();
  await expect(page).not.toHaveURL(new RegExp(`/c/${pair.id}$`));
  await expect(page.locator(".beginning")).toContainText("somebody added later is in a new conversation");
  await expect(page.locator(".messages")).not.toContainText(whispered);
  await expect(page.locator(".room-head h1")).toContainText("ada");
  // ada is in it, and finds nothing of the two
  const three = Number(new URL(page.url()).pathname.split("/").pop());
  await ada.page.goto(`/w/${W.split("/").pop()}/c/${three}`);
  await expect(ada.page.locator(".beginning")).toBeVisible();
  await expect(ada.page.locator(".messages")).not.toContainText(whispered);
});

test("a table in a message, and a word found without its accents", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const { slug, W, general, room } = await workspace("evt", "Tables", olga);
  const body = "the plan:\n| Who | When | Hours |\n| :-- | :-: | --: |\n| **Ada** | Monday | 4 |\n| Piero | Friday | 12 |";
  const said = await api(olga, "POST", `${W}/channels/${general.id}/messages`, { body });
  await olga.page.goto(room);
  const table = olga.page.locator(`#m-${said.id} .table-wrap table`);
  await expect(table.locator("th")).toHaveText(["Who", "When", "Hours"]);
  await expect(table.locator("tbody tr")).toHaveCount(2);
  await expect(table.locator("tbody tr").first().locator("td strong, td b").first()).toHaveText("Ada");
  await expect(table.locator("td.lean-right").first()).toHaveText("4");
  await expect(table.locator("th.lean-center")).toHaveText("When");
  await expect(olga.page.getByRole("region", { name: "A table" })).toBeVisible();

  await api(olga, "POST", `${W}/channels/${general.id}/messages`, { body: "Perché no? La acción de mañana." });
  await olga.page.goto(`/w/${slug}/search?q=${encodeURIComponent("perche manana")}`);
  await expect(olga.page.locator("mark").first()).toHaveText("Perché");
  await expect(olga.page.locator("mark", { hasText: "mañana" })).toBeVisible();
});
