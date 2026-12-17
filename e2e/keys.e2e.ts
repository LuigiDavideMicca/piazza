import { expect, type Page } from "@playwright/test";
import { BASE, api, person, workspace, test } from "./kit";

test("the keyboard reaches everything: the list of keys, what opens over the page, and a message's tools on a narrow screen", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const { W, general, room } = await workspace("k1", "Keys", olga);
  const said = await api(olga, "POST", `${W}/channels/${general.id}/messages`, { body: "reach me by keyboard" });
  const page = olga.page;
  await page.goto(room);

  // ? opens the list from anywhere that is not a place to type, and Esc hands the focus back
  const go = page.getByRole("button", { name: /Go to/ });
  await go.focus();
  await page.keyboard.press("?");
  const keys = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(keys).toBeVisible();
  await expect(keys).toContainText("Go to a room or a person");
  // Tab stays inside it
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[aria-label="Keyboard shortcuts"]')))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(keys).toHaveCount(0);
  await expect(go).toBeFocused();
  // typed in a message, ? is a question mark
  const composer = page.getByRole("textbox", { name: "Message", exact: true });
  await composer.fill("really");
  await composer.press("?");
  await expect(keys).toHaveCount(0);
  await expect(composer).toHaveValue("really?");
  await composer.fill("");

  // a popover holds the keyboard and returns it to what opened it
  const message = page.locator(`#m-${said.id}`);
  const more = message.getByRole("button", { name: "More" });
  await more.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("dialog", { name: "More for this message" });
  await expect(menu).toBeVisible();
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest(".popover.more")))).toBe(true);
  for (let i = 0; i < 8; i++) await page.keyboard.press("Tab");
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest(".popover.more")))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();

  // on a narrow screen, where tools open at a touch, the keyboard has a door of its own
  await page.setViewportSize({ width: 420, height: 800 });
  await expect(message.locator(".tools")).toBeHidden();
  const door = message.getByRole("button", { name: /Tools for/ });
  await door.focus();
  await page.keyboard.press("Enter");
  await expect(message.locator(".tools")).toBeVisible();
  await expect(door).toHaveAttribute("aria-expanded", "true");
  await message.getByRole("button", { name: "Answer" }).focus();
  await page.keyboard.press("Enter");
  // an answer is written in the thread, which opens with its own field
  await expect(page.getByRole("dialog", { name: "Thread" }).getByRole("textbox", { name: "Message" })).toBeVisible();
});

// the app runs under a policy that allows no inline script and nothing from elsewhere: a page
// that needed either would break here, silently, for whoever opens it
test("no page asks the browser for something its content security policy refuses", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const { slug, room } = await workspace("k2", "Keys", olga);
  const refused: string[] = [];
  olga.page.on("console", (m) => {
    if (/Content Security Policy|Refused to (load|execute|apply|connect|frame)/i.test(m.text())) refused.push(m.text().slice(0, 200));
  });
  for (const path of [room, `/w/${slug}/people`, `/w/${slug}/settings`, `/w/${slug}/inbox`, `/w/${slug}/later`, `/w/${slug}/files`, `/w/${slug}/search?q=hello`, "/settings", "/app", "/about"]) {
    await olga.page.goto(path);
    await olga.page.waitForLoadState("networkidle");
  }
  expect(refused).toEqual([]);
});

// the language the document says it is in. Choosing a language loads the page again, and a
// question put to a page while it is being replaced throws: asked again, it is answered
const langOf = (page: Page) => page.evaluate(() => document.documentElement.lang).catch(() => "");

test("piazza speaks the language somebody chooses, and the one their browser asks for until they do", async ({ browser }) => {
  // a browser that asks for Italian, before anybody chose anything
  const italian = await browser.newContext({ locale: "it-IT" });
  const visitor = await italian.newPage();
  await visitor.goto("/login");
  await expect.poll(() => langOf(visitor)).toBe("it");
  await italian.close();

  const olga = await person(browser, "olga");
  const { room } = await workspace("k3", "Keys", olga);
  const page = olga.page;
  await page.goto(room);
  await page.getByRole("button", { name: /Go to/ }).focus();
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toContainText("Send what is written");
  await page.keyboard.press("Escape");

  await page.goto("/settings");
  // the setting of the account: since 0.8 the header offers the languages too, under the same name
  await page.locator('select[name="language"]').selectOption("it");
  await expect.poll(() => langOf(page)).toBe("it");
  await page.goto(room);
  await page.locator("body").press("?");
  const keys = page.getByRole("dialog", { name: "Scorciatoie da tastiera" });
  await expect(keys).toContainText("Invia ciò che hai scritto");
  await expect(keys.getByRole("button", { name: "Chiudi" })).toBeVisible();
  // the cached public pages are the same for everybody, and stay as they are written
  await page.goto("/about");
  await expect(page.locator("body")).not.toContainText("Chiudi");
});

// every page, in Italian: rendered on the server and taken over by the browser without a
// word of difference between the two, with no mark left unfilled in a sentence
test("in Italian every page renders, hydrates cleanly, and leaves no {mark} unfilled", async ({ browser, playwright }) => {
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { slug, W, general, room } = await workspace("k4", "Chiavi", olga, [[marco, "member"]]);
  const G = `${W}/channels/${general.id}`;
  const asked = await api(marco, "POST", `${G}/messages`, { body: `@${olga.username} ci sei?\n- uno\n- due` });
  await api(olga, "POST", `${G}/messages`, { body: "eccomi", replyTo: asked.id });
  await api(olga, "POST", `${G}/polls`, { question: "Quale sera?", options: ["martedì", "giovedì"], multiple: false });
  await api(olga, "POST", `${W}/groups`, { handle: "archi", name: "Gli archi", userIds: [marco.id] });
  await api(olga, "POST", `${W}/reminders`, { note: "chiamare il notaio", remindAt: new Date(Date.now() + 3600_000).toISOString(), messageId: 0, channelId: 0 });
  await olga.context.request.put(`${BASE}/api/profile/language`, { data: { language: "it" }, headers: { origin: BASE, "x-csrf-token": (await olga.context.cookies(BASE)).find((c) => c.name === "borgo_csrf")?.value ?? "" } });

  const page = olga.page;
  const wrong: string[] = [];
  page.on("pageerror", (e) => wrong.push(String(e).slice(0, 200)));
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource/.test(m.text())) wrong.push(m.text().slice(0, 200));
  });
  const pages = [room, `${room}#t-${asked.id}`, `/w/${slug}/people`, `/w/${slug}/rooms`, `/w/${slug}/settings`, `/w/${slug}/inbox`, `/w/${slug}/threads`, `/w/${slug}/saved`, `/w/${slug}/later`, `/w/${slug}/files`, `/w/${slug}/search?q=eccomi`, "/settings", "/app", "/admin"];
  for (const path of pages) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const text = await page.locator("body").innerText();
    expect(text, path).not.toMatch(/\{[a-z]\w*\}/);
    expect(await page.evaluate(() => document.documentElement.lang), path).toBe("it");
  }
  expect(wrong).toEqual([]);

  // and before any script has run: what the server sent says its language
  // and has its title in it, for a screen reader and for the browser's tab
  const sent = async (path: string) => (await olga.context.request.get(`${BASE}${path}`)).text();
  const people = await sent(`/w/${slug}/people`);
  expect(people.slice(0, 200)).toMatch(/<html[^>]* lang="it"/);
  expect(people).toContain("<title>Persone · Chiavi</title>");
  expect(await sent("/settings")).toContain("<title>Tu · piazza</title>");
  // a cached public page is kept in each language, chosen by what the
  // browser asks for and not by the session: the document, its footer and
  // its text are the reader's, with nothing marked as another language.
  // Asked by a browser that chose nothing: since 0.8 a language chosen in
  // the header or in the settings stays chosen on these pages too (olga's
  // browser would be answered in Italian whatever it asked for:
  // e2e/phone-language.e2e.ts)
  const anybody = await playwright.request.newContext();
  const cachedIn = async (path: string, accept: string) => {
    const res = await anybody.get(`${BASE}${path}`, { headers: { "Accept-Language": accept } });
    return { html: await res.text(), spoken: res.headers()["content-language"] };
  };
  const chosen = await olga.context.request.get(`${BASE}/privacy`, { headers: { "Accept-Language": "de-DE,de;q=0.9" } });
  expect(chosen.headers()["content-language"], "the language olga chose stays chosen on a public page").toBe("it");
  const privacy = await cachedIn("/privacy", "it-IT,it;q=0.9");
  expect(privacy.spoken).toBe("it");
  expect(privacy.html.slice(0, 200)).toMatch(/<html[^>]* lang="it"/);
  expect(privacy.html).not.toMatch(/<main[^>]* lang=/);
  expect(privacy.html).toMatch(/<footer[^>]* lang="it"/);
  expect(privacy.html).toContain("locales/it.js");
  expect(privacy.html).toContain("<title>Privacy · piazza</title>");
  // a browser that asks for a language piazza does not speak gets English
  const other = await cachedIn("/privacy", "sv-SE,sv;q=0.9");
  expect(other.spoken).toBe("en");
  expect(other.html.slice(0, 200)).toMatch(/<html[^>]* lang="en"/);
  expect(other.html).not.toContain("locales/");
  // the landing page too, which sends no script of its own
  const landing = await cachedIn("/", "ja");
  expect(landing.spoken).toBe("ja");
  expect(landing.html.slice(0, 200)).toMatch(/<html[^>]* lang="ja"/);
  expect(landing.html).toContain('<div class="landing">');

  // a few of the words, where they are
  await page.goto(room);
  await expect(page.locator("nav.portico")).toContainText("Ti aspetta");
  await page.locator(`#m-${asked.id} .answers`).click();
  const thread = page.getByRole("dialog", { name: "Thread" });
  await expect(thread).toContainText("eccomi");
  await expect(thread.getByLabel("dillo anche nella stanza")).toBeVisible();
  await thread.getByRole("button", { name: "Chiudi il thread" }).click();
  await expect(page.locator("nav.portico")).toContainText("Più tardi");
  const message = page.locator(`#m-${asked.id}`);
  await message.hover();
  await message.getByRole("button", { name: "Altro" }).click();
  await expect(page.getByRole("menuitem", { name: "Tieni per dopo" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".poll")).toContainText(/ha scelto|hanno scelto|nessun/i);

  // signed out, in a browser that asks for Italian: the door is in Italian too
  const italian = await browser.newContext({ locale: "it-IT" });
  const door = await italian.newPage();
  const doorWrong: string[] = [];
  door.on("pageerror", (e) => doorWrong.push(String(e).slice(0, 200)));
  door.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && doorWrong.push(m.text().slice(0, 200)));
  for (const path of ["/login", "/signup", "/forgot"]) {
    await door.goto(path);
    await door.waitForLoadState("networkidle");
    expect(await door.locator("body").innerText(), path).not.toMatch(/\{[a-z]\w*\}/);
  }
  await door.goto("/login");
  await expect(door.getByRole("button", { name: "Accedi" })).toBeVisible();
  expect(doorWrong).toEqual([]);
  await italian.close();
});

// the other languages piazza ships in: each renders on the server, is taken over by the
// browser without a word of difference, fills every mark, and is not English underneath
test("every language renders its pages, hydrates cleanly, and leaves no {mark} unfilled", async ({ browser }) => {
  test.setTimeout(240_000);
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { slug, W, general, room } = await workspace("k5", "Lingue", olga, [[marco, "member"]]);
  const G = `${W}/channels/${general.id}`;
  const asked = await api(marco, "POST", `${G}/messages`, { body: `@${olga.username} hello` });
  await api(olga, "POST", `${G}/messages`, { body: "here", replyTo: asked.id });
  await api(olga, "POST", `${G}/polls`, { question: "Which?", options: ["one", "two"], multiple: false });
  await api(olga, "POST", `${W}/reminders`, { note: "call", remindAt: new Date(Date.now() + 3600_000).toISOString(), messageId: 0, channelId: 0 });

  const page = olga.page;
  const wrong: string[] = [];
  page.on("pageerror", (e) => wrong.push(String(e).slice(0, 200)));
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource/.test(m.text())) wrong.push(m.text().slice(0, 200));
  });
  const base = BASE;
  const pages = [room, `/w/${slug}/people`, `/w/${slug}/rooms`, `/w/${slug}/settings`, `/w/${slug}/inbox`, `/w/${slug}/threads`, `/w/${slug}/later`, `/w/${slug}/files`, `/w/${slug}/search?q=here`, "/settings", "/app"];
  for (const code of ["de", "fr", "es", "pt", "ru", "zh", "ja", "ko", "af"]) {
    const csrf = (await olga.context.cookies(base)).find((c) => c.name === "borgo_csrf")?.value ?? "";
    const put = await olga.context.request.put(`${base}/api/profile/language`, { data: { language: code }, headers: { origin: base, "x-csrf-token": csrf } });
    expect(put.ok(), code).toBe(true);
    for (const path of pages) {
      await page.goto(path);
      await page.waitForLoadState("load");
      await page.waitForTimeout(350);
      const text = await page.locator("body").innerText();
      expect(text, `${code} ${path}`).not.toMatch(/\{[a-z]\w*\}/);
      expect(await page.evaluate(() => document.documentElement.lang), `${code} ${path}`).toBe(code);
    }
    // the words are this language's, not the code's own: around the room, and in a thread opened by its address
    await page.goto(`${room}#t-${asked.id}`);
    await expect(page.locator("nav.portico"), code).not.toContainText("Waiting for you");
    await expect(page.locator("nav.portico"), code).not.toContainText("Kept for later");
    // German says "Threads" too: the word is the same in both languages, so it proves nothing there
    if (code !== "de") await expect(page.locator("nav.portico"), code).not.toContainText("Threads");
    const thread = page.locator(".thread-place");
    await expect(thread, code).toContainText("here");
    await expect(thread, code).not.toContainText("also say it in the room");
    await expect(thread, code).not.toContainText("You hear of new answers here.");
    expect(await thread.innerText(), `${code} thread`).not.toMatch(/\{[a-z]\w*\}/);
    expect(wrong, code).toEqual([]);

    // and the door, for a browser that asks for it
    const context = await browser.newContext({ locale: code === "zh" ? "zh-CN" : code === "pt" ? "pt-BR" : code });
    const door = await context.newPage();
    const doorWrong: string[] = [];
    door.on("pageerror", (e) => doorWrong.push(String(e).slice(0, 200)));
    door.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && doorWrong.push(m.text().slice(0, 200)));
    await door.goto("/login");
    await door.waitForLoadState("load");
    await door.waitForTimeout(300);
    expect(await door.evaluate(() => document.documentElement.lang), `${code} /login`).toBe(code);
    await expect(door.getByRole("button", { name: "Log in" }), code).toHaveCount(0);
    expect(doorWrong, `${code} /login`).toEqual([]);
    await context.close();
  }
});
