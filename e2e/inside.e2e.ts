// Search inside files, as a person uses it: a file sent through the
// composer is found by a word inside it, with the piece of its words around
// that word marked; somebody outside its room does not find it.
import { expect, test } from "@playwright/test";
import { api, person, run, workspace } from "./kit";

test("a file is found by the words inside it, with the piece around them, and only by who may read its room", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { slug, W } = await workspace("in1", "Inside", olga, [[marco, "member"]]);
  const room = (await api(olga, "POST", `${W}/channels`, { slug: "vault", name: "vault", kind: "private" })).id as number;
  const word = `marimba${run}`;

  const page = olga.page;
  await page.goto(`/w/${slug}/c/${room}`);
  await page.locator('.composer input[type="file"]').setInputFiles({
    name: "plan.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(`Notes for the year.\n\nThe ${word} budget is approved, with the rest of the plan after it.`),
  });
  await expect(page.locator(".composer .pending")).toContainText("plan.txt");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.locator(".message").last()).toContainText("plan.txt");

  // read by the queue a moment after: the search is asked again until it is
  await expect
    .poll(async () => {
      await page.goto(`/w/${slug}/search?q=${encodeURIComponent(word)}`);
      return page.locator(".found-files li").count();
    }, { timeout: 20_000 })
    .toBe(1);
  const found = page.locator(".found-files li");
  await expect(found).toContainText("plan.txt");
  await expect(found.locator(".file-snippet")).toContainText("budget is approved");
  await expect(found.locator(".file-snippet mark")).toHaveText(word);
  await expect(page.locator(".search-hint").last()).toContainText("by the words inside a pdf");

  // outside the private room: nothing
  await marco.page.goto(`/w/${slug}/search?q=${encodeURIComponent(word)}`);
  await expect(marco.page.locator(".found-files")).toHaveCount(0);
  await olga.context.close();
  await marco.context.close();
});
