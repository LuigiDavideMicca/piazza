// 0.9: the demo in one click (DEMO=on, which playwright.config.ts sets). A
// visitor goes from the landing through the door into Cobble Lane, is told
// on every page what it is, talks in it, and is offered nothing the demo
// keeps from them; somebody signed in is not signed out by it.
import { expect } from "@playwright/test";
import { person, test } from "./kit";

test("a visitor walks into the demo from the landing, is told what it is, and talks in it", async ({ browser }) => {
  const context = await browser.newContext({ locale: "en-GB" });
  const page = await context.newPage();
  await page.goto("/");
  await page.getByRole("link", { name: "Try the demo" }).first().click();
  await expect(page).toHaveURL(/\/demo$/);
  await expect(page.getByRole("heading", { name: "Try piazza, as it is" })).toBeVisible();
  await expect(page.getByText("do not write anything private")).toBeVisible();
  await page.getByRole("button", { name: "Enter the demo" }).click();

  // inside, with the banner on every page
  await expect(page).toHaveURL(/\/w\/demo/);
  const banner = page.getByRole("note").filter({ hasText: "This is a demo" });
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("wiped every night");
  const nav = page.getByRole("navigation", { name: "Workspace" });
  for (const room of ["general", "studio", "website", "orders", "random"]) await expect(nav.getByRole("link", { name: new RegExp(room) }).first()).toBeVisible();
  // the host's welcome waits in a conversation of their own
  await nav.getByRole("link", { name: /Maya Lindqvist/ }).first().click();
  await expect(page.getByText("welcome to Cobble Lane")).toBeVisible();

  // #general: the pinned welcome, the question, and a word of their own
  await nav.getByRole("link", { name: /general/ }).first().click();
  await expect(page.locator(".message.pinned")).toContainText("Welcome to Cobble Lane on piazza");
  const choices = page.getByRole("group", { name: "Choices" });
  await choices.getByRole("button", { name: /Pizza in the studio/ }).click();
  await expect(choices.getByRole("button", { name: /Pizza in the studio/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("Hello from a visitor of the demo");
  await page.keyboard.press("Enter");
  await expect(page.locator(".message").filter({ hasText: "Hello from a visitor of the demo" })).toBeVisible();
  await expect(banner).toBeVisible();

  // nothing that reaches outside the demo, or changes it for the next visitor, is offered
  await expect(page.locator(".gif-button")).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Your tokens" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Workspace settings" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "All your workspaces" })).toHaveCount(0);
  await page.locator(".message").filter({ hasText: "Hello from a visitor" }).hover();
  await expect(page.getByRole("button", { name: "Pin", exact: true })).toHaveCount(0);

  // a page outside the demo brings them back into it
  for (const elsewhere of ["/app", "/settings", "/admin", "/import", "/w/demo/tokens", "/w/demo/settings", "/w/demo/statistics"]) {
    await page.goto(elsewhere);
    await expect(page, `${elsewhere} brings a visitor back`).toHaveURL(/\/w\/demo(\/c\/\d+)?$/);
  }
  await context.close();
});

test("somebody signed in is asked to sign out before the demo, not signed out by it", async ({ browser }) => {
  const ada = await person(browser, "ada");
  await ada.page.goto("/demo");
  await expect(ada.page.getByText(/You are signed in as ada/)).toBeVisible();
  await expect(ada.page.getByRole("button", { name: "Enter the demo" })).toHaveCount(0);
  await ada.page.goto("/w/demo");
  await expect(ada.page).toHaveURL(/\/app/);
});
