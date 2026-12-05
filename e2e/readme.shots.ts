// The pictures in the README, taken from a real build with a conversation
// written for them:  SHOTS=1 bunx playwright test
// Nothing here asserts; it writes docs/screenshots/*.png.
import { test, type Browser, type Page } from "@playwright/test";
import { api, run, type Person } from "./kit";

const OUT = "docs/screenshots";
let n = 0;

async function someone(browser: Browser, name: string, size = { width: 1360, height: 960 }): Promise<Person> {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 2, locale: "en-GB" });
  const page = await context.newPage();
  await page.goto("/login");
  // the plain name when this database has nobody by it yet
  let username = name.toLowerCase();
  const form = () => ({ email: `${username}-${run}@example.test`, username, displayName: name, password: "correct horse battery staple" });
  let signed: any;
  for (const tail of ["", ".b", ".r", ".m", ".l", ".t", ".g", ".c", ".d", ".f", ".p", ".s", ".v", `${run.slice(-2)}${(n += 1)}`]) {
    username = name.toLowerCase() + tail;
    signed = await api({ context }, "POST", "/api/signup", form()).catch(() => null);
    if (signed) break;
  }
  return { context, page, id: signed.userId, username, name };
}

const settle = async (page: Page) => {
  // a room keeps a socket open: the network is never idle
  await page.waitForLoadState("load");
  await page.waitForTimeout(1200);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(2, 2);
  await page.waitForTimeout(150);
};
const phase = (page: Page, value: string) => page.addInitScript((v) => localStorage.setItem("piazza-phase", v), value);

test("the README's pictures", async ({ browser }) => {
  test.setTimeout(240_000);
  const ada = await someone(browser, "Ada");
  const piero = await someone(browser, "Piero");
  const nina = await someone(browser, "Nina");
  const slug = `bottega-${run}`;
  const W = `/api/w/${slug}`;
  await api(ada, "POST", "/api/workspaces", { slug, name: "Bottega" });
  for (const who of [piero, nina]) {
    const { token } = await api(ada, "POST", `${W}/invites`, { role: "member" });
    await api(who, "POST", `/api/invites/${token}/accept`);
  }
  const view = await api(ada, "GET", W);
  const general = view.channels.find((c: any) => c.slug === "general");
  for (const [roomSlug, name, topic] of [["design", "design", "What it looks like, and why"], ["releases", "releases", "What went out"], ["osteria", "osteria", "Lunch, mostly"]]) {
    await api(ada, "POST", `${W}/channels`, { slug: roomSlug, name, kind: "public", topic });
  }
  const G = `${W}/channels/${general.id}`;
  const say = (who: Person, body: string, replyTo?: number) => api(who, "POST", `${G}/messages`, replyTo ? { body, replyTo } : { body });
  const react = (who: Person, id: number, emoji: string) => api(who, "POST", `${G}/messages/${id}/reactions`, { emoji });

  await api(ada, "PATCH", "/api/profile", { displayName: "Ada", statusEmoji: "🌿", statusText: "in the garden until three", bio: "" }).catch(() => {});
  const first = await say(ada, "Morning. The **0.4** notes are nearly done: what is still missing from the list?");
  await api(ada, "POST", `${G}/polls`, { question: "When do we tag it?", options: ["Tonight", "Tomorrow morning", "After the weekend"], multiple: false });
  const second = await say(piero, "Two things from my side:\n- the export now streams, so a large workspace no longer waits\n- `OUTGOING_HOOKS` is refused at boot when it is not one of the three words");
  await react(ada, second.id, "👍");
  await react(nina, second.id, "👍");
  const code = await say(nina, "And the bot I wrote last night, all of it:\n```go\nfunc deploy(w http.ResponseWriter, r *http.Request) {\n\tsay(\"#releases\", \"0.4.0 is out\")\n}\n```");
  await react(piero, code.id, "🎉");
  const asked = await say(ada, `@${piero.username} can you read the upgrade notes once more before lunch?`);
  await say(piero, "Reading them now.", asked.id);
  await say(nina, "I have two notes on the backup paragraph, sending them here.", asked.id);
  await say(ada, "> the installer keeps a file you edited\nThat line is the one people will thank us for.", asked.id);
  await api(ada, "POST", `${G}/star`, {}).catch(() => {});
  await api(ada, "POST", `${W}/reminders`, { note: "tag v0.4.0", remindAt: new Date(Date.now() + 5 * 3600_000).toISOString(), messageId: 0, channelId: 0 }).catch(() => {});
  await api(ada, "POST", `${G}/scheduled`, { body: "0.4.0 is out. Thank you, all of you.", sendAt: new Date(Date.now() + 20 * 3600_000).toISOString() }).catch(() => {});
  await say(piero, `@${ada.username} the notes read well. One typo, fixed.`);

  const room = `/w/${slug}/c/${general.id}`;
  const page = ada.page;
  const shot = (name: string, p: Page = page) => p.screenshot({ path: `${OUT}/${name}.png` });

  // the room, by day
  await phase(page, "giorno");
  await page.goto(room);
  await settle(page);
  // a vote, so the question shows what it counts
  await page.locator(".poll").getByText("Tomorrow morning").click({ timeout: 4000 }).catch(() => {});
  await page.evaluate((id) => document.getElementById(`m-${id}`)?.scrollIntoView({ block: "start" }), second.id);
  await settle(page);
  await shot("room");

  // a thread, open beside it
  await page.locator(`#m-${asked.id}  .answers`).first().click({ timeout: 4000 }).catch(() => {});
  await settle(page);
  await shot("thread");
  await page.keyboard.press("Escape");

  // what opens over a message
  const message = page.locator(`#m-${second.id}`);
  await message.hover();
  await message.getByRole("button", { name: "More" }).click({ timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/more.png` });
  await page.keyboard.press("Escape");

  // go anywhere, and the list of keys
  await page.keyboard.press("Control+k");
  await page.waitForTimeout(300);
  await page.keyboard.type("re");
  await page.waitForTimeout(400);
  await shot("go-anywhere");
  await page.keyboard.press("Escape");

  // search with its filters
  await page.goto(`/w/${slug}/search?q=${encodeURIComponent(`from:${piero.username} notes`)}`);
  await settle(page);
  await shot("search");

  // what waits, and what is kept for a later hour
  await page.goto(`/w/${slug}/inbox`);
  await settle(page);
  await shot("waiting");
  await page.goto(`/w/${slug}/later`);
  await settle(page);
  await shot("later");

  // the account: a second step, the browsers signed in, the language
  await page.goto("/settings");
  await settle(page);
  await page.locator(".two-step").scrollIntoViewIfNeeded().catch(() => {});
  await shot("account");

  // after dark
  const night = await ada.context.newPage();
  await phase(night, "notte");
  await night.goto(room);
  await settle(night);
  await shot("room-night", night);
  await night.close();

  // in another language
  await ada.context.request.put("http://localhost:5100/api/profile/language", {
    data: { language: "it" },
    headers: { origin: "http://localhost:5100", "x-csrf-token": (await ada.context.cookies("http://localhost:5100")).find((c) => c.name === "borgo_csrf")?.value ?? "" },
  });
  const italian = await ada.context.newPage();
  await phase(italian, "giorno");
  await italian.goto(room);
  await settle(italian);
  await shot("room-italian", italian);
  await italian.close();

  // on a phone, as Nina
  const cookies = await nina.context.cookies();
  const phone = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await phone.addCookies(cookies);
  const small = await phone.newPage();
  await phase(small, "giorno");
  await small.goto(room);
  await settle(small);
  await shot("phone", small);
});
