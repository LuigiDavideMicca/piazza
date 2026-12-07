// What piazza looks like in a hand: every screen and everything that opens
// over one, at a phone's size, with a list of what leaves the screen.
//   SHOTS=1 PHONE_OUT=<dir> bunx playwright test phone
// Nothing here asserts; e2e/phone.e2e.ts holds what must stay true.
import { devices, test, webkit, chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { BASE, api, run, type Person } from "./kit";

const OUT = process.env.PHONE_OUT ?? "test-results/phone";
const ENGINE = process.env.PHONE_ENGINE ?? "webkit";
const DEVICE = devices[process.env.PHONE_DEVICE ?? "iPhone 13"];

async function someone(browser: Browser, name: string): Promise<Person> {
  const { defaultBrowserType: _, ...device } = DEVICE;
  const context = await browser.newContext({ ...device, baseURL: BASE, locale: "en-GB" });
  const page = await context.newPage();
  await page.goto("/login");
  let signed: any = null;
  let username = "";
  for (let n = 0; n < 6 && !signed; n++) {
    username = `${name.toLowerCase()}${run.slice(-4)}${n || ""}`;
    signed = await api({ context }, "POST", "/api/signup", { email: `${username}@example.test`, username, displayName: name, password: "correct horse battery staple" }).catch(() => null);
  }
  return { context, page, id: signed.userId, username, name };
}

// what leaves the screen: an element wider than the viewport or past its
// edge, that nothing above it clips or scrolls
const LEAVES = () => {
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const out: string[] = [];
  const name = (el: Element) => {
    const cls = typeof el.className === "string" && el.className ? "." + el.className.trim().split(/\s+/).join(".") : "";
    return el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + cls;
  };
  const clipped = (el: Element) => {
    for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
      const style = getComputedStyle(up);
      if (style.overflowX !== "visible" || style.position === "fixed") {
        const box = up.getBoundingClientRect();
        if (style.overflowX !== "visible" && box.left >= -1 && box.right <= vw + 1) return true;
      }
    }
    return false;
  };
  const seen = new Set<Element>();
  for (const el of Array.from(document.querySelectorAll("body *"))) {
    const box = el.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) continue;
    const style = getComputedStyle(el);
    if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) continue;
    if (el.closest(".skyline, .sky, .plaza-sky, svg")) continue;
    // off to the side on purpose: the drawer while it is closed
    if (el.closest(".portico") && !document.querySelector(".nav-open")) continue;
    const off = box.right > vw + 1 || box.left < -1;
    // a layer over the page that is cut by the bottom or the top of the screen
    const layer = (style.position === "fixed" || style.position === "absolute") && el.matches("[role=dialog], [role=menu], [role=listbox], .picker, .more-menu, .panel, .card-pop") && (box.bottom > vh + 1 || box.top < -1);
    if (!off && !layer) continue;
    if (off && clipped(el)) continue;
    if (el.parentElement && seen.has(el.parentElement)) {
      seen.add(el);
      continue;
    }
    seen.add(el);
    out.push(`${name(el)}  x ${Math.round(box.left)}..${Math.round(box.right)} of ${vw}  y ${Math.round(box.top)}..${Math.round(box.bottom)} of ${vh}`);
  }
  const page = document.documentElement.scrollWidth > vw + 1 ? [`PAGE scrolls sideways: ${document.documentElement.scrollWidth} of ${vw}`] : [];
  // a field that makes ios zoom the page when it takes the keyboard
  const small = Array.from(document.querySelectorAll("input, textarea, select"))
    .filter((el) => {
      const box = el.getBoundingClientRect();
      return box.width > 0 && box.height > 0 && parseFloat(getComputedStyle(el).fontSize) < 16 && !["checkbox", "radio", "file", "hidden", "range", "color"].includes((el as HTMLInputElement).type);
    })
    .map((el) => `ZOOMS ${name(el)} font ${getComputedStyle(el).fontSize}`);
  // something to press that a finger cannot
  const tiny = Array.from(document.querySelectorAll("button, a, [role=menuitem], [role=tab], summary"))
    .filter((el) => {
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0 || box.bottom < 0 || box.top > vh) return false;
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || Number(style.opacity) === 0) return false;
      if (el.closest(".portico") && !document.querySelector(".nav-open")) return false;
      // a link inside a sentence is a word, not a button
      if (el.tagName === "A" && style.display === "inline") return false;
      return box.width < 32 || box.height < 32;
    })
    .map((el) => `SMALL ${name(el)} ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 24)}"`);
  return [...page, ...out, ...small, ...Array.from(new Set(tiny)).slice(0, 14)];
};

test("piazza in a hand", async () => {
  test.setTimeout(900_000);
  mkdirSync(OUT, { recursive: true });
  const browser = await (ENGINE === "webkit" ? webkit : chromium).launch();
  const report: string[] = [];
  const ada = await someone(browser, "Ada");
  const piero = await someone(browser, "Piero");
  const slug = `tasca-${run}`;
  const W = `/api/w/${slug}`;
  await api(ada, "POST", "/api/workspaces", { slug, name: "Bottega dei Fratelli Almirante & Figli" });
  const { token } = await api(ada, "POST", `${W}/invites`, { role: "member" });
  await api(piero, "POST", `/api/invites/${token}/accept`);
  const view = await api(ada, "GET", W);
  const general = view.channels.find((c: any) => c.slug === "general");
  await api(ada, "POST", `${W}/channels`, { slug: "a-room-with-a-very-long-name-indeed", name: "a-room-with-a-very-long-name-indeed", kind: "public", topic: "A topic long enough to wrap twice on a phone, because people write them like that and nobody stops them" });
  const G = `${W}/channels/${general.id}`;
  const say = (who: Person, body: string, replyTo?: number) => api(who, "POST", `${G}/messages`, replyTo ? { body, replyTo } : { body });
  for (let k = 0; k < 14; k++) await say(k % 2 ? piero : ada, `Line ${k + 1} of an ordinary morning, long enough to wrap on a narrow screen once or twice.`);
  const longWord = await say(piero, "https://example.test/a/very/long/address/that/does/not/break/anywhere/at/all/and/keeps/going/and/going/index.html?with=a&query=string&that=too Averyveryveryveryveryveryveryveryveryveryverylongwordwithoutanyspacesatall");
  const code = await say(ada, "```go\nfunc deploy(w http.ResponseWriter, r *http.Request) { say(\"#releases\", \"a line of code that is far wider than a phone\") }\n```\n| one | two | three | four | five |\n|---|---|---|---|---|\n| a | b | c | d | e |");
  const asked = await say(ada, `@${piero.username} can you read the upgrade notes once more before lunch?`);
  await say(piero, "Reading them now.", asked.id);
  await say(ada, "> the installer keeps a file you edited\nThat line is the one people will thank us for.", asked.id);
  await api(ada, "POST", `${G}/polls`, { question: "When do we tag it, given that the weekend is close and nobody is in on Monday?", options: ["Tonight, after the checks are green", "Tomorrow morning", "After the weekend"], multiple: false });
  for (const emoji of ["👍", "🎉", "❤️", "😂", "🙏", "🔥", "👀", "✅"]) await api(ada, "POST", `${G}/messages/${asked.id}/reactions`, { emoji }).catch(() => {});
  const last = await say(piero, `@${ada.username} the notes read well. One typo, fixed.`);
  await api(ada, "POST", `${W}/reminders`, { note: "tag the release", remindAt: new Date(Date.now() + 5 * 3600_000).toISOString(), messageId: 0, channelId: 0 }).catch(() => {});

  const page = ada.page;
  const room = `/w/${slug}/c/${general.id}`;
  const settle = async (ms = 700) => {
    await page.waitForLoadState("load");
    await page.waitForTimeout(ms);
  };
  let n = 0;
  const look = async (name: string) => {
    n += 1;
    const file = `${String(n).padStart(2, "0")}-${name}`;
    await page.screenshot({ path: `${OUT}/${file}.png` }).catch(() => {});
    const found = await page.evaluate(LEAVES).catch((error) => [`could not look: ${String(error).slice(0, 80)}`]);
    report.push(`## ${file}`, ...found.map((line: string) => `- ${line}`), "");
  };
  const tap = async (locator: ReturnType<Page["locator"]>, what: string) => {
    try {
      await locator.first().tap({ timeout: 4000 });
      await page.waitForTimeout(450);
      return true;
    } catch (error) {
      report.push(`!! could not tap ${what}: ${String(error).split("\n")[0].slice(0, 140)}`);
      return false;
    }
  };
  const esc = async () => {
    await page.keyboard.press("Escape").catch(() => {});
    await page.waitForTimeout(250);
  };

  await page.goto(room);
  await settle(1200);
  await look("room");
  await page.evaluate((id) => document.getElementById(`m-${id}`)?.scrollIntoView({ block: "center" }), longWord.id);
  await settle(300);
  await look("room-long-word");
  await page.evaluate((id) => document.getElementById(`m-${id}`)?.scrollIntoView({ block: "center" }), code.id);
  await settle(300);
  await look("room-code-and-table");

  // the drawer
  if (await tap(page.locator(".nav-toggle"), "the drawer's button")) await look("drawer");
  // beside the drawer, where a thumb closes it
  await page.touchscreen.tap(DEVICE.viewport.width - 12, 320);
  await page.waitForTimeout(450);
  if (await page.locator(".nav-open").count()) report.push("!! the drawer did not close when the page beside it was touched");

  // a message is touched: its tools
  const message = page.locator(`#m-${asked.id}`);
  await message.scrollIntoViewIfNeeded();
  if (await tap(message.locator(".body, .text, p").first(), "a message")) await look("message-tools");
  if (await tap(message.getByRole("button", { name: "React", exact: true }), "React")) await look("message-reaction-picker");
  await esc();
  if (await tap(message.getByRole("button", { name: "More", exact: true }), "More")) await look("message-more");
  await esc();

  // the last message of the room, where a layer has the least room below it
  const bottom = page.locator(`#m-${last.id}`);
  await bottom.scrollIntoViewIfNeeded();
  await tap(bottom.locator(".body, .text, p").first(), "the last message");
  if (await tap(bottom.getByRole("button", { name: "More", exact: true }), "More, at the bottom")) await look("message-more-at-bottom");
  await esc();
  await tap(bottom.locator(".body, .text, p").first(), "the last message");
  if (await tap(bottom.getByRole("button", { name: "React", exact: true }), "React, at the bottom")) await look("message-reaction-picker-at-bottom");
  await esc();

  // answering
  await tap(message.locator(".body, .text, p").first(), "a message");
  if (await tap(message.getByRole("button", { name: "Answer", exact: true }), "Answer")) await look("answering");
  const field = page.getByRole("textbox", { name: "Message" });
  await tap(field, "the message field");
  await field.fill("An answer written on a phone, long enough to take the field to a second line and then a third one too.").catch(() => {});
  await look("answering-typed");
  await field.fill("@pi").catch(() => {});
  await page.waitForTimeout(500);
  await look("mention-list");
  await field.fill("").catch(() => {});
  await tap(page.getByRole("button", { name: "Stop answering" }), "Stop answering");

  // the thread
  if (await tap(message.locator(".answers"), "the answers of a message")) await look("thread");
  const threadField = page.getByRole("dialog", { name: "Thread" }).getByRole("textbox").first();
  if (await tap(threadField, "the thread's field")) await look("thread-field");
  await esc();
  await esc();

  // what the composer opens
  for (const [label, name] of [["Emoji", "composer-emoji"], ["Gif", "composer-gif"], ["Ask the room", "composer-poll"], ["Send later", "composer-later"]] as const) {
    const button = page.locator(".composer, form").getByRole("button", { name: label, exact: true });
    if ((await button.count()) === 0) continue;
    if (await tap(button, label)) await look(name);
    await esc();
    // above the sheet, where the page shows through
    await page.touchscreen.tap(20, 70);
    await page.waitForTimeout(300);
  }

  // the room's own tools, and its pinned messages
  for (const [selector, name] of [[".room-tools-toggle, .door", "room-tools"], ['[aria-label="Pinned messages"]', "pinned"]] as const) {
    const control = page.locator(selector);
    if ((await control.count()) === 0) continue;
    if (await tap(control, name)) await look(name);
    await esc();
  }

  // a person's card
  if (await tap(page.locator(`#m-${last.id} .name, #m-${last.id} .author, #m-${last.id} button.who`), "a name")) await look("profile-card");
  await esc();

  // go anywhere
  await page.keyboard.press("Control+k").catch(() => {});
  await page.waitForTimeout(350);
  await look("go-anywhere");
  await esc();

  for (const [path, name] of [
    [`/w/${slug}/c/${general.id}?night`, "room-again"],
    [`/w/${slug}/rooms`, "rooms"],
    [`/w/${slug}/people`, "people"],
    [`/w/${slug}/inbox`, "inbox"],
    [`/w/${slug}/later`, "later"],
    [`/w/${slug}/saved`, "saved"],
    [`/w/${slug}/files`, "files"],
    [`/w/${slug}/search?q=notes`, "search"],
    [`/w/${slug}/threads`, "threads"],
    [`/w/${slug}/settings`, "workspace-settings"],
    ["/settings", "account"],
    ["/app", "workspaces"],
    ["/admin", "admin"],
  ] as const) {
    await page.goto(path);
    await settle();
    await look(name);
    // and the foot of a long page
    await page.evaluate(() => {
      const stage = document.querySelector(".stage, main") as HTMLElement | null;
      (stage ?? document.scrollingElement!).scrollTo?.(0, 99999);
      window.scrollTo(0, 99999);
    });
    await page.waitForTimeout(250);
    await look(`${name}-foot`);
  }

  // signed out
  const outside = await browser.newContext({ ...(({ defaultBrowserType: _, ...d }) => d)(DEVICE), baseURL: BASE, locale: "en-GB" });
  const door = await outside.newPage();
  for (const [path, name] of [["/", "landing"], ["/login", "login"], ["/signup", "signup"], ["/forgot", "forgot"], ["/about", "about"], ["/privacy", "privacy"]] as const) {
    await door.goto(path);
    await door.waitForLoadState("load");
    await door.waitForTimeout(500);
    n += 1;
    const file = `${String(n).padStart(2, "0")}-${name}`;
    await door.screenshot({ path: `${OUT}/${file}.png` });
    report.push(`## ${file}`, ...(await door.evaluate(LEAVES)).map((line: string) => `- ${line}`), "");
  }

  writeFileSync(`${OUT}/report.md`, `engine ${ENGINE}, ${process.env.PHONE_DEVICE ?? "iPhone 13"}, ${DEVICE.viewport.width}x${DEVICE.viewport.height}\n\n${report.join("\n")}\n`);
  await browser.close();
});
