import { expect, test } from "@playwright/test";
import { BASE, api, person, run, workspace } from "./kit";

// What whoever runs the server, and a workspace's owner, decide about the
// door: as shipped, the passwords a form refuses and the sessions an owner
// shortens; on a server started with SIGNIN=provider, what its pages say.
// probes/policy.ts attacks the same from outside.

const signinOf = async (request: import("@playwright/test").APIRequestContext) => (await (await request.get(`${BASE}/api/instance`)).json()).signin as string;

test("a new account is refused a common password and one with its own name in it, in words that say so", async ({ browser, request }) => {
  test.skip((await signinOf(request)) !== "password", "a password makes no account on this server");
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/signup");
  const hint = page.locator("label.field").filter({ has: page.locator('input[name="password"]') });
  await expect(hint).toContainText("at least 10 characters, not one of the most common, and without your name in it");
  const username = `lucia${run}`;
  await page.locator('input[name="displayName"]').fill("Lucia");
  await page.locator('input[name="email"]').fill(`${username}@example.test`);
  await page.locator('input[name="username"]').fill(username);
  await page.locator('input[name="password"]').fill("password1234");
  await page.getByRole("button", { name: "Create the account" }).click();
  await expect(page.getByRole("alert")).toHaveText("that password is one of the most common, and is tried first: choose another");
  await page.locator('input[name="password"]').fill(`${username}-at-home`);
  await page.getByRole("button", { name: "Create the account" }).click();
  await expect(page.getByRole("alert")).toHaveText("a password must not contain your username");
  // shorter than the minimum is stopped by the form itself, which asks as many as the server
  await expect(page.locator('input[name="password"]')).toHaveAttribute("minlength", "10");
  await page.locator('input[name="password"]').fill("a pale lantern by the river");
  await page.getByRole("button", { name: "Create the account" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await context.close();
});

test("the owner shortens how long the workspace's people stay signed in; an admin reads it, and a member is held to it", async ({ browser, request }) => {
  test.skip((await signinOf(request)) !== "password", "a password makes no account on this server");
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const nina = await person(browser, "nina");
  const { slug, W } = await workspace("s1", "Sessions", olga, [
    [marco, "admin"],
    [nina, "member"],
  ]);
  const page = olga.page;
  await page.goto(`/w/${slug}/settings#sessions`);
  const panel = page.locator("#sessions");
  await expect(panel.getByRole("heading", { name: "How long people stay signed in" })).toBeVisible();
  await expect(panel).toContainText("A browser is signed in to the whole server, not to one workspace");
  // nothing longer than the server's fourteen days is offered
  const lifetime = panel.getByLabel("Signed out after");
  await expect(lifetime.locator("option").first()).toHaveText("14 days, as the server says");
  await expect(lifetime.locator("option")).toHaveText(["14 days, as the server says", "an hour", "8 hours", "12 hours", "a day", "3 days", "7 days"]);
  await lifetime.selectOption({ label: "12 hours" });
  await panel.getByLabel("Or after this long unused").selectOption({ label: "30 minutes" });
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("#sessions [role=status]")).toHaveText("Saved.");
  await expect(page.locator("#sessions").getByLabel("Signed out after")).toHaveValue("720");
  await expect(page.locator("#record")).toContainText("browsers stay signed in 12 hours, and are signed out after 30 minutes unused");

  // an admin reads it, and cannot change it
  await marco.page.goto(`/w/${slug}/settings#sessions`);
  await expect(marco.page.locator("#sessions")).toContainText("A browser is signed out 12 hours after signing in, or after 30 minutes unused. Its owner decides.");
  await expect(marco.page.locator("#sessions select")).toHaveCount(0);

  // the api says the same to whoever tries to lengthen it past the server's
  const longer = await olga.context.request.fetch(`${BASE}${W}/sessions`, {
    method: "PUT",
    headers: { origin: BASE, "x-csrf-token": (await olga.context.cookies(BASE)).find((c) => c.name === "borgo_csrf")?.value ?? "", "content-type": "application/json" },
    data: JSON.stringify({ lifetimeMinutes: 30 * 24 * 60, idleMinutes: 0 }),
  });
  expect(longer.status()).toBe(400);

  // a member's own page still opens: the limit is far off
  await nina.page.goto(`/w/${slug}`);
  await expect(nina.page).toHaveURL(new RegExp(`/w/${slug}`));
  const view = await api(nina, "GET", W);
  expect(view.workspace.slug).toBe(slug);
});

test("a password change is refused a common password, with the number of characters in the hint", async ({ browser, request }) => {
  test.skip((await signinOf(request)) !== "password", "a password makes no account on this server");
  const piero = await person(browser, "piero");
  const page = piero.page;
  await page.goto("/settings");
  await expect(page.locator("section.settings-block").filter({ hasText: "Current password" })).toContainText("at least 10 characters, not one of the most common, and without your name in it");
  await page.locator('input[name="current"]').fill("correct horse battery staple");
  await page.locator('input[name="next"]').fill("qwertyuiop");
  await page.locator('input[name="again"]').fill("qwertyuiop");
  await page.getByRole("button", { name: "Change the password" }).click();
  await expect(page.getByRole("alert")).toHaveText("that password is one of the most common, and is tried first: choose another");
});

// SIGNIN=provider: run the suite against a server started with it to check these
test("on a provider-only server the doors say so, and keep a folded way in for the admins", async ({ browser, request }) => {
  test.skip((await signinOf(request)) !== "provider", "SIGNIN is not provider");
  const page = await (await browser.newContext()).newPage();
  await page.goto("/login");
  await expect(page.locator("main, body").first()).toContainText("This server signs people in through single sign-on, and only that way: no password is asked here.");
  await expect(page.getByRole("link", { name: "Continue with single sign-on" })).toBeVisible();
  await expect(page.getByLabel("Password")).toBeHidden();
  await page.getByText("Sign-in for the instance's admins, when the sign-in service is down").click();
  await page.getByLabel("Username or email").fill(`nobody${run}`);
  await page.getByLabel("Password").fill("correct horse battery staple");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("alert")).toHaveText("a password signs in only the instance's admins named for the day the sign-in service is down");
  await page.goto("/signup");
  await expect(page.locator("body")).toContainText("Accounts on this server are made through single sign-on, and only that way");
  await expect(page.getByLabel("Password")).toHaveCount(0);
  await page.goto("/forgot");
  await expect(page.locator("body")).toContainText("there is no password here to forget");
});
