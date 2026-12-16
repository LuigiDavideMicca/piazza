import { expect } from "@playwright/test";
import { api, person, workspace, test } from "./kit";

test("an admin deactivates a member, whose words stay marked, and brings them back", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const nina = await person(browser, "nina");
  const { slug, W, general, room } = await workspace("pe1", "Away", olga, [[nina, "member"]]);
  await api(nina, "POST", `${W}/channels/${general.id}/messages`, { body: "the minutes are in the drawer" });

  const page = olga.page;
  await page.goto(`/w/${slug}/people`);
  const row = page.locator(".roster li").filter({ hasText: nina.username });
  await row.getByRole("button", { name: "deactivate" }).click();
  await row.getByRole("button", { name: "yes, deactivate nina" }).click();
  await expect(page.locator(".roster li").filter({ hasText: nina.username })).toHaveCount(0);

  // nina is out at once: the workspace is not hers to open
  await nina.page.goto(room);
  await expect(nina.page.locator(".message").filter({ hasText: "the minutes are in the drawer" })).toHaveCount(0);

  // what she wrote stays, under her name, marked
  await page.goto(room);
  const said = page.locator(".message").filter({ hasText: "the minutes are in the drawer" });
  await expect(said).toBeVisible();
  await expect(said.locator(".away-mark")).toHaveText("deactivated");

  // among the deactivated, with who did it, and back
  await page.goto(`/w/${slug}/people`);
  await page.getByRole("link", { name: /Deactivated/ }).click();
  const away = page.locator(".away-list li").filter({ hasText: nina.username });
  await expect(away).toContainText("deactivated by olga");
  await away.getByRole("button", { name: "bring back" }).click();
  await expect(page.locator(".away-none")).toBeVisible();
  await nina.page.goto(room);
  await expect(nina.page.locator(".message").filter({ hasText: "the minutes are in the drawer" })).toBeVisible();
  await page.goto(room);
  await expect(page.locator(".message").filter({ hasText: "the minutes are in the drawer" }).locator(".away-mark")).toHaveCount(0);
});

test("a link for many lets people in until it is taken back, and the page counts them", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const first = await person(browser, "first");
  const late = await person(browser, "late");
  const { slug } = await workspace("pe2", "Many", olga);
  const page = olga.page;
  await page.goto(`/w/${slug}/people`);
  await page.locator("summary", { hasText: "A link for many people" }).click();
  const many = page.locator(".invite-more").filter({ hasText: "A link for many people" });
  await many.getByLabel("How many people").fill("3");
  await many.getByLabel("Open for days").fill("2");
  await many.getByRole("button", { name: "Write the link" }).click();
  const fresh = page.locator(".invite-more .fresh-invite");
  await expect(fresh).toContainText("It lets in 3 people");
  const link = await fresh.getByLabel("Invite link").inputValue();
  expect(link).toMatch(/\/invite\/[0-9a-f]{48}$/);

  await first.page.goto(link);
  await first.page.getByRole("button", { name: /Walk in as first/ }).click();
  await expect(first.page).toHaveURL(new RegExp(`/w/${slug}`));

  await page.goto(`/w/${slug}/people`);
  const waiting = page.locator(".invites li").filter({ hasText: "a link for 3 people" });
  await expect(waiting).toContainText("used 1 of 3");
  await expect(waiting).toContainText("used by first");
  // the secret is not kept: the list does not show it
  await expect(waiting.locator(".copy-field")).toHaveCount(0);
  await waiting.getByRole("button", { name: "revoke" }).click();
  await expect(page.locator(".invites li").filter({ hasText: "a link for 3 people" })).toHaveCount(0);

  await late.page.goto(link);
  await expect(late.page.getByRole("heading", { name: "This door is closed" })).toBeVisible();
});

test("many addresses at once, each with a link of its own, and a guest with a last day", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const gina = await person(browser, "gina");
  const { slug } = await workspace("pe3", "Bulk", olga, [[gina, "guest"]]);
  const page = olga.page;
  await page.goto(`/w/${slug}/people`);
  await page.locator("summary", { hasText: "Invite many people by email" }).click();
  const bulk = page.locator(".invite-more").filter({ hasText: "Invite many people by email" });
  await bulk.getByLabel("Addresses").fill("ada@example.test, linus@example.test\ngrace@example.test");
  await bulk.getByRole("button", { name: "Invite them" }).click();
  const written = page.locator(".written li");
  await expect(written).toHaveCount(3);
  await expect(written.first()).toContainText("ada@example.test");
  await expect(written.first().locator("input")).toHaveValue(/\/invite\/[0-9a-f]{48}$/);

  // the guest's last day, set from her row, read back under her name
  await page.goto(`/w/${slug}/people?show=guests`);
  const row = page.locator(".roster li").filter({ hasText: gina.username });
  await row.locator("summary", { hasText: "set a last day" }).click();
  const day = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  await row.getByLabel("Last day").fill(day);
  await row.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".roster li").filter({ hasText: gina.username }).locator(".until")).toContainText("guest until");
});
