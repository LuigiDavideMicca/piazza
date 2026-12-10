import { expect, type Browser } from "@playwright/test";
import { api, person, run, workspace, test, type Person } from "./kit";

// the instance admin playwright.config.ts names: made by the first run on a database, signed in by the next
export async function instanceAdmin(browser: Browser): Promise<Person> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/login");
  const username = "e2eadmin";
  const password = "correct horse battery staple";
  let id = 0;
  try {
    id = (await api({ context }, "POST", "/api/signup", { email: `e2eadmin-${run}@example.test`, username, displayName: "Instance admin", password })).userId;
  } catch {
    id = (await api({ context }, "POST", "/api/login", { username, password })).userId;
  }
  return { context, page, id, username, name: "Instance admin" };
}

test("an instance admin sees the work the server does after a request, and retries or throws away what it gave up", async ({ browser }) => {
  const boss = await instanceAdmin(browser);
  const { W, general } = await workspace("jw", "Work", boss);
  const { outgoingTo } = await api(boss, "GET", `${W}/integrations`);
  test.skip(outgoingTo !== "public", `a post to this machine is refused only with OUTGOING_HOOKS=public (${outgoingTo})`);
  // an address this server may not post to: given up at once, with the reason
  await api(boss, "POST", `${W}/outgoing`, { name: "Nowhere", channelId: general.id, url: "http://127.0.0.1:9/hooks/a-secret-in-the-path", trigger: "/nowhere" });
  const said = await api(boss, "POST", `${W}/channels/${general.id}/messages`, { body: "/nowhere a word for nobody" });
  const key = new RegExp(`^webhook:\\d+:${said.id}$`);
  // as the page shows it, in a row with the rest of what is said of it
  const shown = new RegExp(`webhook:\\d+:${said.id}(?!\\d)`);
  await expect.poll(async () => ((await api(boss, "GET", "/api/admin/jobs")).dead as any[]).some((d) => key.test(d.key)), { timeout: 15_000 }).toBe(true);

  const page = boss.page;
  await page.goto("/admin");
  await page.getByRole("link", { name: "Work", exact: true }).click();
  await expect(page).toHaveURL(/tab=work/);
  await expect(page.getByRole("link", { name: "Work", exact: true })).toHaveAttribute("aria-current", "page");
  for (const kind of ["Letters", "Pushes to closed browsers", "Outgoing webhooks", "Link cards"]) await expect(page.locator(".admin-list strong", { hasText: kind }).first()).toBeVisible();
  const row = page.locator(".admin-list li").filter({ hasText: shown });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("tried once");
  await expect(row.locator(".job-error")).toContainText("not fetched");
  // the reason is shown without the address's path, and the page without what was said
  await expect(row).not.toContainText("a-secret-in-the-path");
  await expect(page.locator("body")).not.toContainText("a word for nobody");

  // retried: all its attempts again, and refused again
  await row.getByRole("button", { name: "retry" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Back in the queue, with all its attempts." })).toBeVisible();
  await expect.poll(async () => ((await api(boss, "GET", "/api/admin/jobs")).dead as any[]).some((d) => key.test(d.key)), { timeout: 15_000 }).toBe(true);
  await page.goto("/admin?tab=work");
  const again = page.locator(".admin-list li").filter({ hasText: shown });
  await expect(again).toHaveCount(1);

  // thrown away, after being asked
  await again.getByRole("button", { name: "throw away" }).click();
  await again.getByRole("button", { name: "yes, throw it away" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Thrown away." })).toBeVisible();
  await expect(page.locator(".admin-list li").filter({ hasText: shown })).toHaveCount(0);

  // the admin log says both
  await page.goto("/admin?tab=log");
  await expect(page.locator(".admin-list")).toContainText("retried");
  await expect(page.locator(".admin-list")).toContainText("threw away");
});

test("nobody but an instance admin reaches the work", async ({ browser }) => {
  const ada = await person(browser, "ada");
  await ada.page.goto("/admin?tab=work");
  await expect(ada.page).toHaveURL(/\/app$/);
  await expect(ada.page.getByText("Outgoing webhooks")).toHaveCount(0);
});
