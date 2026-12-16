// Files sealed where they are kept: nobody who uses piazza sees a
// difference - a picture, its small copy, the lightbox and a download are
// what they were - and the pages say what the server does: the admin page
// to whoever runs it, the privacy page to everybody. The same spec passes
// on a server with a DATA_KEY and on one without; what it expects of the
// pages follows what the server says of itself.
import { expect } from "@playwright/test";
import { BASE, api, instanceAdmin, person, png, uploadFile, workspace, test } from "./kit";

test("a picture and a file come back as they were sent, sealed or not", async ({ browser }) => {
  const ada = await person(browser, "Ada");
  const { W, general, room } = await workspace("rest", "At rest", ada);
  const picture = await uploadFile(ada, `${W}/channels/${general.id}/attachments`, "quay.png", "image/png", png(800, 600));
  const text = Buffer.from("the minutes of the quay committee\n".repeat(4000));
  const file = await uploadFile(ada, `${W}/channels/${general.id}/attachments`, "minutes.txt", "text/plain", text);
  await api(ada, "POST", `${W}/channels/${general.id}/messages`, { body: "the quay", attachments: [picture.id, file.id] });
  await expect
    .poll(async () => ((await api(ada, "GET", `${W}/channels/${general.id}/messages`)).messages as any[]).flatMap((m) => m.attachments)[0]?.thumb, { timeout: 15_000 })
    .toBe(`/api/attachments/${picture.id}/thumb/640`);

  const page = ada.page;
  await page.goto(room);
  const img = page.locator(".picture img");
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBe(640);
  await img.click();
  const box = page.getByRole("dialog", { name: "quay.png" });
  await expect.poll(() => box.locator("img").evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBe(800);
  await box.getByRole("button", { name: "close" }).click();

  // byte for byte, whole and by a range
  const whole = await ada.context.request.get(`${BASE}/api/attachments/${file.id}`);
  expect(Buffer.compare(await whole.body(), text)).toBe(0);
  const part = await ada.context.request.get(`${BASE}/api/attachments/${file.id}`, { headers: { range: "bytes=65530-65600" } });
  expect(part.status()).toBe(206);
  expect(Buffer.compare(await part.body(), text.subarray(65530, 65601))).toBe(0);
});

test("the admin page and the privacy page say whether the files are sealed", async ({ browser }) => {
  // three pages and a second browser, one of them in Italian
  test.setTimeout(90_000);
  const admin = await instanceAdmin(browser);
  const page = admin.page;
  const instance = await api(admin, "GET", "/api/instance");
  const overview = await api(admin, "GET", "/api/admin/overview");
  expect(overview.filesAtRest.sealing).toBe(instance.filesSealed);

  await page.goto("/admin");
  const fact = page.locator("ul.facts li").filter({ hasText: "Files at rest:" });
  await expect(fact).toHaveCount(1);
  if (instance.filesSealed) {
    await expect(fact.locator("strong")).toContainText(`sealed with key ${overview.filesAtRest.keyId}`);
    expect(overview.filesAtRest.keyId).toMatch(/^[0-9a-f]{8}$/);
  } else {
    await expect(fact.locator("strong")).toHaveText("kept as they were sent - set DATA_KEY to seal them");
  }

  await page.goto("/privacy");
  const article = page.locator("article.prose");
  if (instance.filesSealed) {
    await expect(article).toContainText("are kept encrypted where this server stores them");
    await expect(article).toContainText("Their names and sizes, and the messages themselves, are not encrypted this way.");
  } else {
    await expect(article).toContainText("Files are kept as they were sent");
  }

  // in Italian, the same sentence in its own words
  const italian = await browser.newContext({ locale: "it-IT", extraHTTPHeaders: { "accept-language": "it" } });
  const it = await italian.newPage();
  await it.goto(`${BASE}/privacy`);
  await expect(it.locator("article.prose")).toContainText(instance.filesSealed ? "sono conservati cifrati" : "sono conservati così come sono stati inviati");
});
