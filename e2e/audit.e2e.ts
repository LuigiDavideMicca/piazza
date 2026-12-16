import { expect } from "@playwright/test";
import { BASE, api, instanceAdmin, person, workspace, test } from "./kit";

test("a person sees a failed sign-in in their recent activity, and 'this wasn't me' leads to signing the others out and changing the password", async ({ browser, playwright }) => {
  const olga = await person(browser, "olga");
  // somebody else, somewhere else, with the wrong password
  const stranger = await playwright.request.newContext({ baseURL: BASE });
  await stranger.get("/login");
  const csrf = (await stranger.storageState()).cookies.find((c) => c.name === "borgo_csrf")?.value ?? "";
  const tried = await stranger.post("/api/login", {
    headers: { origin: BASE, "x-csrf-token": csrf, "content-type": "application/json", "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0" },
    data: JSON.stringify({ username: olga.username, password: "a guess" }),
  });
  expect(tried.status()).toBe(401);

  const page = olga.page;
  await page.goto("/settings");
  const activity = page.locator("#activity");
  await expect(activity).toContainText("Recent activity");
  const failed = activity.locator("li.failed").first();
  await expect(failed).toContainText("A sign-in with the password failed");
  await expect(failed).toContainText("wrong password");
  await expect(failed).toContainText("Firefox on Windows");
  await expect(failed).toContainText(/from (127\.0\.0\.0\/24|::\/48)/);
  // the address is never shown whole
  await expect(activity).not.toContainText("127.0.0.1");

  await activity.getByText("This wasn't me").click();
  await activity.getByRole("link", { name: "Sign every other browser out" }).click();
  await expect(page).toHaveURL(/#others$/);
  await expect(page.getByRole("button", { name: "Sign the others out" })).toBeInViewport();
  await page.getByRole("button", { name: "Sign the others out" }).click();
  await expect(page.getByText("Done. Only this browser is signed in.")).toBeVisible();
  await page.goto("/settings");
  await expect(page.locator("#activity")).toContainText("signed every other browser out");

  await page.locator("#activity").getByText("This wasn't me").click();
  await page.locator("#activity").getByRole("link", { name: "Change your password" }).click();
  await expect(page).toHaveURL(/#password$/);
  await expect(page.getByLabel("Current password")).toBeInViewport();
  await stranger.dispose();
});

test("an owner reads the workspace's security log, filters it and downloads it; a member is sent back", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { slug, W } = await workspace("sl", "Logged", olga, [[marco, "member"]]);
  await api(olga, "POST", `${W}/bots`, { name: "Deploys" });
  await api(olga, "POST", `${W}/members/role`, { username: marco.username, role: "guest" });

  const page = olga.page;
  await page.goto(`/w/${slug}/settings`);
  await page.getByRole("link", { name: "The security log" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${slug}/security$`));
  const lines = page.locator(".security-lines");
  await expect(lines).toContainText("made a token for the bot");
  await expect(lines).toContainText("changed the role of");
  await expect(lines).toContainText("member → guest");

  await page.locator('select[name="kind"]').selectOption("token");
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page).toHaveURL(/kind=token/);
  await expect(lines).toContainText("made a token for the bot");
  await expect(lines).not.toContainText("changed the role of");

  const csv = page.getByRole("link", { name: "CSV" });
  await expect(csv).toHaveAttribute("href", new RegExp(`/api/w/${slug}/security/export\\?kind=token&format=csv`));
  const [download] = await Promise.all([page.waitForEvent("download"), csv.click()]);
  expect(download.suggestedFilename()).toMatch(new RegExp(`^piazza-security-${slug}-\\d{4}-\\d{2}-\\d{2}\\.csv$`));

  await marco.page.goto(`/w/${slug}/security`);
  await expect(marco.page).not.toHaveURL(/security/);
  await marco.page.goto(`/w/${slug}/settings`);
  await expect(marco.page.getByRole("link", { name: "The security log" })).toHaveCount(0);
});

test("an instance admin reads the whole log on the admin page", async ({ browser }) => {
  const olga = await person(browser, "olga");
  await api(olga, "POST", "/api/profile/sessions/revoke");
  const root = await instanceAdmin(browser);
  await root.page.goto("/admin");
  await root.page.getByRole("link", { name: "Security log" }).click();
  await expect(root.page).toHaveURL(/tab=security/);
  await expect(root.page.locator(".security-lines")).toContainText(`@${olga.username} signed every other browser out`);
  await root.page.locator('select[name="kind"]').selectOption("session");
  await root.page.getByRole("button", { name: "Show" }).click();
  await expect(root.page).toHaveURL(/tab=security/);
  await expect(root.page).toHaveURL(/kind=session/);
  await expect(root.page.locator(".security-lines li").first()).toContainText("signed");
  // olga is no admin: the tab is not there for her
  await olga.page.goto("/admin?tab=security");
  await expect(olga.page).not.toHaveURL(/admin/);
});
