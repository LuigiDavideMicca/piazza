// The language of the pages anybody reads, chosen in their header: eleven
// links, each in its own language, remembered in a cookie that wins over
// what the browser asks for, carried into a new account, and the same
// choice as the one in a person's settings. On the narrowest phone, with a
// finger, with a keyboard, and with no script at all.
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { BASE, api, run } from "./kit";
import { IPHONE, PASSWORD, fingerSized, launchPhone, sidewaysEverywhere } from "./iphone";

const NARROW = { width: 360, height: IPHONE.viewport.height };
// every page somebody who is not signed in can be shown
const PUBLIC = ["/", "/login", "/signup", "/forgot", "/about", "/privacy", "/terms", "/reset/not-a-token", "/invite/not-a-token", "/verify/not-a-token", "/a-page-that-is-not-there"];
const NAMES = ["English", "Deutsch", "Français", "Italiano", "Español", "Português", "Русский", "中文", "日本語", "한국어", "Afrikaans"];

let browser: Browser;
test.beforeAll(async () => {
  browser = await launchPhone();
});
test.afterAll(async () => {
  await browser?.close();
});

const visitor = (options: Record<string, unknown> = {}): Promise<BrowserContext> => browser.newContext({ ...IPHONE, viewport: NARROW, baseURL: BASE, locale: "en-GB", ...options });
const spoken = (page: Page) => page.evaluate(() => document.documentElement.lang);

test("a visitor chooses the language of the public pages, and it stays chosen", async () => {
  test.setTimeout(240_000);
  const context = await visitor();
  const page = await context.newPage();

  // the browser asks for English: every page is English, and offers the eleven
  for (const path of PUBLIC) {
    await page.goto(path);
    expect(await spoken(page), `${path} follows the browser`).toBe("en");
    const picker = page.locator(".site-head .lang-pick");
    await expect(picker, `${path} has the languages in its header`).toHaveCount(1);
    await expect(picker.locator("summary")).toHaveAttribute("aria-label", "Language: English");
    await sidewaysEverywhere(page, `${path} at 360`);
  }

  // the list: each language under its own name, said in its own language,
  // the one in use marked for the eye and for a screen reader
  await page.goto("/login");
  const picker = page.locator(".site-head .lang-pick");
  await picker.locator("summary").tap();
  const links = picker.locator("ul a");
  await expect(links).toHaveText(NAMES);
  expect(await links.evaluateAll((all) => all.map((a) => [a.getAttribute("lang"), a.getAttribute("hreflang")]))).toEqual(["en", "de", "fr", "it", "es", "pt", "ru", "zh", "ja", "ko", "af"].map((c) => [c, c]));
  await expect(picker.locator('a[aria-current="true"]')).toHaveText("English");
  await expect(picker.locator("ul")).toHaveAttribute("aria-label", "Language");
  // open, it is on the screen and takes a finger; the header keeps its width
  const list = (await picker.locator("ul").boundingBox())!;
  expect(list.x, "the list is on the screen").toBeGreaterThanOrEqual(0);
  expect(list.x + list.width).toBeLessThanOrEqual(NARROW.width + 0.5);
  await fingerSized(page.locator(".site-head"), "the header with the languages open");
  await sidewaysEverywhere(page, "the login with the languages open");

  // Italian: back on the page it was chosen on, in Italian
  await links.filter({ hasText: "Italiano" }).tap();
  await expect(page).toHaveURL(/\/login$/);
  expect(await spoken(page)).toBe("it");
  await expect(page).toHaveTitle("Accedi · piazza");
  await expect(page.locator(".site-head .lang-pick summary")).toHaveAttribute("aria-label", "Lingua: Italiano");
  await page.locator(".site-head .lang-pick summary").tap();
  await expect(page.locator('.site-head .lang-pick a[aria-current="true"]')).toHaveText("Italiano");

  // every public page stays Italian: asked for, walked to, and loaded again -
  // while the browser goes on asking for English
  for (const path of PUBLIC) {
    await page.goto(path);
    expect(await spoken(page), `${path} after choosing Italian`).toBe("it");
    await page.reload();
    expect(await spoken(page), `${path} loaded again`).toBe("it");
    await sidewaysEverywhere(page, `${path} in Italian at 360`);
  }
  await page.goto("/");
  await page.locator('.site-head a[href="/login"]').first().tap();
  await expect(page).toHaveURL(/\/login$/);
  expect(await spoken(page), "the login, walked to from the landing").toBe("it");
  await expect(page).toHaveTitle("Accedi · piazza");

  // the copies kept for everybody are found by the choice too, and say what they depend on
  const kept = await context.request.get(`${BASE}/privacy`, { headers: { "accept-language": "en" } });
  expect(kept.headers()["content-language"]).toBe("it");
  expect(kept.headers()["vary"]).toMatch(/Cookie/i);
  expect(kept.headers()["cache-control"]).toMatch(/private/);
  // and somebody with no cookie is still served what their browser asks for
  const other = await visitor({ locale: "es-ES" });
  const theirs = await other.newPage();
  await theirs.goto("/privacy");
  expect(await spoken(theirs)).toBe("es");
  await other.close();

  // ---- a new account starts in the language chosen
  await page.goto("/signup");
  const username = `lingua${run.slice(-6)}`;
  await page.locator('input[name="email"]').fill(`${username}@example.test`);
  await page.locator('input[name="username"]').fill(username);
  await page.locator('input[name="displayName"]').fill("Lina");
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator('main form button[type="submit"]').first().tap();
  await expect(page).not.toHaveURL(/\/signup/);
  const profile = await api({ context }, "GET", "/api/profile");
  expect(profile.language, "the account's own setting").toBe("it");
  expect(await spoken(page)).toBe("it");

  // ---- one choice: changed in the header while signed in, it is the account's
  await page.goto("/settings");
  await page.locator(".site-head .lang-pick summary").tap();
  await page.locator(".site-head .lang-pick ul a").filter({ hasText: "Español" }).tap();
  await expect(page).toHaveURL(/\/settings$/);
  expect(await spoken(page)).toBe("es");
  expect((await api({ context }, "GET", "/api/profile")).language).toBe("es");
  await expect(page.locator('select[name="language"]')).toHaveValue("es");
  // changed in the settings, it is the header's - also after signing out
  await api({ context }, "PUT", "/api/profile/language", { language: "pt", browser: "en" });
  await page.goto("/about");
  expect(await spoken(page)).toBe("pt");
  await api({ context }, "POST", "/api/logout");
  await page.goto("/login");
  expect(await spoken(page), "the door after signing out").toBe("pt");

  // what is not a language piazza speaks is refused, and nothing is kept of it
  const refused = await context.request.get(`${BASE}/api/language?to=xx`, { maxRedirects: 0 });
  expect(refused.status()).toBe(400);
  // the way back is a page of this server, whatever sent the visitor
  const away = await context.request.get(`${BASE}/api/language?to=it`, { maxRedirects: 0, headers: { referer: "https://evil.example/login" } });
  expect(away.status()).toBe(303);
  expect(away.headers()["location"]).toBe("/");
  await context.close();
});

test("the languages are chosen with a keyboard, and with no script at all", async () => {
  test.setTimeout(90_000);
  // a keyboard: the name of the language in use opens the list, and closes it
  const context = await visitor();
  const page = await context.newPage();
  await page.goto("/about");
  const summary = page.locator(".site-head .lang-pick summary");
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".site-head .lang-pick")).toHaveAttribute("open", "");
  const japanese = page.locator(".site-head .lang-pick ul a").filter({ hasText: "日本語" });
  await japanese.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/about$/);
  expect(await spoken(page)).toBe("ja");
  await sidewaysEverywhere(page, "the about page in Japanese at 360");
  await context.close();

  // no script: plain links, a plain cookie
  const plain = await visitor({ javaScriptEnabled: false });
  const still = await plain.newPage();
  await still.goto("/terms");
  expect(await still.locator("html").getAttribute("lang")).toBe("en");
  await still.locator(".site-head .lang-pick summary").click();
  await still.locator(".site-head .lang-pick ul a").filter({ hasText: "Русский" }).click();
  await expect(still).toHaveURL(/\/terms$/);
  expect(await still.locator("html").getAttribute("lang")).toBe("ru");
  await still.goto("/login");
  expect(await still.locator("html").getAttribute("lang")).toBe("ru");
  expect((await plain.cookies(BASE)).find((c) => c.name === "piazza_lang")).toMatchObject({ value: "ru", httpOnly: true, path: "/" });
  await plain.close();
});
