// 0.8, a phone that rings: what the service worker shows and opens, the
// page for when there is no connection and the messages that wait for it,
// the way to the Home Screen, what a notification says, away, the sound,
// and what a browser keeps of its person after they sign out.
//
// The service worker's part runs in Chromium with the iPhone's profile: the
// WebKit that runs on a desk has no service workers. What it proves is
// piazza's own code - what the worker does with a push - not the iPhone's.
import { chromium, expect, test, type Browser, type BrowserContext, type CDPSession, type Page } from "@playwright/test";
import { BASE, api, run, type Person } from "./kit";
import { CHROME_ON_IPHONE, HOME_SCREEN, IPHONE, SAFARI_ON_IPHONE, WIDTHS, fingerSized, launchPhone, onPhone, sidewaysEverywhere, signIn } from "./iphone";

let webkit: Browser;
let chrome: Browser;
test.beforeAll(async () => {
  webkit = await launchPhone();
  // the whole browser, not the headless shell: the shell shows no notifications
  chrome = await chromium.launch({ channel: "chromium" });
});
test.afterAll(async () => {
  await webkit?.close();
  await chrome?.close();
});

async function place(owner: Person, prefix: string, name = "A workspace on a phone") {
  const slug = `${prefix}-${run}`;
  const W = `/api/w/${slug}`;
  await api(owner, "POST", "/api/workspaces", { slug, name });
  const general = ((await api(owner, "GET", W)).channels as Array<{ id: number; slug: string }>).find((c) => c.slug === "general")!;
  return { slug, W, general, room: `/w/${slug}/c/${general.id}` };
}
const join = async (owner: Person, W: string, who: Person, role = "member") => {
  const { token } = await api(owner, "POST", `${W}/invites`, { role });
  await api(who, "POST", `/api/invites/${token}/accept`);
};

// the worker of this page, awake and in charge of it
async function worker(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((done) => navigator.serviceWorker.addEventListener("controllerchange", () => done(null), { once: true }));
  });
}
// a push, as the push service would hand it to the worker
async function push(cdp: CDPSession, registrationId: string, data: string) {
  await cdp.send("ServiceWorker.deliverPushMessage", { origin: BASE, registrationId, data });
}
// What the worker showed, asked of the worker itself: every notification it
// handed to the browser and was told is shown. Not the browser's own list:
// the headless Chromium this runs in now and then lists nothing for a
// notification whose showNotification resolved (one push in thirty or so,
// the next one listed again), which is the browser's and not piazza's.
type Shown = { title: string; body: string; tag: string; url?: string };
async function watchShown(context: BrowserContext) {
  const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  await sw.evaluate(() => {
    const scope = self as unknown as { __shown?: unknown[]; registration: ServiceWorkerRegistration };
    if (scope.__shown) return;
    const said: unknown[] = (scope.__shown = []);
    const registration = scope.registration;
    const show = registration.showNotification.bind(registration);
    registration.showNotification = async (title: string, options?: NotificationOptions) => {
      await show(title, options);
      said.push({ title, body: options?.body ?? "", tag: options?.tag ?? "", url: (options?.data as { url?: string } | undefined)?.url });
    };
  });
  return {
    shown: () => sw.evaluate(() => (self as unknown as { __shown: Shown[] }).__shown.slice()),
    forget: () => sw.evaluate(() => void ((self as unknown as { __shown: Shown[] }).__shown.length = 0)),
  };
}

test("a push is always shown: with the app in sight, unreadable, or written as before 0.8", async () => {
  test.setTimeout(90_000);
  const ada = await onPhone(chrome, "Ada", HOME_SCREEN);
  await ada.context.grantPermissions(["notifications"], { origin: BASE });
  const { room, slug, general } = await place(ada, "ring");
  const page = ada.page;
  await page.goto(room);
  await worker(page);
  const cdp = await ada.context.newCDPSession(page);
  let registrationId = "";
  cdp.on("ServiceWorker.workerRegistrationUpdated", (event) => {
    for (const r of event.registrations) if (!r.isDeleted) registrationId = r.registrationId;
  });
  await cdp.send("ServiceWorker.enable");
  await expect.poll(() => registrationId).not.toBe("");
  expect(await page.evaluate(() => document.visibilityState), "the room is in sight while the pushes arrive").toBe("visible");
  const { shown, forget } = await watchShown(ada.context);

  // what the server sends: a declarative web push message
  const to = `/w/${slug}/c/${general.id}#m-7`;
  await push(cdp, registrationId, JSON.stringify({ web_push: 8030, notification: { title: "Bea in #general", body: "are you there?", navigate: `${BASE}${to}`, tag: "piazza-1", lang: "en", silent: false }, app_badge: 3 }));
  await expect.poll(shown).toContainEqual({ title: "Bea in #general", body: "are you there?", tag: "piazza-1", url: to });

  // what piazza sent before 0.8, still in a queue somewhere
  await push(cdp, registrationId, JSON.stringify({ title: "Bea wrote to you", body: "old form", url: "/w/x/c/2", tag: "piazza-2" }));
  await expect.poll(shown).toContainEqual({ title: "Bea wrote to you", body: "old form", tag: "piazza-2", url: "/w/x/c/2" });

  // an address that is not this server's is never opened: the app is
  await push(cdp, registrationId, JSON.stringify({ web_push: 8030, notification: { title: "Elsewhere", body: "", navigate: "https://evil.example/x", tag: "piazza-3" } }));
  await expect.poll(async () => (await shown()).find((n) => n.tag === "piazza-3")?.url).toBe("/x");
  await push(cdp, registrationId, JSON.stringify({ title: "Elsewhere too", url: "//evil.example/x", tag: "piazza-4" }));
  await expect.poll(async () => (await shown()).find((n) => n.tag === "piazza-4")?.url).toBe("/app");
  // nor one a browser reads as another site's though it begins like a path
  await push(cdp, registrationId, JSON.stringify({ title: "Elsewhere again", url: "/\\evil.example/x", tag: "piazza-5" }));
  await expect.poll(async () => (await shown()).find((n) => n.tag === "piazza-5")?.url).toBe("/app");

  // not ours, not whole, or nothing at all: something is shown all the same
  for (const junk of ["{not json", JSON.stringify({ nothing: "useful" }), ""]) {
    await forget();
    await push(cdp, registrationId, junk);
    await expect.poll(async () => (await shown()).find((n) => n.tag === "piazza"), `a push of ${JSON.stringify(junk)} shows something`).toEqual({ title: "piazza", body: "Something new is waiting for you", tag: "piazza", url: "/app" });
  }
  await ada.context.close();
});

test("without a connection the app opens on the rooms it last saw, and what is written is sent once when the connection is back", async () => {
  test.setTimeout(120_000);
  const ugo = await onPhone(chrome, "Ugo", HOME_SCREEN);
  const { room, slug, W, general } = await place(ugo, "tunnel", "Bottega in galleria");
  const page = ugo.page;
  await page.goto(room);
  await worker(page);
  // the rooms are kept a moment after they are drawn
  await expect.poll(() => page.evaluate(() => new Promise((done) => {
    const open = indexedDB.open("piazza", 1);
    open.onsuccess = () => {
      const get = open.result.transaction("kept").objectStore("kept").get("views");
      get.onsuccess = () => done(Object.keys(get.result ?? {}).length);
    };
  }))).toBe(1);
  const said = async () => ((await api(ugo, "GET", `${W}/channels/${general.id}/messages`)).messages as Array<{ body: string }>).map((m) => m.body);

  // ---- in the room when the tunnel begins: what is written waits, in sight
  await ugo.context.setOffline(true);
  const field = page.locator(".room-foot").getByRole("textbox", { name: "Message" });
  await field.fill("written in the tunnel");
  await page.locator(".room-foot").getByRole("button", { name: "Send", exact: true }).tap();
  const waiting = page.locator(".room-foot .outbox li");
  await expect(waiting).toHaveCount(1);
  await expect(waiting).toContainText("written in the tunnel");
  await expect(waiting).toContainText("Waiting for the connection");
  await expect(field).toHaveValue("");
  await fingerSized(page.locator(".room-foot .outbox"), "what waits to be sent");
  await sidewaysEverywhere(page, "a room with a message waiting");

  // ---- the app opened with no connection at all: the offline page, not the browser's
  await page.goto(room).catch(() => {});
  await expect(page.getByRole("heading", { name: "You are offline", level: 1 })).toBeVisible();
  // the room that was asked for, and what waits there
  await expect(page.locator("#room-name")).toContainText("general");
  await expect(page.locator("#room-name")).toContainText("Bottega in galleria");
  await expect(page.locator("#waiting li")).toContainText("written in the tunnel");
  await page.locator("#words").fill("and one from the offline page");
  await page.getByRole("button", { name: "Keep it to send" }).tap();
  await expect(page.locator("#waiting li")).toHaveCount(2);
  await fingerSized(page.locator("main"), "the offline page, a room open");
  await sidewaysEverywhere(page, "the offline page, a room open");
  await page.getByRole("button", { name: "Back to the rooms" }).tap();
  await expect(page.locator("#rooms button.room").filter({ hasText: "general" })).toBeVisible();
  await expect(page.locator("#rooms")).toContainText("As it was on");
  await fingerSized(page.locator("main"), "the offline page");
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: HOME_SCREEN.viewport.height });
    await sidewaysEverywhere(page, `the offline page at ${width}`);
  }
  await page.setViewportSize(HOME_SCREEN.viewport);
  expect(await said(), "nothing was sent in the tunnel").toEqual([]);

  // ---- the connection is back: the page is the app again, and both are said, once each
  await ugo.context.setOffline(false);
  // the page hears the connection by itself; a finger on the button does the same
  await page.getByRole("button", { name: "Try again" }).tap({ timeout: 3000 }).catch(() => {});
  await expect(page.locator(".room-foot")).toBeVisible();
  await expect.poll(said, { timeout: 30_000 }).toEqual(["written in the tunnel", "and one from the offline page"]);
  await expect(page.locator(".message").filter({ hasText: "written in the tunnel" })).toHaveCount(1);
  await expect(page.locator(".room-foot .outbox li")).toHaveCount(0);
  // looked at again, opened again: still once
  await page.reload();
  await page.waitForTimeout(1500);
  expect(await said()).toEqual(["written in the tunnel", "and one from the offline page"]);

  // ---- the same key sent twice is one message, whoever sends it
  const key = `e2e${run}keykeykeykey`;
  const first = await api(ugo, "POST", `${W}/channels/${general.id}/messages`, { body: "said once", key });
  const again = await api(ugo, "POST", `${W}/channels/${general.id}/messages`, { body: "said once", key });
  expect(again.id).toBe(first.id);
  expect((await said()).filter((b) => b === "said once")).toHaveLength(1);

  // ---- signing out leaves nothing of this person in the browser
  await ugo.context.setOffline(true);
  await field.fill("left behind in the queue");
  await page.locator(".room-foot").getByRole("button", { name: "Send", exact: true }).tap();
  await expect(page.locator(".room-foot .outbox li")).toHaveCount(1);
  await ugo.context.setOffline(false);
  // (the connection came back, and it may be sent before the door: either way nothing stays)
  await page.goto("/settings");
  await page.getByRole("button", { name: "log out" }).first().tap();
  await page.waitForURL((u) => !u.pathname.startsWith("/settings"));
  const left = await page.evaluate(
    () =>
      new Promise((done) => {
        const open = indexedDB.open("piazza", 1);
        open.onsuccess = () => {
          const tx = open.result.transaction(["kept", "outbox"]);
          const kept = tx.objectStore("kept").getAllKeys();
          const outbox = tx.objectStore("outbox").getAll();
          tx.oncomplete = () => done({ kept: kept.result, outbox: outbox.result.length, me: localStorage.getItem("piazza-me"), notify: localStorage.getItem("piazza-notify") });
        };
      }),
  );
  expect(left).toEqual({ kept: [], outbox: 0, me: null, notify: "off" });
  // and the offline page, asked for now, shows nobody's rooms
  await ugo.context.setOffline(true);
  await page.goto("/app").catch(() => {});
  await expect(page.getByRole("heading", { name: "You are offline", level: 1 })).toBeVisible();
  await expect(page.locator("#rooms button.room")).toHaveCount(0);
  await expect(page.locator("#rooms")).not.toContainText("Bottega in galleria");
  await ugo.context.close();
});

// The public pages are rendered once, for nobody, and that copy is served to
// everybody: to somebody signed in it says that nobody is. A browser that
// took its word emptied itself - the rooms kept for the offline page, the
// messages waiting to be sent - when its person read the terms.
test("somebody signed in reads the public pages and this browser forgets nothing; when the session has ended, it does", async () => {
  test.setTimeout(120_000);
  const ivo = await onPhone(webkit, "Ivo");
  const { room } = await place(ivo, "reads", "Bottega che legge");
  const page = ivo.page;
  await page.goto(room);
  const held = () =>
    page.evaluate(
      () =>
        new Promise<{ me: string | null; views: number }>((done) => {
          // asked before the page has opened its database, this must not make
          // one: a database made here has no store, and the page's own open
          // of the same version would then find nothing to make
          const open = indexedDB.open("piazza", 1);
          open.onupgradeneeded = () => open.transaction?.abort();
          open.onerror = () => done({ me: localStorage.getItem("piazza-me"), views: 0 });
          open.onsuccess = () => {
            const get = open.result.transaction("kept").objectStore("kept").get("views");
            get.onsuccess = () => done({ me: localStorage.getItem("piazza-me"), views: Object.keys(get.result ?? {}).length });
          };
        }),
    );
  await expect.poll(held).toEqual({ me: String(ivo.id), views: 1 });
  for (const path of ["/about", "/privacy", "/terms", "/accessibility", "/about"]) {
    const asked = page.waitForResponse((res) => new URL(res.url()).pathname === "/api/waiting");
    await page.goto(path);
    // the page asked the server who is signed in, and was answered
    expect((await asked).status(), `${path} asks the server before it forgets anything`).toBe(200);
    await page.waitForTimeout(400);
    expect(await held(), `after reading ${path}`).toEqual({ me: String(ivo.id), views: 1 });
  }
  // the session ended somewhere else: the same pages now empty the browser
  await api(ivo, "POST", "/api/logout");
  await page.goto("/terms");
  await expect.poll(held).toEqual({ me: null, views: 0 });
  await ivo.context.close();
});

// an iPhone's tab has no Notification and no PushManager at all
const noNotifications = () => {
  delete (window as unknown as Record<string, unknown>).Notification;
  delete (window as unknown as Record<string, unknown>).PushManager;
};

test("a tab on an iPhone is shown the way to the Home Screen, in the words of its browser", async () => {
  test.setTimeout(120_000);
  for (const [userAgent, first, step, second] of [
    [CHROME_ON_IPHONE, "In Chrome", "at the right of the address bar", "In Safari"],
    [SAFARI_ON_IPHONE, "In Safari", "a square with an arrow pointing up", "In Chrome"],
  ]) {
    const who = await onPhone(webkit, "Ines", { userAgent });
    await who.context.addInitScript(noNotifications);
    await place(who, `home${first.slice(3).toLowerCase()}`);
    const page = who.page;

    // the settings: where the switch would be, the way to the Home Screen
    await page.goto("/settings");
    const here = page.locator(".install-here");
    await expect(here).toBeVisible();
    await expect(here).toContainText("Add piazza to the Home Screen");
    await expect(page.getByText("this browser has no notifications")).toHaveCount(0);
    await expect(page.getByRole("switch", { name: "Notifications" })).toHaveCount(0);
    const open = here.locator("details[open]");
    await expect(open).toHaveCount(1);
    await expect(open.locator("summary")).toHaveText(first);
    await expect(open).toContainText(step);
    await expect(open).toContainText("Add to Home Screen");
    await expect(open).toContainText("turn notifications on there");
    // the other browser's steps, a touch away
    await here.locator("summary").filter({ hasText: second }).tap();
    await expect(here.locator("details[open]")).toHaveCount(2);
    await fingerSized(here, `the way to the Home Screen (${first})`);
    await sidewaysEverywhere(page, `the settings with the way to the Home Screen (${first})`);

    // the list of workspaces says it too, until it is put away - for good
    await page.goto("/app");
    const hint = page.locator(".install-hint");
    await expect(hint).toBeVisible();
    await expect(hint.locator("details[open] summary")).toHaveText(first);
    await fingerSized(hint, `the hint on the list of workspaces (${first})`);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: IPHONE.viewport.height });
      await sidewaysEverywhere(page, `the list of workspaces with the hint at ${width}`);
    }
    await page.setViewportSize(IPHONE.viewport);
    await hint.getByRole("button", { name: "Close" }).tap();
    await expect(hint).toHaveCount(0);
    await page.reload();
    await expect(page.locator(".squares")).toBeVisible();
    await expect(page.locator(".install-hint")).toHaveCount(0);
    await who.context.close();
  }

  // opened from the Home Screen: no hint, and the switch is there
  const home = await onPhone(webkit, "Olmo", HOME_SCREEN);
  await home.context.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  await place(home, "homescreen");
  await home.page.goto("/app");
  await expect(home.page.locator(".squares")).toBeVisible();
  await expect(home.page.locator(".install-hint")).toHaveCount(0);
  await home.page.goto("/settings");
  await expect(home.page.locator(".install-here")).toHaveCount(0);
  await expect(home.page.getByRole("switch", { name: "Notifications" })).toBeVisible();
  await home.context.close();
});

test("what a notification says is each person's choice, under the workspace's; a sound is off until asked for", async () => {
  test.setTimeout(120_000);
  const olga = await onPhone(webkit, "Olga");
  const marco = await onPhone(webkit, "Marco");
  const { slug, W } = await place(olga, "says");
  await join(olga, W, marco);
  const detail = async (who: Person) => (await api(who, "GET", W)).notifyDetail;
  expect(await detail(marco)).toBe("full");

  // his own choice, with a finger
  const page = marco.page;
  await page.goto("/settings");
  const pick = page.getByLabel("What a notification says");
  await pick.scrollIntoViewIfNeeded();
  await expect(pick).toHaveValue("full");
  await pick.selectOption("sender");
  await expect(page.getByLabel("What a notification says")).toHaveValue("sender");
  expect(await detail(marco)).toBe("sender");
  expect(await detail(olga), "one person's choice is nobody else's").toBe("full");

  // the sound: off as shipped, on at a touch, kept on this device
  const sound = page.getByRole("switch", { name: "A sound for a message" });
  await sound.scrollIntoViewIfNeeded();
  await expect(sound).toHaveAttribute("aria-checked", "false");
  await sound.tap();
  await expect(sound).toHaveAttribute("aria-checked", "true");
  expect(await page.evaluate(() => localStorage.getItem("piazza-sound"))).toBe("on");
  await page.reload();
  await expect(page.getByRole("switch", { name: "A sound for a message" })).toHaveAttribute("aria-checked", "true");

  // every choice of that block takes a finger, and nothing is wider than the phone
  await fingerSized(page.locator(".settings-block").filter({ has: page.getByLabel("What a notification says") }), "this browser, and the others");
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: IPHONE.viewport.height });
    await sidewaysEverywhere(page, `the settings at ${width}`);
  }
  await page.setViewportSize(IPHONE.viewport);

  // the workspace allows less: nobody is told more, whatever they chose
  await olga.page.goto(`/w/${slug}/settings`);
  const panel = olga.page.locator("#notifications");
  await panel.scrollIntoViewIfNeeded();
  await panel.getByLabel("About this workspace, a notification or a letter may say").selectOption("hidden");
  await panel.getByRole("button", { name: "Save" }).tap();
  await expect(panel.getByRole("status")).toHaveText("Saved.");
  expect(await detail(olga)).toBe("hidden");
  expect(await detail(marco)).toBe("hidden");
  await fingerSized(panel, "what a notification says, for the workspace");
  await sidewaysEverywhere(olga.page, "the workspace's settings");
  // and the record of the workspace says who decided it
  await expect(olga.page.locator("#record")).toContainText("notifications say only that something waits");

  // a member does not decide it, and cannot read what was decided
  for (const [method, body] of [["GET", undefined], ["PUT", { detail: "full", most: "" }]] as const) {
    await expect(api(marco, method, `${W}/notify-detail`, body), `a member's ${method}`).rejects.toThrow(/403|404/);
  }
  await expect(api(olga, "PUT", `${W}/notify-detail`, { detail: "everything", most: "" })).rejects.toThrow(/400/);
  await expect(api(marco, "PUT", "/api/profile/notify-detail", { detail: "loud", most: "" })).rejects.toThrow(/400/);
  await olga.context.close();
  await marco.context.close();
});

test("somebody who stops touching piazza is away, and one who puts it in a pocket is gone at once", async () => {
  test.setTimeout(90_000);
  const rita = await onPhone(webkit, "Rita");
  const leo = await onPhone(webkit, "Leo");
  const { room, W } = await place(rita, "away");
  await join(rita, W, leo);
  const beat = (who: Person, body: Record<string, unknown>) => api(who, "POST", `${W}/presence`, body) as Promise<{ online: number[]; away: number[] }>;

  await rita.page.goto(room);
  await rita.page.getByRole("button", { name: "Rooms and people" }).tap();
  const lamp = rita.page.locator("nav.portico .row.person").filter({ hasText: "Leo" }).locator(".lamp");
  await expect(lamp).not.toHaveClass(/lit/);

  // here and touching it
  let now = await beat(leo, { tab: "phone" });
  expect(now.online).toContain(leo.id);
  expect(now.away).not.toContain(leo.id);
  await expect(lamp).toHaveClass(/lit/);
  await expect(lamp).not.toHaveClass(/low/);

  // the page is still in sight, and nobody has touched it for a while
  now = await beat(leo, { tab: "phone", idle: true });
  expect(now.online).toContain(leo.id);
  expect(now.away).toContain(leo.id);
  await expect(lamp).toHaveClass(/lit low/);
  // his card says so in words
  await rita.page.locator("nav.portico .row.person").filter({ hasText: "Leo" }).tap();
  await expect(rita.page.locator(".profile-card .presence")).toHaveText(/away from the screen/);
  await rita.page.locator(".profile-card").getByRole("button", { name: "Close" }).tap();

  // a second page of his, touched: he is back, whatever the first says
  now = await beat(leo, { tab: "desk" });
  expect(now.away).not.toContain(leo.id);
  // the phone goes into a pocket and says so; the desk still counts
  now = await beat(leo, { tab: "phone", gone: true });
  expect(now.online).toContain(leo.id);
  // and when the last page goes, he is gone at once - not fifty seconds later
  now = await beat(leo, { tab: "desk", gone: true });
  expect(now.online).not.toContain(leo.id);
  await expect(lamp).not.toHaveClass(/lit/);

  // the page itself says it is going when it is hidden or left
  await leo.page.goto(room);
  await expect.poll(async () => (await beat(rita, { tab: "x" })).online).toContain(leo.id);
  await leo.page.goto("/settings");
  await expect.poll(async () => (await beat(rita, { tab: "x" })).online, { timeout: 10_000 }).not.toContain(leo.id);
  await rita.context.close();
  await leo.context.close();
});

test("on a Home Screen piazza has a name, an icon without corners cut, a first screen, and a number to show", async () => {
  const anyone: BrowserContext = await webkit.newContext({ ...HOME_SCREEN, baseURL: BASE });
  const page = await anyone.newPage();
  await page.goto("/login");
  const head = await page.evaluate(() => ({
    manifest: document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.getAttribute("href"),
    icon: document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')?.getAttribute("href"),
    capable: document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-capable"]')?.content,
    viewport: document.querySelector<HTMLMetaElement>('meta[name="viewport"]')?.content,
    splash: Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="apple-touch-startup-image"]')).map((l) => [l.media, l.getAttribute("href")]),
  }));
  expect(head.manifest).toBe("/manifest.webmanifest");
  expect(head.capable).toBe("yes");
  expect(head.viewport).toContain("viewport-fit=cover");
  const size = async (path: string) => {
    const res = await anyone.request.get(BASE + path);
    expect(res.ok(), path).toBe(true);
    expect(res.headers()["content-type"], path).toContain("image/png");
    const png = await res.body();
    return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
  };
  expect(await size(head.icon!)).toBe("180x180");
  // a first screen for the release check's phone, for the 16 Pro by Apple's figure, and each as large as its screen
  expect(head.splash.length).toBeGreaterThanOrEqual(8);
  for (const [media, href] of head.splash) {
    const [, w, h, ratio] = /device-width: (\d+)px\) and \(device-height: (\d+)px\) and \(-webkit-device-pixel-ratio: (\d)\)/.exec(media!)!;
    expect(await size(href!), media!).toBe(`${Number(w) * Number(ratio)}x${Number(h) * Number(ratio)}`);
  }
  expect(head.splash.map(([media]) => media).join(" ")).toMatch(/device-width: 393px\) and \(device-height: 852px/);
  expect(head.splash.map(([media]) => media).join(" ")).toMatch(/device-width: 402px\) and \(device-height: 874px/);

  const manifest = await (await anyone.request.get(`${BASE}/manifest.webmanifest`)).json();
  // an id of its own: the app stays the same app if its first page ever moves
  expect(manifest.id).toBe("/app");
  expect(manifest.start_url).toBe("/app");
  expect(manifest.scope).toBe("/");
  // anything but a window of its own, and an iPhone gives it no notifications
  expect(manifest.display).toBe("standalone");
  for (const icon of manifest.icons as Array<{ src: string; sizes: string; type: string; purpose: string }>) {
    if (icon.type === "image/png") expect(await size(icon.src), icon.src).toBe(icon.sizes);
  }
  // an iPhone uses only icons whose purpose is "any"
  expect((manifest.icons as Array<{ purpose: string; sizes: string }>).filter((i) => i.purpose === "any").map((i) => i.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));

  // what waits is counted for whoever asks, and for nobody who is not signed in
  expect((await anyone.request.get(`${BASE}/api/waiting`)).status()).toBe(401);
  await anyone.close();
  const ada = await onPhone(webkit, "Ada", HOME_SCREEN);
  const bea = await onPhone(webkit, "Bea", HOME_SCREEN);
  const { W, general } = await place(ada, "badge");
  await join(ada, W, bea);
  expect((await api(ada, "GET", "/api/waiting")).count).toBe(0);
  await api(bea, "POST", `${W}/channels/${general.id}/messages`, { body: "a line that names nobody" });
  expect((await api(ada, "GET", "/api/waiting")).count, "a line in a room is not for the icon").toBe(0);
  await api(bea, "POST", `${W}/channels/${general.id}/messages`, { body: `@${ada.username} this one is for you` });
  const dm = await api(bea, "POST", `${W}/dms`, { userId: ada.id }).catch(() => null);
  if (dm?.id) await api(bea, "POST", `${W}/channels/${dm.id}/messages`, { body: "and this, face to face" });
  expect((await api(ada, "GET", "/api/waiting")).count).toBe(dm?.id ? 2 : 1);
  expect((await api(bea, "GET", "/api/waiting")).count, "her own lines wait for nobody").toBe(0);
  // the app sets the number on its icon from it, where the browser draws one
  await ada.context.addInitScript(() => {
    (navigator as unknown as Record<string, unknown>).setAppBadge = (n: number) => ((window as unknown as Record<string, unknown>).__badge = n, Promise.resolve());
    (navigator as unknown as Record<string, unknown>).clearAppBadge = () => ((window as unknown as Record<string, unknown>).__badge = 0, Promise.resolve());
  });
  await ada.page.goto("/app");
  await expect.poll(() => ada.page.evaluate(() => (window as unknown as Record<string, unknown>).__badge)).toBe(dm?.id ? 2 : 1);
  // read: the number goes
  await ada.page.goto(`/w/${W.split("/").pop()}/c/${general.id}`);
  if (dm?.id) await api(ada, "POST", `${W}/channels/${dm.id}/read`);
  await expect.poll(() => ada.page.evaluate(() => (window as unknown as Record<string, unknown>).__badge), { timeout: 15_000 }).toBe(0);
  await ada.context.close();
  await bea.context.close();
});
