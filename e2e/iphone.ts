// The phone piazza is checked on before a release: an iPhone 16 Pro with
// Chrome, which on an iPhone is WebKit with Chrome's name and bars. Every
// phone spec takes its browser and its measures from here.
//
// What is known and what is assumed (docs/phone.md says the same):
// - the screen is 393 x 852 points at 3 pixels a point, as the release
//   check asks. Apple's own figure for the 16 Pro is 402 x 874: both widths
//   are among the ones nothing may scroll sideways at (WIDTHS).
// - opened from the Home Screen the app has the whole screen, under a notch
//   of 59 points and over a home bar of 34: HOME_SCREEN, SAFE.
// - in a tab Chrome keeps its bars. Nobody publishes their height and no
//   engine on a desk has them, so TAB_HEIGHT is Safari's measured 659 points
//   until the figure is read off the phone itself: E2E_IPHONE_TAB_HEIGHT.
import { expect, webkit, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { BASE, api, run, type Person } from "./kit";

export const CHROME_ON_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/142.0.7444.77 Mobile/15E148 Safari/604.1";
export const SAFARI_ON_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";

export const SCREEN = { width: 393, height: 852 };
export const SAFE = { top: 59, bottom: 34 };
export const TAB_HEIGHT = Number(process.env.E2E_IPHONE_TAB_HEIGHT ?? 659);
// what Chrome's bars take of the screen, top and bottom together
export const CHROME_BARS = SCREEN.height - TAB_HEIGHT;

// a tab of Chrome on the iPhone
export const IPHONE = {
  userAgent: CHROME_ON_IPHONE,
  viewport: { width: SCREEN.width, height: TAB_HEIGHT },
  screen: SCREEN,
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
};
// piazza opened from the Home Screen: the whole screen, no bars
export const HOME_SCREEN = { ...IPHONE, viewport: SCREEN };

// nothing scrolls sideways at any of these: a small Android, the release
// check's iPhone, the 16 Pro by Apple's figure, and the largest iPhone
export const WIDTHS = [360, 393, 402, 430];

// the smallest thing a finger is asked to land on (Apple's guideline, and
// WCAG 2.5.5)
export const FINGER = 44;

export const PASSWORD = "correct horse battery staple";

export const launchPhone = (): Promise<Browser> => webkit.launch();

let made = 0;
// somebody new on a phone, signed in. options: another size, another browser's name
export async function onPhone(browser: Browser, name: string, options: Record<string, unknown> = {}): Promise<Person> {
  const context: BrowserContext = await browser.newContext({ ...IPHONE, baseURL: BASE, locale: "en-GB", ...options });
  // a step that cannot be done says so in half a minute, not when the whole test runs out
  context.setDefaultTimeout(30_000);
  const page = await context.newPage();
  await page.goto("/login");
  const username = `${name.toLowerCase()}${run.slice(-5)}q${(made += 1)}`;
  const signed = await api({ context }, "POST", "/api/signup", { email: `${username}@example.test`, username, displayName: name, password: PASSWORD });
  return { context, page, id: signed.userId, username, name };
}

// through the door, by a finger
export async function signIn(page: Page, who: Person) {
  await page.goto("/login");
  await page.getByLabel(/username/i).first().fill(who.username);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  // a finger that lands while the page is still settling presses nothing:
  // pressed again until the door opens
  await expect(async () => {
    if (new URL(page.url()).pathname === "/login") await page.getByRole("button", { name: "Log in", exact: true }).tap({ timeout: 10_000 });
    await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
  }).toPass({ timeout: 90_000 });
}

// what scrolls sideways at this moment: the page, or any part of it that
// scrolls up and down, tried at every position it scrolls to
export async function sidewaysEverywhere(page: Page, what: string) {
  const found: string[] = await page.evaluate(async () => {
    const out: string[] = [];
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
    const check = (where: string) => {
      const d = document.documentElement;
      if (d.scrollWidth > d.clientWidth) out.push(`${where}: page ${d.scrollWidth} > ${d.clientWidth}`);
      for (const el of Array.from(document.querySelectorAll<HTMLElement>("body *"))) {
        // where it is, first: nearly everything ends inside the screen, and is asked nothing more
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.right <= d.clientWidth + 1 || el.offsetParent === null) continue;
        const s = getComputedStyle(el);
        // a part made to scroll sideways (a code block, a table's frame) is not a fault
        if (s.overflowX === "auto" || s.overflowX === "scroll") continue;
        if (s.position !== "fixed" && !el.closest("[aria-hidden=true]")) {
          // only what sticks out past the screen and is not clipped by a parent
          let clipped = false;
          for (let p = el.parentElement; p; p = p.parentElement) {
            const ps = getComputedStyle(p);
            if (ps.overflowX !== "visible" && p.getBoundingClientRect().right <= d.clientWidth + 1) {
              clipped = true;
              break;
            }
          }
          if (!clipped) out.push(`${where}: ${el.tagName.toLowerCase()}.${String(el.className).split(" ").join(".")} ends at ${Math.round(r.right)} of ${d.clientWidth}`);
        }
      }
    };
    const scrollers = [
      document.scrollingElement as HTMLElement,
      ...Array.from(document.querySelectorAll<HTMLElement>("body *")).filter((el) => {
        const s = getComputedStyle(el);
        return (s.overflowY === "auto" || s.overflowY === "scroll") && el.scrollHeight > el.clientHeight + 4 && el.offsetParent !== null;
      }),
    ];
    for (const sc of scrollers) {
      const name = sc === document.scrollingElement ? "page" : `${sc.tagName.toLowerCase()}.${String(sc.className).split(" ").join(".")}`;
      const top = sc.scrollTop;
      const step = Math.max(200, Math.floor(sc.clientHeight * 0.8));
      for (let y = 0; ; y += step) {
        sc.scrollTop = y;
        await frame();
        check(`${name}@${sc.scrollTop}`);
        if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 1 || y > 40_000) break;
      }
      sc.scrollTop = top;
      const over = getComputedStyle(sc).overflowX;
      if (sc.scrollWidth > sc.clientWidth + 1 && !["auto", "scroll", "hidden", "clip"].includes(over)) out.push(`${name}: scrolls sideways ${sc.scrollWidth} > ${sc.clientWidth}`);
    }
    return [...new Set(out)].slice(0, 12);
  });
  expect(found, `${what} scrolls sideways`).toEqual([]);
}

// Everything in a part of the page that a finger is asked to press takes a
// finger: 44 points each way around its middle land on it (or on its
// label). Measured by asking the page what is under each point, so that a
// small switch with a wide margin of its own passes, and a wide button
// under another layer does not. A link inside a sentence is exempt, as the
// guideline exempts it.
export async function fingerSized(scope: Locator, what: string) {
  const small: string[] = await scope.evaluate(async (root, finger) => {
    const out: string[] = [];
    const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
    const targets = Array.from(root.querySelectorAll<HTMLElement>("button, a[href], select, textarea, summary, [role=switch], input:not([type=hidden])"));
    for (const el of targets) {
      if (el.offsetParent === null || (el as HTMLButtonElement).disabled) continue;
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.pointerEvents === "none") continue;
      if (el.tagName === "A" && style.display.startsWith("inline") && el.parentElement && ["P", "LI", "SPAN", "SMALL", "EM", "STRONG"].includes(el.parentElement.tagName)) continue;
      el.scrollIntoView({ block: "center", inline: "nearest" });
      await frame();
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const half = finger / 2 - 1;
      const mine = (x: number, y: number) => {
        // past the edge of the screen there is nothing else to land on
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return true;
        const hit = document.elementFromPoint(x, y);
        if (!hit) return true;
        if (el.contains(hit) || hit.contains(el)) return hit === el || el.contains(hit) || hit.tagName === "LABEL";
        const label = hit.closest("label");
        return !!label && (label.contains(el) || (label as HTMLLabelElement).htmlFor === el.id);
      };
      const wide = r.width >= finger || (mine(cx - half, cy) && mine(cx + half, cy));
      const tall = r.height >= finger || (mine(cx, cy - half) && mine(cx, cy + half));
      if (!wide || !tall) {
        const name = el.getAttribute("aria-label") || el.textContent?.trim().slice(0, 40) || el.getAttribute("name") || el.tagName;
        out.push(`${el.tagName.toLowerCase()} "${name}" is ${Math.round(r.width)} x ${Math.round(r.height)}`);
      }
    }
    return out;
  }, FINGER);
  expect(small, `${what}: too small for a finger`).toEqual([]);
}
