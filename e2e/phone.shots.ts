// What piazza looks like in a hand: every screen and everything that opens
// over one, at a phone's size, with a list of what leaves the screen.
//   SHOTS=1 PHONE_OUT=<dir> bunx playwright test phone
// Nothing here asserts; e2e/phone.e2e.ts holds what must stay true.
import { devices, test, webkit, chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { BASE, api, instanceAdmin, png, run, uploadFile, type Person } from "./kit";

const OUT = process.env.PHONE_OUT ?? "test-results/phone";
const ENGINE = process.env.PHONE_ENGINE ?? "webkit";
const DEVICE = devices[process.env.PHONE_DEVICE ?? "iPhone 13"];
// what an iPhone keeps for its notch and its home bar. The engine on a desk
// keeps nothing, and a layout that only breaks with them was never seen:
// the stylesheet reads them from these four properties, set here
const SAFE = process.env.PHONE_SAFE === "0" ? { top: 0, bottom: 0 } : { top: 59, bottom: 34 };
const BARS = `(() => { const set = () => { const r = document.documentElement; if (!r) return false; r.style.setProperty("--safe-top", "${SAFE.top}px"); r.style.setProperty("--safe-bottom", "${SAFE.bottom}px"); return true; }; if (!set()) document.addEventListener("readystatechange", set); })()`;

// No step waits for ever. The test may take its twenty-five minutes, and
// once, on a machine busy with other work, it spent twenty of them on one
// step after its sixtieth picture: nothing in Playwright's defaults bounds a
// navigation, a load, a screenshot or an evaluate but the test's own limit.
// Every context is given a limit for each action and each navigation, and
// what the test asks of a page by itself is raced against a clock: a step
// that hangs fails in seconds, saying which, and a picture that cannot be
// taken is a line of the report.
const STEP = 20_000;
const NAVIGATION = 45_000;
function bounded(context: BrowserContext): BrowserContext {
  context.setDefaultTimeout(STEP);
  context.setDefaultNavigationTimeout(NAVIGATION);
  return context;
}
function within<T>(work: Promise<T>, what: string, ms = STEP): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what}: no answer in ${ms / 1000} s`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

async function someone(browser: Browser, name: string): Promise<Person> {
  const { defaultBrowserType: _, ...device } = DEVICE;
  const context = bounded(await browser.newContext({ ...device, baseURL: BASE, locale: "en-GB" }));
  await context.addInitScript(BARS);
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
  // what a finger may press of it: its box, and the layer that draws
  // nothing around it where the stylesheet gives it one (style.scss gives
  // the pinned messages' button and a name in a message theirs)
  const pressed = (el: Element): [number, number] => {
    const box = el.getBoundingClientRect();
    const after = getComputedStyle(el, "::after");
    if (after.content === "none" || after.position !== "absolute") return [box.width, box.height];
    const px = (v: string) => (v.endsWith("px") ? -parseFloat(v) : 0);
    return [box.width + px(after.left) + px(after.right), box.height + px(after.top) + px(after.bottom)];
  };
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
      const [w, h] = pressed(el);
      return w < 32 || h < 32;
    })
    .map((el) => `SMALL ${name(el)} ${pressed(el).map(Math.round).join("x")} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 24)}"`);
  return [...page, ...out, ...small, ...Array.from(new Set(tiny)).slice(0, 14)];
};

test("piazza in a hand", async ({ request }) => {
  // on a server where only the provider signs people in, nobody signs up
  // with a password here: the test below takes that server's pictures
  test.skip((await (await request.get(`${BASE}/api/instance`)).json()).signin === "provider", "SIGNIN=provider: see the doors of a provider-only server");
  test.setTimeout(1_500_000);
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
  // a picture, shown from its small copy in the box its size says
  const harbour = await uploadFile(ada, `${G}/attachments`, "harbour.png", "image/png", png(1200, 900));
  await api(ada, "POST", `${G}/messages`, { body: "The harbour this morning.", attachments: [harbour.id] });
  const last = await say(piero, `@${ada.username} the notes read well. One typo, fixed.`);
  await api(ada, "POST", `${W}/reminders`, { note: "tag the release", remindAt: new Date(Date.now() + 5 * 3600_000).toISOString(), messageId: 0, channelId: 0 }).catch(() => {});

  // lines for the security log to show: a bot with a long name, a role
  // changed, and a password that was wrong, from another browser
  await api(ada, "POST", `${W}/bots`, { name: "The nightly deploys of the whole shop" }).catch(() => {});
  await api(ada, "POST", `${W}/members/role`, { username: piero.username, role: "admin" }).catch(() => {});
  const guesser = bounded(await browser.newContext({ baseURL: BASE, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0" }));
  await (await guesser.newPage()).goto("/login");
  await api({ context: guesser }, "POST", "/api/login", { username: ada.username, password: "a wrong guess" }).catch(() => {});
  await guesser.close();

  const page = ada.page;
  const room = `/w/${slug}/c/${general.id}`;
  const settle = async (ms = 700) => {
    await page.waitForLoadState("load");
    await page.waitForTimeout(ms);
  };
  let n = 0;
  const vhAll = DEVICE.viewport.height;
  const look = async (name: string, on: Page = page) => {
    n += 1;
    const file = `${String(n).padStart(2, "0")}-${name}`;
    await on.screenshot({ path: `${OUT}/${file}.png`, timeout: STEP }).catch((error) => report.push(`!! ${file}: no picture: ${String(error).split("\n")[0].slice(0, 120)}`));
    const found = await within(on.evaluate(LEAVES), `looking at ${file}`).catch((error) => [`could not look: ${String(error).slice(0, 80)}`]);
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

  await page.goto(room);
  await settle(1200);
  await look("room");
  await page.evaluate((id) => document.getElementById(`m-${id}`)?.scrollIntoView({ block: "center" }), longWord.id);
  await settle(300);
  await look("room-long-word");
  await page.evaluate((id) => document.getElementById(`m-${id}`)?.scrollIntoView({ block: "center" }), code.id);
  await settle(300);
  await look("room-code-and-table");

  // ---- from here on, only what a finger can do: no Escape, no keyboard
  // shortcut. A layer that a finger cannot put away is a finding
  const vw = DEVICE.viewport.width;
  const vh = DEVICE.viewport.height;
  // the whole of a control is on the screen, clear of the notch and the home bar
  const reachable = async (locator: ReturnType<Page["locator"]>, what: string) => {
    const box = await locator.first().boundingBox({ timeout: 4000 }).catch(() => null);
    if (!box) return void report.push(`!! ${what} is not on the page`);
    if (box.x < -1 || box.y < SAFE.top - 1 || box.x + box.width > vw + 1 || box.y + box.height > vh - SAFE.bottom + 1)
      report.push(`!! ${what} is off the screen or under the phone's own bars: ${Math.round(box.x)},${Math.round(box.y)} ${Math.round(box.width)}x${Math.round(box.height)} on ${vw}x${vh}`);
    // and nothing lies over it: a finger put on its middle touches it
    const over = await locator
      .first()
      .evaluate((el) => {
        const box = el.getBoundingClientRect();
        const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        if (!top || el.contains(top) || top.contains(el)) return "";
        return top.tagName.toLowerCase() + (typeof top.className === "string" && top.className ? "." + top.className.trim().split(/\s+/).join(".") : "");
      })
      .catch(() => "");
    if (over) report.push(`!! ${what} is under ${over}: a finger cannot reach it`);
  };
  const layers = () => page.locator(".sheet-layer").count();
  // a sheet: it stands on the bottom edge, inside the screen, and its own button closes it
  const sheet = async (name: string) => {
    if ((await layers()) !== 1) return void report.push(`!! ${name}: ${await layers()} sheets are open, not one`);
    await look(name);
    const frame = await page.locator(".sheet-frame").boundingBox();
    if (!frame) return void report.push(`!! ${name}: the sheet has no box`);
    if (frame.x < -1 || frame.x + frame.width > vw + 1 || frame.y < SAFE.top || Math.abs(frame.y + frame.height - vh) > 1)
      report.push(`!! ${name}: the sheet is not standing on the bottom of the screen: ${Math.round(frame.x)},${Math.round(frame.y)} ${Math.round(frame.width)}x${Math.round(frame.height)} on ${vw}x${vh}`);
    await reachable(page.locator(".sheet-close"), `${name}: the button that closes the sheet`);
    await tap(page.locator(".sheet-close"), `${name}: close`);
    if (await layers()) report.push(`!! ${name}: the sheet did not close by its button`);
  };
  // and the other way out: a touch on the page beside it, which must not
  // also press what the page has there
  const beside = async (name: string, open: () => Promise<boolean>) => {
    if (!(await open())) return;
    const at = page.url();
    await page.touchscreen.tap(vw / 2, SAFE.top + 12);
    await page.waitForTimeout(450);
    if (await layers()) report.push(`!! ${name}: a touch beside the sheet did not close it`);
    if (page.url() !== at) report.push(`!! ${name}: the touch beside the sheet went through to the page: ${page.url()}`);
    if (await page.locator(".nav-open").count()) report.push(`!! ${name}: the touch beside the sheet opened the drawer under it`);
  };

  // the field of the room: at the bottom of the screen, on the home bar
  const fieldBox = await page.locator(".room-foot .composer").boundingBox();
  if (!fieldBox) report.push("!! the room has no field");
  else {
    const gap = vh - (fieldBox.y + fieldBox.height);
    if (gap < SAFE.bottom - 1 || gap > SAFE.bottom + 10) report.push(`!! the field of the room ends ${Math.round(gap)}px above the bottom of the screen; the home bar is ${SAFE.bottom}px`);
  }
  const shellBox = await page.locator(".shell").boundingBox();
  if (!shellBox || Math.abs(shellBox.height - vh) > 1 || Math.abs(shellBox.y) > 1) report.push(`!! the app is not as tall as the screen: ${JSON.stringify(shellBox)}`);

  // the drawer
  if (await tap(page.locator(".nav-toggle"), "the drawer's button")) {
    await look("drawer");
    const drawer = await page.locator(".portico").boundingBox();
    if (!drawer || drawer.x < -1 || drawer.x + drawer.width > vw + 1) report.push(`!! the drawer is not inside the screen: ${JSON.stringify(drawer)}`);
    await reachable(page.locator(".portico-close"), "the button that closes the drawer");
    await reachable(page.locator(".portico form.search input"), "the drawer's search field");
    await tap(page.locator(".portico-close"), "close the drawer");
    if (await page.locator(".nav-open").count()) report.push("!! the drawer did not close by its button");
  }
  await tap(page.locator(".nav-toggle"), "the drawer's button, again");
  // beside the drawer, where a thumb closes it
  await page.touchscreen.tap(vw - 12, 320);
  await page.waitForTimeout(450);
  if (await page.locator(".nav-open").count()) report.push("!! the drawer did not close when the page beside it was touched");
  // the foot of the drawer, where the rooms are
  await tap(page.locator(".nav-toggle"), "the drawer's button, a third time");
  await page.locator(".portico").evaluate((el) => el.scrollTo(0, 99999));
  await page.waitForTimeout(250);
  await look("drawer-foot");
  await tap(page.locator(".portico-close"), "close the drawer from its foot").catch(() => {});
  if (await page.locator(".nav-open").count()) {
    report.push("!! the drawer, scrolled to its foot, has no way to close it on the screen");
    await page.touchscreen.tap(vw - 12, 320);
    await page.waitForTimeout(450);
  }

  // a message is touched: its tools
  const message = page.locator(`#m-${asked.id}`);
  const touch = async (which: ReturnType<Page["locator"]>, what: string) => {
    await which.scrollIntoViewIfNeeded();
    const open = await which.evaluate((el) => el.classList.contains("touched"));
    if (!open) await tap(which.locator(".body, .text, p").first(), what);
    // the middle of its words can be a name, which is a button of its own
    // and opens nobody's tools: the empty end of the message is then touched
    if (!open && !(await which.evaluate((el) => el.classList.contains("touched")))) {
      const box = await which.boundingBox();
      if (box) await which.tap({ position: { x: box.width - 6, y: Math.min(12, box.height / 2) } }).catch(() => {});
      await page.waitForTimeout(450);
    }
    if (!(await which.evaluate((el) => el.classList.contains("touched")))) report.push(`!! ${what}: touching it did not bring its tools`);
  };
  await touch(message, "a message");
  await look("message-tools");
  for (const name of ["React", "Answer", "More"]) await reachable(message.getByRole("button", { name, exact: true }), `${name}, among the tools of a message`);
  if (await tap(message.getByRole("button", { name: "React", exact: true }), "React")) await sheet("message-reaction-picker");
  await touch(message, "a message");
  if (await tap(message.getByRole("button", { name: "More", exact: true }), "More")) await sheet("message-more");
  await touch(message, "a message");
  await beside("message-more", () => tap(message.getByRole("button", { name: "More", exact: true }), "More, to close it beside"));

  // the last message of the room, where a layer has the least room below it
  const bottom = page.locator(`#m-${last.id}`);
  await touch(bottom, "the last message");
  if (await tap(bottom.getByRole("button", { name: "More", exact: true }), "More, at the bottom")) await sheet("message-more-at-bottom");
  await touch(bottom, "the last message");
  if (await tap(bottom.getByRole("button", { name: "React", exact: true }), "React, at the bottom")) await sheet("message-reaction-picker-at-bottom");

  // answering opens the thread: a place of its own, with its own way out
  await touch(message, "a message");
  if (await tap(message.getByRole("button", { name: "Answer", exact: true }), "Answer")) {
    const thread = page.getByRole("dialog", { name: "Thread" });
    await look("thread");
    const box = await thread.boundingBox();
    if (!box || Math.abs(box.height - vh) > 1 || Math.abs(box.y) > 1 || box.width > vw + 1) report.push(`!! the thread is not the size of the screen: ${JSON.stringify(box)}`);
    await reachable(thread.getByRole("button", { name: "Close the thread" }), "the button that closes the thread");
    const threadFoot = await thread.locator(".composer").boundingBox();
    if (threadFoot) {
      const gap = vh - (threadFoot.y + threadFoot.height);
      if (gap < SAFE.bottom - 1 || gap > SAFE.bottom + 10) report.push(`!! the field of the thread ends ${Math.round(gap)}px above the bottom of the screen; the home bar is ${SAFE.bottom}px`);
    } else report.push("!! the thread has no field");
    const threadField = thread.getByRole("textbox").first();
    await tap(threadField, "the thread's field");
    await threadField.fill("An answer written on a phone, long enough to take the field to a second line and then a third one too.");
    await look("thread-typed");
    await threadField.fill("@pi");
    await page.waitForTimeout(500);
    await look("thread-mention-list");
    await threadField.fill("");
    if (await tap(thread.getByRole("button", { name: "Emoji", exact: true }), "Emoji, in the thread")) await sheet("thread-emoji");
    await tap(thread.getByRole("button", { name: "Close the thread" }), "close the thread");
    await page.waitForTimeout(300);
    if (await thread.count()) report.push("!! the thread did not close by its button");
  }
  // and by the count under the message
  if (await tap(message.locator(".answers"), "the answers of a message")) {
    await look("thread-by-its-answers");
    await tap(page.getByRole("dialog", { name: "Thread" }).getByRole("button", { name: "Close the thread" }), "close the thread, again");
  }

  // what the composer opens
  const field = page.locator(".room-foot").getByRole("textbox", { name: "Message" });
  await tap(field, "the message field");
  await field.fill("A line written on a phone, long enough to take the field to a second line and then a third one too.");
  await look("room-typed");
  await field.fill("@pi");
  await page.waitForTimeout(500);
  await look("mention-list");
  await field.fill("");
  await field.blur();
  for (const [label, name] of [["Emoji", "composer-emoji"], ["Gif", "composer-gif"], ["Ask the room", "composer-poll"], ["Send later", "composer-later"]] as const) {
    const button = page.locator(".room-foot").getByRole("button", { name: label, exact: true });
    await reachable(button, `${label}, under the field`);
    if (await tap(button, label)) await sheet(name);
    await beside(name, () => tap(button, `${label}, to close it beside`));
  }

  // files on their way under the field: a picture sent up, a report held on
  // its way, and a film refused for its size, each with its own way out
  {
    // One file is held on its way, in the page itself: its request is kept
    // from leaving until the pictures are taken. Not with page.route - the
    // WebKit this runs in hands a route no upload at all (the handler is
    // never called for a request with a file in it), so the file went up
    // at once and there was nothing left to stop.
    await page.evaluate(() => {
      const send = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.send = function (body) {
        const held = body instanceof FormData && ([...body.values()] as unknown[]).some((v) => v instanceof File && v.name.includes("held-on-its-way"));
        if (!held) return send.call(this, body);
        // a request that never left is stopped in silence by the browser: this one
        // says it was stopped, as one on its way does
        this.abort = () => void this.dispatchEvent(new ProgressEvent("abort"));
      };
      (window as unknown as { unhold: () => void }).unhold = () => void (XMLHttpRequest.prototype.send = send);
    });
    const release = () => page.evaluate(() => (window as unknown as { unhold: () => void }).unhold());
    await page.locator(".room-foot input[type=file]").setInputFiles([
      { name: "the-garden-in-april.png", mimeType: "image/png", buffer: png(900, 1200) },
      { name: "the-quarter-in-numbers-held-on-its-way.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(400 * 1024, 37) },
      { name: "the-whole-afternoon.mov", mimeType: "video/quicktime", buffer: Buffer.alloc(26 * 1024 * 1024, 1) },
    ]);
    await page.waitForTimeout(1500);
    await look("composer-uploads");
    const pending = page.locator(".room-foot .pending");
    await reachable(pending.getByRole("button", { name: /^Stop uploading/ }), "the button that stops a file on its way");
    await reachable(pending.getByRole("button", { name: /^Remove the-whole/ }), "the button that puts away a refused file");
    await tap(pending.getByRole("button", { name: /^Stop uploading/ }), "stop the file on its way");
    await tap(pending.getByRole("button", { name: /^Remove the-whole/ }), "put away the refused file");
    await tap(pending.getByRole("button", { name: /^Remove the-garden/ }), "take back the picture");
    if (await pending.locator("li").count()) report.push("!! the files under the field did not all go by their buttons");
    await release();
  }

  // the room's pinned messages
  const pins = page.locator('.room-tools [aria-label="Pinned messages"]');
  await reachable(pins, "Pinned messages");
  if (await tap(pins, "Pinned messages")) await sheet("pinned");

  // a person's card
  if (await tap(bottom.locator("button.name").first(), "a name")) {
    await look("profile-card");
    const close = page.locator(".profile-scrim").getByRole("button", { name: "Close" });
    await reachable(close, "the button that closes a person's card");
    await tap(close, "close the card");
    if (await page.locator(".profile-scrim").count()) report.push("!! a person's card did not close by its button");
  }

  // go anywhere, from the drawer: a phone has no Ctrl K
  await tap(page.locator(".nav-toggle"), "the drawer's button");
  if (await tap(page.locator(".portico").getByRole("button", { name: /Go to/ }), "Go to…")) {
    await look("go-anywhere");
    const where = page.getByRole("dialog", { name: "Go to a room or a person" });
    const box = await where.boundingBox();
    if (!box || box.x < -1 || box.x + box.width > vw + 1 || box.y < SAFE.top - 1 || box.y + box.height > vh + 1) report.push(`!! go anywhere is not inside the screen: ${JSON.stringify(box)}`);
    const close = where.getByRole("button", { name: "Close" });
    if (await close.count()) await tap(close, "close go anywhere");
    else {
      await page.touchscreen.tap(vw / 2, vh - SAFE.bottom - 20);
      await page.waitForTimeout(400);
    }
    if (await where.count()) report.push("!! go anywhere has no way out for a finger");
  }
  if (await page.locator(".nav-open").count()) {
    await page.touchscreen.tap(vw - 12, 320);
    await page.waitForTimeout(400);
  }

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
    [`/w/${slug}/security`, "workspace-security"],
    // how long its people stay signed in, which the owner decides, in the middle of that page
    [`/w/${slug}/settings#sessions`, "workspace-sessions"],
    // taking it with you: the export the owner prepares and downloads once
    [`/w/${slug}/settings#export`, "workspace-export"],
    ["/settings", "account"],
    ["/app", "workspaces"],
    ["/admin", "admin"],
  ] as const) {
    await page.goto(path);
    await settle();
    await look(name);
    // and the foot of a long page
    // whatever scrolls on this page, to its end: the page itself does not
    const moved = await page.evaluate(() => {
      let moved = 0;
      for (const el of Array.from(document.querySelectorAll<HTMLElement>(".stage, .stage *"))) {
        if (el.scrollHeight - el.clientHeight < 8) continue;
        const flow = getComputedStyle(el).overflowY;
        if (flow !== "auto" && flow !== "scroll") continue;
        el.scrollTop = el.scrollHeight;
        moved += el.scrollTop;
      }
      window.scrollTo(0, 99999);
      return moved + window.scrollY;
    });
    await page.waitForTimeout(250);
    if (moved > 0) {
      await look(`${name}-foot`);
      // the last thing on the page is above the home bar, where it can be read and pressed
      const last = await page.evaluate(() => {
        const all = Array.from(document.querySelectorAll<HTMLElement>(".stage button, .stage a, .stage input, .stage select, .stage p, .stage li")).filter((el) => el.getBoundingClientRect().height > 0 && !el.closest(".portico") && !(el.closest("details:not([open])") && !el.closest("summary")));
        const el = all[all.length - 1];
        return el ? Math.round(el.getBoundingClientRect().bottom) : 0;
      });
      if (last > vhAll - SAFE.bottom + 1) report.push(`!! ${name}: the foot of the page ends at ${last}, under the home bar (${vhAll - SAFE.bottom})`);
    }
  }

  // the instance's own page, where its work is, as the instance admin
  // playwright.config.ts names: with something given up to be seen, a post
  // to an address this server may not post to
  {
    const { defaultBrowserType: _, ...device } = DEVICE;
    const context = bounded(await browser.newContext({ ...device, baseURL: BASE, locale: "en-GB" }));
    await context.addInitScript(BARS);
    const boss = await context.newPage();
    await boss.goto("/login");
    const creds = { username: "e2eadmin", password: "correct horse battery staple" };
    await api({ context }, "POST", "/api/signup", { email: `e2eadmin-${run}@example.test`, displayName: "Instance admin", ...creds }).catch(() => api({ context }, "POST", "/api/login", creds));
    const opera = `opera-${run}`;
    await api({ context }, "POST", "/api/workspaces", { slug: opera, name: "Opera" });
    const room = (await api({ context }, "GET", `/api/w/${opera}`)).channels.find((c: any) => c.slug === "general");
    await api({ context }, "POST", `/api/w/${opera}/outgoing`, { name: "Nowhere", channelId: room.id, url: "http://127.0.0.1:9/hooks/out", trigger: "" }).catch(() => {});
    await api({ context }, "POST", `/api/w/${opera}/channels/${room.id}/messages`, { body: "a word for nobody" });
    await boss.waitForTimeout(3000);
    await boss.goto("/admin?tab=work");
    await boss.waitForLoadState("load");
    await boss.waitForTimeout(700);
    if (!(await boss.locator(".job-error").count())) report.push("!! admin-work: no job given up is shown");
    await look("admin-work", boss);
    await boss.evaluate(() => window.scrollTo(0, 99999));
    await boss.waitForTimeout(250);
    await look("admin-work-foot", boss);
    // the buttons of the last one given up are above the home bar
    const last = await boss.evaluate(() => {
      const all = Array.from(document.querySelectorAll<HTMLElement>(".admin-acts button"));
      const el = all[all.length - 1];
      return el ? Math.round(el.getBoundingClientRect().bottom) : 0;
    });
    if (last > vhAll - SAFE.bottom + 1) report.push(`!! admin-work: its last button ends at ${last}, under the home bar (${vhAll - SAFE.bottom})`);
    // and asking whether to throw one away fits on the screen
    const throwAway = boss.locator(".admin-acts").last().getByRole("button", { name: "throw away" });
    if (await throwAway.count()) {
      await tap(throwAway, "throw away a job given up");
      await look("admin-work-throw-away", boss);
    }
    await context.close();
  }

  // the people of the workspace as an owner keeps them: a guest with a last
  // day, somebody deactivated, a link for many in flight, and the dialogs
  // that write invites, opened and answered
  {
    const gina = await someone(browser, "Gina");
    const nino = await someone(browser, "Nino");
    const teo = await someone(browser, "Teo");
    const until = new Date(Date.now() + 12 * 86_400_000).toISOString();
    const forGina = await api(ada, "POST", `${W}/invites`, { role: "guest", until, rooms: [general.id] });
    await api(gina, "POST", `/api/invites/${forGina.token}/accept`);
    const forNino = await api(ada, "POST", `${W}/invites`, { role: "member" });
    await api(nino, "POST", `/api/invites/${forNino.token}/accept`);
    await api(nino, "POST", `${G}/messages`, { body: "Leaving the notes in the shared folder before I go." });
    await api(ada, "POST", `${W}/members/${nino.id}/deactivate`);
    const many = await api(ada, "POST", `${W}/invites`, { role: "member", maxUses: 40, days: 14 });
    await api(teo, "POST", `/api/invites/${many.token}/accept`);
    const people = `/w/${slug}/people`;
    await page.goto(people);
    await settle();
    await look("people-states");
    await page.goto(`${people}?show=guests`);
    await settle();
    await tap(page.locator(".last-day summary"), "a guest's last day");
    await look("people-last-day");
    await page.goto(`${people}?show=away`);
    await settle();
    await look("people-deactivated");
    await page.goto(room);
    await settle(1200);
    await look("room-deactivated-mark");
    await page.goto(people);
    await settle();
    const link = page.locator(".invite-more").filter({ hasText: "A link for many people" });
    await tap(link.locator("summary"), "a link for many");
    await link.getByLabel("How many people").fill("12");
    await tap(link.getByRole("button", { name: "Write the link" }), "write the link");
    await settle();
    await page.locator(".invite-more .fresh-invite").first().scrollIntoViewIfNeeded().catch(() => {});
    await look("people-link-written");
    const bulk = page.locator(".invite-more").filter({ hasText: "Invite many people by email" });
    await tap(bulk.locator("summary"), "invite many");
    await bulk.getByLabel("Addresses").fill("ada.lovelace@example.test\nlinus.torvalds@example.test, grace.hopper@a-rather-long-domain-name.example.test");
    await look("people-bulk-form");
    await tap(bulk.getByRole("button", { name: "Invite them" }), "invite them");
    await settle();
    await page.locator(".written").first().scrollIntoViewIfNeeded().catch(() => {});
    await look("people-bulk-written");
    await page.locator(".invites").first().scrollIntoViewIfNeeded().catch(() => {});
    await look("people-waiting");
  }

  // recent activity on the account's page, and what "this wasn't me" opens
  await page.goto("/settings");
  await settle();
  await page.evaluate(() => document.getElementById("activity")?.scrollIntoView({ block: "start" }));
  await settle(300);
  await look("account-activity");
  if (await tap(page.locator("#activity summary"), "this wasn't me")) {
    await page.evaluate(() => document.querySelector("#activity .not-me")?.scrollIntoView({ block: "center" }));
    await settle(300);
    await look("account-not-me");
    await reachable(page.locator("#activity .not-me a").first(), "the way to sign the others out");
    if (await tap(page.locator("#activity .not-me a").first(), "sign every other browser out")) {
      await settle(300);
      await reachable(page.getByRole("button", { name: "Sign the others out" }), "the button that signs the others out");
    }
  }
  // the filters of the workspace's log, opened by a finger
  await page.goto(`/w/${slug}/security`);
  await settle();
  for (const [control, what] of [
    [page.getByRole("button", { name: "Show" }), "the log's Show button"],
    [page.getByRole("link", { name: "CSV" }), "the log's CSV download"],
  ] as const) {
    // a finger scrolls a control to the middle: the browser's own "if needed" ignores the home bar
    await control.first().evaluate((el) => el.scrollIntoView({ block: "center" })).catch(() => {});
    await page.waitForTimeout(200);
    await reachable(control, what);
  }

  // the instance's security log, as its admin holds it
  const { defaultBrowserType: _engine, ...held } = DEVICE;
  const root = await instanceAdmin(browser, { ...held, baseURL: BASE, locale: "en-GB" });
  await root.context.addInitScript(BARS);
  for (const [path, name] of [["/admin?tab=security", "admin-security"], ["/admin?tab=security&kind=signin", "admin-security-signins"]] as const) {
    await root.page.goto(path);
    await root.page.waitForLoadState("load");
    await root.page.waitForTimeout(700);
    // the admin page's numbers come first: the log is under its tabs
    await root.page.evaluate(() => document.querySelector(".tabs")?.scrollIntoView({ block: "start" }));
    await root.page.waitForTimeout(300);
    n += 1;
    const file = `${String(n).padStart(2, "0")}-${name}`;
    await root.page.screenshot({ path: `${OUT}/${file}.png` });
    report.push(`## ${file}`, ...(await within(root.page.evaluate(LEAVES), "looking at the page")).map((line: string) => `- ${line}`), "");
  }
  if (!root.page.url().includes("tab=security")) report.push("!! the instance admin was not let into the security log");

  // bringing a workspace in, as the instance admin does it: the form, and a
  // finger reaching its button
  await root.page.goto("/import");
  await root.page.waitForLoadState("load");
  await root.page.waitForTimeout(500);
  n += 1;
  await root.page.screenshot({ path: `${OUT}/${String(n).padStart(2, "0")}-import.png`, fullPage: true });
  report.push(`## ${String(n).padStart(2, "0")}-import`, ...(await within(root.page.evaluate(LEAVES), "looking at the page")).map((line: string) => `- ${line}`), "");
  const bring = root.page.getByRole("button", { name: "Bring it in" });
  await bring.scrollIntoViewIfNeeded().catch(() => {});
  await reachable(bring, "the import's Bring it in button");

  // signed out
  const outside = bounded(await browser.newContext({ ...(({ defaultBrowserType: _, ...d }) => d)(DEVICE), baseURL: BASE, locale: "en-GB" }));
  const door = await outside.newPage();
  for (const [path, name] of [["/", "landing"], ["/login", "login"], ["/signup", "signup"], ["/forgot", "forgot"], ["/about", "about"], ["/privacy", "privacy"]] as const) {
    await door.goto(path);
    await door.waitForLoadState("load");
    await door.waitForTimeout(500);
    n += 1;
    const file = `${String(n).padStart(2, "0")}-${name}`;
    await door.screenshot({ path: `${OUT}/${file}.png` });
    report.push(`## ${file}`, ...(await within(door.evaluate(LEAVES), "looking at the door")).map((line: string) => `- ${line}`), "");
  }

  writeFileSync(`${OUT}/report.md`, `engine ${ENGINE}, ${process.env.PHONE_DEVICE ?? "iPhone 13"}, ${DEVICE.viewport.width}x${DEVICE.viewport.height}\n\n${report.join("\n")}\n`);
  await browser.close();
  // what a finger could not do, or what stood off the screen, fails the run:
  // a line in a report nobody reads is how these were shipped once
  const wrong = report.filter((line) => line.startsWith("!!"));
  if (wrong.length) throw new Error(`${wrong.length} things are wrong on a phone:\n${wrong.join("\n")}`);
});

// The doors of a server that signs people in through its identity provider
// only (SIGNIN=provider, with OIDC_* set): what the login, signup, forgotten
// password and reset pages say, the password folded away for the admins,
// opened by a finger, and the admin page of one of those admins.
//   SIGNIN=provider OIDC_ISSUER=... SHOTS=1 bunx playwright test phone -g provider
// PHONE_ADMIN names an account INSTANCE_ADMINS names, with the probes'
// password: probes/policy.ts leaves policyadmin behind.
test("the doors of a server that signs in through a provider only", async ({ request }) => {
  test.skip((await (await request.get(`${BASE}/api/instance`)).json()).signin !== "provider", "SIGNIN is not provider");
  test.setTimeout(300_000);
  mkdirSync(OUT, { recursive: true });
  const browser = await (ENGINE === "webkit" ? webkit : chromium).launch();
  const { defaultBrowserType: _, ...device } = DEVICE;
  const context = bounded(await browser.newContext({ ...device, baseURL: BASE, locale: "en-GB" }));
  await context.addInitScript(BARS);
  const page = await context.newPage();
  const report: string[] = [];
  const look = async (file: string) => {
    await page.waitForLoadState("load");
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/provider-${file}.png` });
    report.push(`## provider-${file}`, ...(await within(page.evaluate(LEAVES), "looking at the provider's page")).map((line: string) => `- ${line}`), "");
  };
  for (const [path, name] of [["/login", "login"], ["/signup", "signup"], ["/forgot", "forgot"], ["/reset/" + "0".repeat(64), "reset"]] as const) {
    await page.goto(path);
    await look(name);
  }
  // the way in for the admins, opened as a finger opens it
  await page.goto("/login");
  await page.getByText("Sign-in for the instance's admins, when the sign-in service is down").tap();
  await look("login-admins");
  const admin = process.env.PHONE_ADMIN;
  if (admin) {
    await page.getByLabel("Username or email").fill(admin);
    await page.getByLabel("Password", { exact: true }).fill("correct horse battery staple");
    await page.getByRole("button", { name: "Log in" }).tap();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"));
    await page.goto("/admin");
    await look("admin");
    await page.goto("/settings");
    await look("account");
  }
  writeFileSync(`${OUT}/provider-report.md`, `${report.join("\n")}\n`);
  await browser.close();
  // anything that leaves the screen, makes it zoom or is too small for a finger fails the run
  const wrong = report.filter((line) => line.startsWith("!!") || line.startsWith("- "));
  if (wrong.length) throw new Error(`${wrong.length} things are wrong on a phone:\n${wrong.join("\n")}`);
});
