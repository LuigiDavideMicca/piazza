import { expect, test } from "@playwright/test";
import { api, person, run } from "./kit";
import { tables } from "../locales";

// What the api refuses reaches the person in their language: the api says
// it in English, for whoever calls it, and the page translates - the
// sentences with something in them that changes as well. probes/letters.ts
// checks the letters.

const it = tables.it;
const fill = (text: string, vars: Record<string, string>) => text.replace(/\{(\w+)\}/g, (whole, name) => vars[name] ?? whole);

test("an Italian browser is refused in Italian, and its account's settings say the language goes in the letters too", async ({ browser }) => {
  // a username that is somebody's already
  const taken = await person(browser, "preso");
  await taken.context.close();
  const context = await browser.newContext({ locale: "it-IT" });
  const page = await context.newPage();
  await page.goto("/signup");
  const username = `giulia${run}`;
  await page.locator('input[name="displayName"]').fill("Giulia");
  await page.locator('input[name="email"]').fill(`${username}@example.test`);
  await page.locator('input[name="username"]').fill(taken.username);
  await page.locator('input[name="password"]').fill("a pale lantern by the river");
  await page.locator('input[name="password"]').press("Enter");
  await expect(page.getByRole("alert")).toHaveText(it["that username is taken"]);
  await page.locator('input[name="username"]').fill(username);
  await page.locator('input[name="password"]').fill("a pale lantern by the river");
  await page.locator('input[name="password"]').press("Enter");
  await expect(page).toHaveURL(/\/app$/);

  // a refusal with the workspace's address in it
  const slug = `lingua-${run}`;
  await api({ context }, "POST", "/api/workspaces", { slug, name: "Lingua" });
  await page.goto(`/w/${slug}/settings`);
  await page.locator("details.fold summary").filter({ hasText: it["I want to close it"] }).click();
  await page.locator('input[name="confirm"]').fill("not-it");
  await page.locator('input[name="confirm"]').press("Enter");
  await expect(page.getByRole("alert")).toHaveText(fill(it["type the workspace's address to confirm: {address}"], { address: slug }));

  // the api itself still says it in English
  const res = await context.request.delete(`/api/w/${slug}`, {
    data: { confirm: "not-it" },
    headers: { "x-csrf-token": (await context.cookies()).find((c) => c.name === "borgo_csrf")?.value ?? "", origin: new URL(page.url()).origin },
  });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBe(`type the workspace's address to confirm: ${slug}`);

  await page.goto("/settings");
  await expect(page.locator('select[name="language"]')).toHaveValue("");
  await expect(page.getByText(it["Its letters, and what it tells a closed browser, are written in it too."])).toBeVisible();
  await context.close();
});
