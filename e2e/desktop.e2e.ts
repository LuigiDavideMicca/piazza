// 0.9: piazza installed on a desk (docs/desktop.md) - what the manifest
// promises a browser, where a web+piazza link and the shortcuts on the
// icon go, a page shared from another app, and the title bar the window
// draws itself, with nothing to press under the window's buttons. Chromium
// on a desk, as Chrome and Edge are; what only a real installed window can
// show is in docs/desktop.md, to be tried by hand before a release.
import { expect, type Page } from "@playwright/test";
import { BASE, person, workspace, test } from "./kit";

test("the manifest asks for one window, its own title bar, web+piazza links, shortcuts and a share target", async ({ request }) => {
  const manifest = await (await request.get(`${BASE}/manifest.webmanifest`)).json();
  // what the phone check holds stays as it was
  expect(manifest.id).toBe("/app");
  expect(manifest.display).toBe("standalone");
  // the window draws its own title bar where it can, and is a plain window elsewhere
  expect(manifest.display_override).toEqual(["window-controls-overlay", "standalone", "minimal-ui"]);
  // a link or a shortcut comes to the window already open
  expect(manifest.launch_handler.client_mode[0]).toBe("focus-existing");
  expect(manifest.protocol_handlers).toEqual([{ protocol: "web+piazza", url: "/open?link=%s" }]);
  expect(manifest.share_target).toMatchObject({ action: "/share", method: "GET" });
  const shortcuts = manifest.shortcuts as Array<{ name: string; url: string; icons: Array<{ src: string; sizes: string }> }>;
  expect(shortcuts.map((s) => s.url)).toEqual(["/open?go=search", "/open?go=mentions", "/open?go=threads", "/app"]);
  for (const shortcut of shortcuts) {
    for (const icon of shortcut.icons) {
      const got = await request.get(`${BASE}${icon.src}`);
      expect(got.status(), icon.src).toBe(200);
      expect(got.headers()["content-type"]).toContain("image/png");
    }
  }
});

test("a web+piazza link opens its room, after the sign-in when there is none, and another server's only when asked", async ({ browser }) => {
  const ada = await person(browser, "ada");
  const { slug, general, room } = await workspace("dk1", "Desk", ada);

  // signed in: straight to the room, and to the message it names
  await ada.page.goto(`/open?link=${encodeURIComponent(`web+piazza:/w/${slug}/c/${general.id}#m-1`)}`);
  await expect(ada.page).toHaveURL(new RegExp(`${room}#m-1$`));

  // nobody signed in: the sign-in page, which comes back to it
  const stranger = await browser.newContext();
  const door = await stranger.newPage();
  await door.goto(`${BASE}/open?link=${encodeURIComponent(`web+piazza:/w/${slug}/c/${general.id}`)}`);
  await expect(door).toHaveURL(/\/login\?next=/);
  expect(new URL(door.url()).searchParams.get("next")).toBe(room);

  // nothing piazza does not have, and never somewhere by itself
  await ada.page.goto(`/open?link=${encodeURIComponent("web+piazza:/api/logout")}`);
  await expect(ada.page).toHaveURL(/\/app$/);
  await ada.page.goto(`/open?link=${encodeURIComponent("web+piazza://other.example/w/acme/c/1")}`);
  await expect(ada.page.getByRole("heading", { name: "A link to another piazza" })).toBeVisible();
  await expect(ada.page.getByRole("link", { name: "Open it on other.example" })).toHaveAttribute("href", "https://other.example/w/acme/c/1");
});

test("the shortcuts on the icon open the workspace last opened here", async ({ browser }) => {
  const bea = await person(browser, "bea");
  const one = await workspace("dk2", "First", bea);
  // one workspace: no question of which
  await bea.page.goto("/open?go=search");
  await expect(bea.page).toHaveURL(new RegExp(`/w/${one.slug}/search$`));
  const two = await workspace("dk3", "Second", bea);
  // two: the one this browser opened last
  await bea.page.goto(two.room);
  await expect(bea.page.getByRole("textbox", { name: "Message", exact: true })).toBeVisible();
  await bea.page.goto("/open?go=mentions");
  await expect(bea.page).toHaveURL(new RegExp(`/w/${two.slug}/inbox$`));
  await bea.page.goto(one.room);
  await expect(bea.page.getByRole("textbox", { name: "Message", exact: true })).toBeVisible();
  await bea.page.goto("/open?go=threads");
  await expect(bea.page).toHaveURL(new RegExp(`/w/${one.slug}/threads$`));
});

test("a page shared from another app waits in the field of the room picked, not sent", async ({ browser }) => {
  const cleo = await person(browser, "cleo");
  const { room } = await workspace("dk4", "Sharing", cleo);
  const page = cleo.page;
  await page.goto(`/share?title=${encodeURIComponent("The plan")}&text=${encodeURIComponent("Read this first")}&url=${encodeURIComponent("https://example.com/plan")}`);
  await expect(page.locator(".shared-words")).toHaveText("The plan\nRead this first\nhttps://example.com/plan");
  await page.getByLabel("Find a room or a person").fill("gen");
  await page.getByRole("link", { name: /general/ }).click();
  await expect(page).toHaveURL(new RegExp(`${room}$`));
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toHaveValue("The plan\nRead this first\nhttps://example.com/plan");
});

// the window as Chrome and Edge draw it with window-controls-overlay: the
// page is told by navigator.windowControlsOverlay, which no engine driven
// by a test has, so it is given one here, with the bar where Chrome puts it
// on Windows (the window's buttons, 138 pixels, at the right); the bar's
// size is then the default one, env() having nothing to say outside a window
async function asInstalledWindow(page: Page) {
  await page.addInitScript(() => {
    const overlay = new EventTarget() as EventTarget & { visible: boolean; getTitlebarAreaRect: () => DOMRect };
    overlay.visible = true;
    overlay.getTitlebarAreaRect = () => new DOMRect(0, 0, innerWidth - 138, 33);
    Object.defineProperty(navigator, "windowControlsOverlay", { value: overlay });
  });
}

test("in its own title bar: the sky goes up under it, the bar moves the window, and nothing to press is under it", async ({ browser }) => {
  const dan = await person(browser, "dan");
  const { room } = await workspace("dk5", "Window", dan);
  const page = dan.page;
  await asInstalledWindow(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const path of [room, "/app", "/settings", "/"]) {
    await page.goto(path);
    const bar = page.locator(".titlebar");
    await expect(bar).toBeVisible();
    const strip = (await bar.boundingBox())!;
    expect(strip.y, path).toBe(0);
    expect(strip.height, path).toBeGreaterThan(20);
    expect(await bar.evaluate((el) => getComputedStyle(el).getPropertyValue("app-region") || getComputedStyle(el).getPropertyValue("-webkit-app-region"))).toBe("drag");
    // every link, button and field in sight starts below the bar
    const under = await page.evaluate((height) => {
      const pressed = Array.from(document.querySelectorAll<HTMLElement>("a, button, input, select, textarea, summary, [role=button]"));
      return pressed
        .filter((el) => {
          const box = el.getBoundingClientRect();
          // in sight: one waiting above the window for a key (the skip link) is not
          return box.width > 0 && box.height > 0 && box.bottom > 0 && getComputedStyle(el).visibility !== "hidden" && box.top < height;
        })
        .map((el) => el.outerHTML.slice(0, 80));
    }, strip.height);
    expect(under, path).toEqual([]);
    // and the skip link, brought out by the first Tab, comes out below the bar
    const skip = page.locator(".skip-link").first();
    if ((await skip.count()) > 0) {
      await skip.focus();
      expect((await skip.boundingBox())!.y, `${path} skip link`).toBeGreaterThanOrEqual(strip.height);
      await skip.blur();
    }
  }
  // the same window, narrow
  await page.setViewportSize({ width: 700, height: 800 });
  await page.goto(room);
  const strip = (await page.locator(".titlebar").boundingBox())!;
  const toggle = (await page.getByRole("button", { name: "Rooms and people" }).boundingBox())!;
  expect(toggle.y).toBeGreaterThanOrEqual(strip.y + strip.height);
});

test("in a tab, there is no title bar of piazza's", async ({ browser }) => {
  const eve = await person(browser, "eve");
  const { room } = await workspace("dk6", "Tab", eve);
  await eve.page.goto(room);
  await expect(eve.page.locator(".titlebar")).toBeHidden();
});
