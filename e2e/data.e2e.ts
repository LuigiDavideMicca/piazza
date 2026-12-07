import { expect, test } from "@playwright/test";
import { api, instanceAdmin, person, run, workspace } from "./kit";

// A workspace carried out by its owner from the settings page, and brought
// back in by an instance admin from /import: the same rooms, the same words.
test("an owner exports a workspace, and an instance admin brings it back in under a new address", async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = await person(browser, "Olga");
  const { W, general, slug } = await workspace("dx", "Carried", owner);
  await api(owner, "POST", `${W}/channels/${general.id}/messages`, { body: `the ${run} plan, carried over` });
  const vault = await api(owner, "POST", `${W}/channels`, { slug: "vault", name: "vault", kind: "private" });
  await api(owner, "POST", `${W}/channels/${vault.id}/messages`, { body: "what the vault keeps" });

  const page = owner.page;
  await page.goto(`/w/${slug}/settings#export`);
  const panel = page.locator("#export");
  await expect(panel.getByRole("heading", { name: "Take it with you" })).toBeVisible();
  await panel.getByRole("button", { name: "Prepare the export" }).click();
  const link = panel.getByRole("link", { name: /Download the export/ });
  await expect(link).toBeVisible({ timeout: 30_000 });
  const [download] = await Promise.all([page.waitForEvent("download"), link.click()]);
  expect(download.suggestedFilename()).toBe(`piazza-${slug}.zip`);
  const file = await download.path();

  // a member's own /app has no way in; an instance admin's has
  await page.goto("/app");
  await expect(page.getByRole("link", { name: "Bring a workspace in" })).toHaveCount(0);
  const boss = await instanceAdmin(browser);
  await boss.page.goto("/app");
  await boss.page.getByRole("link", { name: "Bring a workspace in" }).click();
  await expect(boss.page).toHaveURL(/\/import$/);
  await boss.page.getByLabel("A workspace exported from piazza").check();
  await boss.page.getByLabel("The archive (.zip)").setInputFiles(file);
  await boss.page.getByLabel("Name").fill("Carried again");
  await boss.page.getByLabel("Address").fill(`dx-back-${run}`);
  await boss.page.getByRole("button", { name: "Bring it in" }).click();
  const report = boss.page.locator(".report");
  await expect(report).toContainText("Carried again is here: 2 rooms, 2 messages, 0 files.", { timeout: 60_000 });
  await expect(report).toContainText("1 people: 1 found among the accounts here");

  // the owner of the original is found by their address, and reads it there
  await page.goto(`/w/dx-back-${run}`);
  await page.getByRole("link", { name: "general" }).first().click();
  await expect(page.getByText(`the ${run} plan, carried over`)).toBeVisible();
});
