import { expect } from "@playwright/test";
import { api, person, workspace, test } from "./kit";

test("search narrows by who and where, and files have a page of their own", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { slug, W, general } = await workspace("f1", "Find", olga, [[marco, "member"]]);
  const G = `${W}/channels/${general.id}`;
  await api(olga, "POST", `${G}/messages`, { body: "the budget for march" });
  await api(marco, "POST", `${G}/messages`, { body: "the budget is late" });

  const page = olga.page;
  // a file, sent through the composer as a person sends one
  await page.goto(`/w/${slug}/c/${general.id}`);
  await page.locator('.composer input[type="file"]').setInputFiles({ name: "budget-march.txt", mimeType: "text/plain", buffer: Buffer.from("numbers") });
  await expect(page.locator(".composer")).toContainText("budget-march.txt");
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("the sheet");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.locator(".message").last()).toContainText("budget-march.txt");

  await page.goto(`/w/${slug}/search?q=${encodeURIComponent("budget")}`);
  await expect(page.locator("ul.hits > li")).toHaveCount(2);
  await expect(page.locator(".found-files")).toContainText("budget-march.txt");
  await page.getByLabel("Words to look for").fill(`budget from:${marco.username}`);
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.locator("ul.hits > li")).toHaveCount(1);
  await expect(page.locator("ul.hits mark")).toHaveText("budget");
  await page.getByLabel("Words to look for").fill("marco");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.locator(".found-people")).toContainText(`@${marco.username}`);

  // words between quotes are found in a row, and marked as one
  await page.getByLabel("Words to look for").fill('"budget is" late');
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.locator("ul.hits > li")).toHaveCount(1);
  await expect(page.locator("ul.hits mark")).toHaveText(["budget is", "late"]);

  // the best match first, or the newest: the page offers both, and the choice is a word of the search
  await api(marco, "POST", `${G}/messages`, { body: "budgets, again" });
  await page.getByLabel("Words to look for").fill("budget");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.locator("ul.hits > li")).toHaveCount(3);
  await expect(page.getByRole("link", { name: "Best match first" })).toHaveAttribute("aria-current", "true");
  await expect(page.locator("ul.hits > li").last()).toContainText("budgets, again");
  await page.getByRole("link", { name: "Newest first" }).click();
  await expect(page).toHaveURL(/q=budget(\+|%20)sort%3Anew/);
  await expect(page.getByLabel("Words to look for")).toHaveValue("budget sort:new");
  await expect(page.getByRole("link", { name: "Newest first" })).toHaveAttribute("aria-current", "true");
  await expect(page.locator("ul.hits > li").first()).toContainText("budgets, again");
  await page.getByRole("link", { name: "Best match first" }).click();
  await expect(page.getByLabel("Words to look for")).toHaveValue("budget");

  // two characters of Chinese, deep in a long message: found, marked, and shown around where they are
  await api(olga, "POST", `${G}/messages`, { body: `${"前言".repeat(150)}明天的预算会议改到三点${"后记".repeat(150)}` });
  await page.goto(`/w/${slug}/search?q=${encodeURIComponent("预算")}`);
  await expect(page.locator("ul.hits > li")).toHaveCount(1);
  await expect(page.locator("ul.hits mark")).toHaveText("预算");
  await expect(page.locator("ul.hits .hit-body")).toContainText("明天的预算会议改到三点");
  await expect(page.locator("ul.hits .hit-body")).toHaveText(/^….*前言明天的预算会议改到三点后记.*…$/);
  // one character is a search
  await page.getByLabel("Words to look for").fill("算");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.locator("ul.hits mark")).toHaveText("算");

  await page.goto(`/w/${slug}/files`);
  await expect(page.locator(".file-rows li")).toHaveCount(1);
  await expect(page.locator(".file-rows")).toContainText("olga · #general");
  await page.locator(".file-rows").getByRole("link", { name: "where it was said" }).click();
  await expect(page).toHaveURL(/#m-\d+$/);
});
