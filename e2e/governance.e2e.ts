// What 0.8 added for whoever answers for a workspace or a server, in a real
// browser: a message reported and decided, retention seen before it is set,
// a legal hold, a token of one's own, the settings of the server - and all
// of it on a phone, in the engine an iPhone runs, with nothing past the edge.
import { devices, expect, webkit, type Browser, type Page } from "@playwright/test";
import { BASE, api, instanceAdmin, person, run, workspace, test, type Person } from "./kit";

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("a member reports a message; an admin who is not in the room sees the message and nothing of the room, removes it, and the reporter reads what was decided", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const ada = await person(browser, "ada");
  const marco = await person(browser, "marco");
  const nina = await person(browser, "nina");
  const { slug, W } = await workspace("rp", "Reported", olga, [[ada, "admin"], [marco, "member"], [nina, "member"]]);
  const vault = await api(olga, "POST", `${W}/channels`, { slug: "vault", name: "vault", kind: "private", topic: "" });
  await api(olga, "POST", `${W}/channels/${vault.id}/members`, { userId: marco.id });
  await api(olga, "POST", `${W}/channels/${vault.id}/members`, { userId: nina.id });
  await api(olga, "POST", `${W}/channels/${vault.id}/messages`, { body: "said before it, for the room alone" });
  const bad = await api(marco, "POST", `${W}/channels/${vault.id}/messages`, { body: "something that should not be here" });

  // nina reports it from the three dots
  const page = nina.page;
  await page.goto(`/w/${slug}/c/${vault.id}`);
  const message = page.locator(`#m-${bad.id}`);
  await expect(message).toBeVisible();
  // the list may still settle under the pointer on a slow machine: hover and open again until the menu is there
  await expect(async () => {
    await message.hover();
    await message.getByRole("button", { name: "More" }).click({ timeout: 2_000 });
    await expect(page.getByRole("menuitem", { name: "Report to the admins" })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await page.getByRole("menuitem", { name: "Report to the admins" }).click();
  await page.getByLabel("What is wrong with it").selectOption("abuse");
  await page.getByLabel(/In your words/).fill("it is aimed at me");
  await page.getByRole("button", { name: "Send the report" }).click();
  await expect(page.getByText("Reported. An admin will look at it")).toBeVisible();
  // her own message has no such entry
  const own = await api(nina, "POST", `${W}/channels/${vault.id}/messages`, { body: "my own words" });
  await page.reload();
  await page.locator(`#m-${own.id}`).hover();
  await page.locator(`#m-${own.id}`).getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("menuitem", { name: "Keep for later" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Report to the admins" })).toHaveCount(0);

  // ada, an admin who is not in the vault
  const desk = ada.page;
  await desk.goto(`/w/${slug}/reports`);
  const report = desk.locator(".report").first();
  await expect(report).toContainText("Abuse or harassment");
  await expect(report).toContainText("something that should not be here");
  await expect(report).toContainText("it is aimed at me");
  await expect(report).toContainText("a private room you are not in");
  await expect(desk.locator("main")).not.toContainText("vault");
  await expect(desk.locator("main")).not.toContainText("said before it");
  await expect(report.getByRole("link", { name: "Open it in its room" })).toHaveCount(0);
  await expect(desk.getByRole("link", { name: /Reports/ }).locator(".badge")).toHaveText("1");
  await report.getByLabel(/A word for whoever reported it/).fill("removed, thank you");
  await report.getByRole("button", { name: "Remove the message" }).click();
  await expect(desk.getByText("No report is waiting.")).toBeVisible();
  await desk.getByRole("link", { name: "Decided" }).click();
  await expect(desk.locator(".report").first()).toContainText("resolved: the message was removed");

  // the message is out of the room, and nina reads what was decided, not by whom
  await page.goto(`/w/${slug}/c/${vault.id}`);
  await expect(page.locator("main")).not.toContainText("something that should not be here");
  await page.goto(`/w/${slug}/reports`);
  await expect(page.getByRole("heading", { name: "What you reported" })).toBeVisible();
  await expect(page.locator("main")).toContainText("resolved: the message was removed");
  await expect(page.locator("main")).toContainText("removed, thank you");
  await expect(page.locator("main")).not.toContainText(ada.username);
  await expect(page.locator("#reports")).toHaveCount(0);

  // the owner's security log has the deletion, and none of the words
  await olga.page.goto(`/w/${slug}/security?kind=message`);
  await expect(olga.page.locator("main")).toContainText("deleted a message of");
  await expect(olga.page.locator("main")).not.toContainText("should not be here");
});

test("an owner sees what a rule would delete before saving it and gives a room its own rule; an admin reads the rules and changes none", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const ada = await person(browser, "ada");
  const marco = await person(browser, "marco");
  const { slug, W, general } = await workspace("kp", "Kept", olga, [[ada, "admin"], [marco, "member"]]);
  await api(marco, "POST", `${W}/channels/${general.id}/messages`, { body: "said today" });

  const page = olga.page;
  await page.goto(`/w/${slug}/settings`);
  const keeping = page.locator("#retention");
  await keeping.getByLabel("Messages in rooms are kept").selectOption("30");
  await keeping.getByLabel("Conversations between people are kept").selectOption("0");
  await keeping.getByLabel("Voice messages stay").selectOption("7");
  // nothing is saved before its count was seen
  await keeping.getByRole("button", { name: "See what this would delete" }).click();
  await expect(keeping.getByText("Nothing is old enough for these rules yet")).toBeVisible();
  expect((await api(olga, "GET", `${W}/retention`)).days).toBe(0);
  await keeping.getByRole("button", { name: "Save", exact: true }).click();
  await expect(keeping.getByText("Saved.")).toBeVisible();
  const rules = await api(olga, "GET", `${W}/retention`);
  expect([rules.days, rules.dmDays, rules.fileDays, rules.voiceDays]).toEqual([30, 0, null, 7]);

  // a room of its own
  await keeping.getByRole("combobox", { name: "Room", exact: true }).selectOption({ label: "#general" });
  await keeping.getByLabel("Its messages are kept").selectOption("7");
  await keeping.getByRole("button", { name: "Set the room's rule" }).click();
  await keeping.getByRole("button", { name: /^yes: what is older in that room/ }).click();
  await expect(keeping.locator(".later-list")).toContainText("#general");
  await expect(keeping.locator(".later-list")).toContainText("Messages are kept 7 days.");

  await ada.page.goto(`/w/${slug}/settings`);
  await expect(ada.page.locator("#retention")).toContainText("Messages are kept 30 days.");
  await expect(ada.page.locator("#retention").getByRole("button", { name: "See what this would delete" })).toHaveCount(0);
});

test("an owner holds what a person wrote: the workspace is not closed under it, an admin is shown no hold, and its release is in the log", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const ada = await person(browser, "ada");
  const marco = await person(browser, "marco");
  const { slug } = await workspace("hd", "Held", olga, [[ada, "admin"], [marco, "member"]]);
  const page = olga.page;
  await page.goto(`/w/${slug}/settings`);
  const holds = page.locator("#holds");
  await holds.getByRole("combobox", { name: "Hold", exact: true }).selectOption("person");
  await holds.getByRole("combobox", { name: "Person", exact: true }).selectOption({ label: `marco @${marco.username}` });
  await holds.getByLabel(/^Why/).fill("matter 12");
  await holds.getByRole("button", { name: "Set the hold" }).click();
  await expect(holds.locator(".later-list")).toContainText(`everything @${marco.username} wrote`);
  await expect(holds.locator(".later-list")).toContainText("matter 12");
  // the workspace is not closed under it
  await page.getByText("I want to close it").click();
  await page.locator('input[name="confirm"]').fill(slug);
  await page.getByRole("button", { name: "Delete this workspace for good" }).click();
  await expect(page.getByText("this workspace has a legal hold standing")).toBeVisible();

  // an admin is shown no hold
  await ada.page.goto(`/w/${slug}/settings`);
  await expect(ada.page.locator("#retention")).toBeVisible();
  await expect(ada.page.locator("#holds")).toHaveCount(0);
  await expect(ada.page.locator("main")).not.toContainText("matter 12");

  // released
  await page.goto(`/w/${slug}/settings`);
  await page.locator("#holds").getByRole("button", { name: "Release" }).click();
  await page.locator("#holds").getByRole("button", { name: /^yes: what it kept aside is destroyed/ }).click();
  await expect(page.locator("#holds")).toContainText("No hold stands.");
  await page.goto(`/w/${slug}/security?kind=hold`);
  await expect(page.locator("main")).toContainText("set a legal hold on");
  await expect(page.locator("main")).toContainText("released the legal hold on");
});

test("a member cuts a token, sees it once, and a script reads with it; withdrawn, it opens nothing; a guest has no such page", async ({ browser, playwright }) => {
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const gino = await person(browser, "gino");
  const { slug, W } = await workspace("tk", "Tokens", olga, [[marco, "member"], [gino, "guest"]]);

  const page = marco.page;
  await page.goto(`/w/${slug}`);
  await page.getByRole("link", { name: "Your tokens" }).click();
  await page.getByLabel("What it is for").fill("nightly report");
  await page.getByRole("button", { name: "Make a token" }).click();
  const shown = page.locator(".notice input[readonly]");
  await expect(shown).toHaveValue(/^pz_p[0-9a-f]{48}$/);
  const token = await shown.inputValue();
  await page.getByRole("button", { name: "I have kept it" }).click();
  await expect(page.locator("#tokens .later-list")).toContainText("nightly report");
  await expect(page.locator("#tokens .later-list")).toContainText("reads");
  await expect(page.locator("main")).not.toContainText(token);

  const script = await playwright.request.newContext({ baseURL: BASE, extraHTTPHeaders: { authorization: `Bearer ${token}` } });
  expect((await script.get(`${W}`)).status()).toBe(200);
  expect((await script.get(`${W}/tokens`)).status()).toBe(403);

  // the owner sees that marco has one, never the token
  await olga.page.goto(`/w/${slug}/tokens`);
  await expect(olga.page.getByRole("heading", { name: "Everybody's tokens" })).toBeVisible();
  await expect(olga.page.locator("main")).toContainText(`@${marco.username}`);
  await expect(olga.page.locator("main")).not.toContainText(token);

  await page.reload();
  await page.locator("#tokens").getByRole("button", { name: "Withdraw" }).click();
  await page.locator("#tokens").getByRole("button", { name: "yes: it opens nothing from now" }).click();
  await expect(page.getByText("You have no token here.")).toBeVisible();
  expect((await script.get(`${W}`)).status()).toBe(401);
  await script.dispose();

  await gino.page.goto(`/w/${slug}/tokens`);
  await expect(gino.page).not.toHaveURL(/tokens/);
});

test("an instance admin closes signups from the admin page with no restart, the page says who decided, and .env holds again when it is taken back", async ({ browser }) => {
  const admin = await instanceAdmin(browser);
  const page = admin.page;
  try {
    await page.goto("/admin?tab=settings");
    const signups = page.locator("form.setting", { hasText: "SIGNUPS" });
    await expect(signups).toContainText("As .env says.");
    await signups.locator("select").selectOption("closed");
    await signups.getByRole("button", { name: "Save" }).click();
    await expect(signups).toContainText(`Decided here by @${admin.username}`);
    expect((await api(admin, "GET", "/api/instance")).signups).toBe("closed");
    // the secrets and the guards are not on the page
    for (const name of ["SESSION_SECRET", "DATA_KEY", "REQUIRE_TWO_STEP", "SIGNIN", "INSTANCE_ADMINS"]) {
      await expect(page.locator("form.setting", { hasText: name })).toHaveCount(0);
    }
    // a value .env would refuse is refused, and said beside its own setting
    const drafts = page.locator("form.setting", { hasText: "DRAFT_DAYS" });
    await drafts.locator("input").evaluate((el: HTMLInputElement) => {
      el.removeAttribute("max");
      el.value = "9000";
    });
    await drafts.getByRole("button", { name: "Save" }).click();
    await expect(drafts.locator(".error")).toBeVisible();
    await signups.getByRole("button", { name: "back to .env" }).click();
    await expect(signups).toContainText("As .env says.");
    expect((await api(admin, "GET", "/api/instance")).signups).not.toBe("closed");
    await page.goto("/admin?tab=security&kind=instance");
    await expect(page.locator("main")).toContainText("changed a setting of the server: SIGNUPS is closed");
  } finally {
    await api(admin, "DELETE", "/api/admin/settings/SIGNUPS").catch(() => null);
  }
});

test("the accessibility page claims nothing nobody checked, in the reader's language, and the terms say where a notice goes", async ({ browser }) => {
  const admin = await instanceAdmin(browser);
  try {
    await api(admin, "PUT", "/api/admin/settings/REPORT_CONTACT", { value: `abuse-${run}@example.test` });
    const context = await browser.newContext({ locale: "it-IT" });
    const page = await context.newPage();
    await page.goto("/accessibility");
    await expect(page.locator("html")).toHaveAttribute("lang", "it");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Accessibilità");
    await expect(page.locator("article")).toContainText("WCAG");
    await expect(page.locator("article")).not.toContainText("fully conforms");
    await page.getByRole("link", { name: "Accessibilità" }).first().waitFor();
    const english = await browser.newContext({ locale: "en-GB" });
    const terms = await english.newPage();
    await terms.goto("/accessibility");
    await expect(terms.locator("article")).toContainText("has not yet published an assessment");
    await terms.goto("/terms");
    await expect(terms.locator("article")).toContainText(`abuse-${run}@example.test`);
    await context.close();
    await english.close();
  } finally {
    await api(admin, "DELETE", "/api/admin/settings/REPORT_CONTACT").catch(() => null);
  }
});

// the new pages in Italian: rendered on the server and taken over by the browser without a
// word of difference, with no mark left unfilled (e2e/keys.e2e.ts does this for the others)
test("in Italian the pages of 0.8 render, hydrate cleanly, and leave no {mark} unfilled", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { slug, W, general } = await workspace("gi", "Governo", olga, [[marco, "member"]]);
  const said = await api(marco, "POST", `${W}/channels/${general.id}/messages`, { body: "da segnalare" });
  await api(olga, "POST", `${W}/channels/${general.id}/messages/${said.id}/report`, { category: "spam", reason: "" });
  await api(olga, "POST", `${W}/tokens`, { name: "uno script", scopes: ["read"], days: 7 });
  await api(olga, "POST", `${W}/holds`, { kind: "person", userId: marco.id, reason: "pratica 12" });
  await api(olga, "PUT", `${W}/channels/${general.id}/retention`, { days: 90 });
  await api(olga, "PUT", "/api/profile/language", { language: "it" });
  const page = olga.page;
  const wrong: string[] = [];
  page.on("pageerror", (e) => wrong.push(String(e).slice(0, 200)));
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource/.test(m.text())) wrong.push(m.text().slice(0, 200));
  });
  for (const path of [`/w/${slug}/reports`, `/w/${slug}/reports?status=handled`, `/w/${slug}/tokens`, `/w/${slug}/settings`, `/w/${slug}/security?kind=hold`]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const text = await page.locator("body").innerText();
    expect(text, path).not.toMatch(/\{[a-z]\w*\}/);
    expect(await page.evaluate(() => document.documentElement.lang), path).toBe("it");
  }
  await expect(page.locator("main")).toContainText("ha posto un vincolo di conservazione");
  expect(wrong).toEqual([]);
});

// --- in a hand ----------------------------------------------------------------------------------

const { defaultBrowserType: _, ...IPHONE } = devices["iPhone 13"];
let phone: Browser;
test.beforeAll(async () => {
  phone = await webkit.launch();
});
test.afterAll(async () => {
  await phone?.close();
});

async function onPhone(name: string, width: number): Promise<Person> {
  const context = await phone.newContext({ ...IPHONE, viewport: { width, height: 780 }, baseURL: BASE, locale: "en-GB" });
  const page = await context.newPage();
  await page.goto("/login");
  const username = `${name}${run.slice(-5)}g${width}`;
  const signed = await api({ context }, "POST", "/api/signup", { email: `${username}@example.test`, username, displayName: name, password: "correct horse battery staple" });
  return { context, page, id: signed.userId, username, name };
}

for (const width of [360, 393, 430]) {
  test(`at ${width}px nothing of the new pages runs past the edge, and a message is reported with a finger`, async () => {
    // eight pages and a report, in the slower of the two engines
    test.setTimeout(150_000);
    const olga = await onPhone("olga", width);
    const marco = await onPhone("marco", width);
    const slug = `ph${width}-${run}`;
    const W = `/api/w/${slug}`;
    await api(olga, "POST", "/api/workspaces", { slug, name: "In a hand" });
    const { token } = await api(olga, "POST", `${W}/invites`, { role: "member" });
    await api(marco, "POST", `/api/invites/${token}/accept`);
    const general = ((await api(olga, "GET", W)).channels as Array<{ id: number; slug: string }>).find((c) => c.slug === "general")!;
    const said = await api(marco, "POST", `${W}/channels/${general.id}/messages`, {
      body: "a long word to report: " + "supercalifragilisticexpialidocious".repeat(4),
    });
    await api(olga, "POST", `${W}/tokens`, { name: "a token with a rather long name for a small screen", scopes: ["read", "write"], days: 30 });
    await api(olga, "POST", `${W}/holds`, { kind: "person", userId: marco.id, reason: "a matter with a long name ".repeat(6).trim() });
    await api(olga, "PUT", `${W}/channels/${general.id}/retention`, { days: 90 });

    // reported with a finger, from the sheet the three dots open
    const page = olga.page;
    await page.goto(`/w/${slug}/c/${general.id}`);
    await page.locator(`#m-${said.id}`).tap();
    await page.locator(`#m-${said.id}`).getByRole("button", { name: "More" }).tap();
    await page.getByRole("menuitem", { name: "Report to the admins" }).tap();
    await page.getByLabel("What is wrong with it").selectOption("spam");
    expect(await sideways(page), "the report form").toBeLessThanOrEqual(1);
    const send = page.getByRole("button", { name: "Send the report" });
    await send.scrollIntoViewIfNeeded();
    await expect(send).toBeInViewport();
    await send.tap();
    await expect(page.getByText("Reported. An admin will look at it")).toBeVisible();

    for (const [path, wait] of [
      [`/w/${slug}/reports`, ".report"],
      [`/w/${slug}/reports?status=handled`, "#reports"],
      [`/w/${slug}/tokens`, "#tokens .later-list"],
      [`/w/${slug}/settings`, "#holds .later-list"],
      ["/accessibility", "article"],
      ["/terms", "article"],
      ["/privacy", "article"],
    ] as const) {
      await page.goto(path);
      await page.locator(wait).first().waitFor();
      expect(await sideways(page), `${path} at ${width}px`).toBeLessThanOrEqual(1);
    }
    // the buttons that decide a report are within reach
    await page.goto(`/w/${slug}/reports`);
    for (const name of ["Remove the message", "Resolve", "Dismiss"]) {
      const button = page.locator(".report").first().getByRole("button", { name, exact: true });
      await button.scrollIntoViewIfNeeded();
      const b = (await button.boundingBox())!;
      expect(b.x, `${name}: left`).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, `${name}: right`).toBeLessThanOrEqual(width + 0.5);
      expect(b.height, `${name}: tall enough for a finger`).toBeGreaterThanOrEqual(30);
    }
    await olga.context.close();
    await marco.context.close();
  });
}

test("at 393px the settings of the server fit the screen", async () => {
  const context = await phone.newContext({ ...IPHONE, viewport: { width: 393, height: 780 }, baseURL: BASE, locale: "en-GB" });
  const admin = await instanceAdmin(phone, { ...IPHONE, viewport: { width: 393, height: 780 }, baseURL: BASE, locale: "en-GB" });
  await admin.page.goto("/admin?tab=settings");
  await admin.page.locator("form.setting").first().waitFor();
  expect(await sideways(admin.page), "/admin?tab=settings").toBeLessThanOrEqual(1);
  for (const width of [360, 430]) {
    await admin.page.setViewportSize({ width, height: 780 });
    expect(await sideways(admin.page), `/admin?tab=settings at ${width}px`).toBeLessThanOrEqual(1);
  }
  await admin.context.close();
  await context.close();
});
