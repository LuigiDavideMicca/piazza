// Voice messages, said into a real browser: Chromium with a microphone that
// is not there (it plays a tone in its place) and nobody to ask for
// permission. The recording is made, sent, shown and played as a person
// does it; the microphone is let go as soon as it is not needed.
import { chromium, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { BASE, api, run, test, type Person } from "./kit";

let browser: Browser;
test.beforeAll(async () => {
  browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
});
test.afterAll(async () => {
  await browser?.close();
});

let made = 0;
// somebody signed in, with every track a device gave written down; a
// browser that refuses the microphone when asked, when deny is set
async function someone(name: string, deny = false): Promise<Person> {
  const context: BrowserContext = await browser.newContext({ baseURL: BASE, locale: "en-GB" });
  await context.addInitScript((refuse) => {
    const w = window as any;
    w.__given = [] as MediaStreamTrack[];
    const media = navigator.mediaDevices;
    const user = media.getUserMedia.bind(media);
    media.getUserMedia = async (constraints) => {
      if (refuse) throw new DOMException("Permission denied", "NotAllowedError");
      const stream = await user(constraints);
      w.__given.push(...stream.getTracks());
      return stream;
    };
  }, deny);
  const page = await context.newPage();
  await page.goto("/login");
  const username = `${name.toLowerCase()}${run.slice(-5)}r${(made += 1)}`;
  const signed = await api({ context }, "POST", "/api/signup", { email: `${username}@example.test`, username, displayName: name, password: "correct horse battery staple" });
  return { context, page, id: signed.userId, username, name };
}

const given = (page: Page) => page.evaluate(() => ((window as any).__given as MediaStreamTrack[]).map((t) => `${t.kind}:${t.readyState}`));

test("a voice message is recorded, sent, shown with its length and shape, and played; the microphone is let go", async () => {
  test.setTimeout(90_000);
  const olga = await someone("Olga");
  const marco = await someone("Marco");
  const slug = `rec-${run}`;
  const W = `/api/w/${slug}`;
  await api(olga, "POST", "/api/workspaces", { slug, name: "Recordings" });
  const { token } = await api(olga, "POST", `${W}/invites`, { role: "member" });
  await api(marco, "POST", `/api/invites/${token}/accept`);
  const view = await api(olga, "GET", W);
  const general = (view.channels as Array<{ id: number; slug: string }>).find((c) => c.slug === "general")!;

  const page = olga.page;
  await page.goto(`/w/${slug}/c/${general.id}`);
  const composer = page.locator(".composer");
  expect(await given(page), "nothing is asked of the microphone before the button is pressed").toEqual([]);

  // with something written, the button sends; with nothing, it records
  await composer.getByRole("textbox", { name: "Message" }).fill("hello");
  await expect(composer.getByRole("button", { name: "Record a voice message" })).toHaveCount(0);
  await composer.getByRole("textbox", { name: "Message" }).fill("");

  // thrown away: nothing is sent, and the microphone is closed
  await composer.getByRole("button", { name: "Record a voice message" }).click();
  await expect(composer.getByRole("group", { name: "Recording a voice message" })).toBeVisible();
  await expect(composer.getByRole("button", { name: "Stop and send the voice message" })).toBeEnabled();
  await composer.getByRole("button", { name: "Throw the recording away" }).click();
  await expect(composer.getByRole("group", { name: "Recording a voice message" })).toHaveCount(0);
  await expect.poll(() => given(page)).toEqual(["audio:ended"]);
  await expect(page.locator(".message .voice-player")).toHaveCount(0);

  // said and sent
  await composer.getByRole("button", { name: "Record a voice message" }).click();
  const timer = composer.getByRole("timer");
  await expect(timer).toContainText("/ 5:00");
  await expect(timer).toContainText("0:02", { timeout: 10_000 });
  await composer.getByRole("button", { name: "Stop and send the voice message" }).click();
  const said = page.locator(".message .voice-player");
  await expect(said).toHaveCount(1, { timeout: 15_000 });
  await expect.poll(() => given(page), { message: "the microphone is let go once it is sent" }).toEqual(["audio:ended", "audio:ended"]);
  await expect(said.locator(".voice-time")).toHaveText(/^0:0[2-4]$/);
  await expect(said.locator(".voice-wave span")).not.toHaveCount(0);

  // the other side sees it arrive, and plays it
  await marco.page.goto(`/w/${slug}/c/${general.id}`);
  const heard = marco.page.locator(".message .voice-player");
  await expect(heard).toHaveCount(1);
  await heard.getByRole("button", { name: "Play the voice message" }).click();
  await expect(heard.getByRole("button", { name: "Pause the voice message" })).toBeVisible();
  await expect.poll(() => heard.getByRole("slider").getAttribute("aria-valuetext"), { timeout: 10_000 }).toMatch(/^0:0[1-9] \//);
  await heard.getByRole("button", { name: "Pause the voice message" }).click();
  await expect(heard.getByRole("button", { name: "Play the voice message" })).toBeVisible();
  // and it is among the files, as a voice message
  await marco.page.goto(`/w/${slug}/files`);
  await expect(marco.page.locator(".file-rows")).toContainText("voice message · 0:0");

  await olga.context.close();
  await marco.context.close();
});

test("a browser that may not use the microphone says how to allow it, and sends nothing", async () => {
  const gina = await someone("Gina", true);
  const slug = `rec-no-${run}`;
  const W = `/api/w/${slug}`;
  await api(gina, "POST", "/api/workspaces", { slug, name: "Refused" });
  const view = await api(gina, "GET", W);
  const general = (view.channels as Array<{ id: number; slug: string }>).find((c) => c.slug === "general")!;
  const page = gina.page;
  await page.goto(`/w/${slug}/c/${general.id}`);
  await page.locator(".composer").getByRole("button", { name: "Record a voice message" }).click();
  await expect(page.locator(".composer [role=alert]")).toHaveText(/allow it for this site in the browser's settings/);
  await expect(page.locator(".composer").getByRole("textbox", { name: "Message" })).toBeVisible();
  await expect(page.locator(".message .voice-player")).toHaveCount(0);
  await gina.context.close();
});
