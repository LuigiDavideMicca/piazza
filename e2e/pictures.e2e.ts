// Files on their way and the pictures they become: progress for each file,
// a way to stop each, a clear word when one cannot go, and a room that
// shows a picture's small copy in a box that does not move when it loads.
import { expect } from "@playwright/test";
import { api, person, png, uploadFile, workspace, test } from "./kit";

test("each file says how far it has gone, and can be stopped or tried again", async ({ browser, browserName }) => {
  const ada = await person(browser, "Ada");
  const { room } = await workspace("going", "Going", ada);
  const page = ada.page;
  await page.goto(room);
  const foot = page.locator(".room-foot");
  const input = foot.locator("input[type=file]");

  // a slow line, so that a file is seen on its way
  const cdp = browserName === "chromium" ? await ada.context.newCDPSession(page) : null;
  await cdp?.send("Network.emulateNetworkConditions", { offline: false, latency: 20, downloadThroughput: -1, uploadThroughput: 256 * 1024 });

  const big = Buffer.alloc(3 * 1024 * 1024, 7);
  await input.setInputFiles([{ name: "the-quarter.bin", mimeType: "application/octet-stream", buffer: big }]);
  const going = foot.locator(".pending li.going");
  await expect(going).toHaveCount(1);
  const bar = going.getByRole("progressbar", { name: "Uploading the-quarter.bin" });
  await expect(bar).toBeVisible();
  // it moves, and the send button waits for it
  await expect.poll(async () => Number(await bar.getAttribute("aria-valuenow")), { timeout: 10_000 }).toBeGreaterThan(0);
  await expect(foot.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  // stopped, it is gone: no file, nothing to wait for
  await going.getByRole("button", { name: "Stop uploading the-quarter.bin" }).click();
  await expect(going).toHaveCount(0);
  await cdp?.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

  // a file over the limit is refused here, before a byte travels, and says so on its own line
  await input.setInputFiles([{ name: "the-film.mov", mimeType: "video/quicktime", buffer: Buffer.alloc(26 * 1024 * 1024, 1) }]);
  const refused = foot.locator(".pending li.failed");
  await expect(refused.getByRole("alert")).toHaveText("over the 25 MB a file may weigh");
  await expect(refused.getByRole("button", { name: "Try the-film.mov again" })).toHaveCount(0);
  await refused.getByRole("button", { name: "Remove the-film.mov" }).click();
  await expect(refused).toHaveCount(0);

  // a connection that drops: the file says so, and goes the second time
  await page.route("**/attachments", (route) => route.abort("connectionreset"));
  await input.setInputFiles([{ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("what was said") }]);
  await expect(refused.getByRole("alert")).toHaveText("the connection dropped");
  await page.unroute("**/attachments");
  await refused.getByRole("button", { name: "Try notes.txt again" }).click();
  await expect(refused).toHaveCount(0);
  const sent = foot.locator(".pending li:not(.going)");
  await expect(sent).toContainText("notes.txt");
  await foot.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.locator(".message").filter({ hasText: "notes.txt" })).toHaveCount(1);
});

test("a room shows a picture's small copy in its own box, and the lightbox the picture", async ({ browser }) => {
  const ada = await person(browser, "Ada");
  const { W, general, room } = await workspace("pictures", "Pictures", ada);
  const picture = await uploadFile(ada, `${W}/channels/${general.id}/attachments`, "harbour.png", "image/png", png(1200, 900));
  expect([picture.width, picture.height]).toEqual([1200, 900]);
  await api(ada, "POST", `${W}/channels/${general.id}/messages`, { body: "the harbour", attachments: [picture.id] });
  // the queue makes the copies
  await expect
    .poll(async () => ((await api(ada, "GET", `${W}/channels/${general.id}/messages`)).messages as any[]).flatMap((m) => m.attachments)[0]?.thumb, { timeout: 15_000 })
    .toBe(`/api/attachments/${picture.id}/thumb/640`);

  const page = ada.page;
  // the box is the picture's shape before a byte of it has come
  await page.route(`**/thumb/640`, async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await page.goto(room);
  const img = page.locator(".picture img");
  await expect(img).toHaveAttribute("src", `/api/attachments/${picture.id}/thumb/640`);
  const before = await img.boundingBox();
  expect(before && Math.round(before.width)).toBe(352);
  expect(before && Math.round(before.height)).toBe(264);
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBe(640);
  const after = await img.boundingBox();
  expect([after?.width, after?.height].map((n) => Math.round(n ?? 0))).toEqual([352, 264]);

  // the lightbox opens the picture itself
  await img.click();
  const box = page.getByRole("dialog", { name: "harbour.png" });
  await expect(box.locator("img")).toHaveAttribute("src", `/api/attachments/${picture.id}`);
  await expect.poll(() => box.locator("img").evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBe(1200);
  await box.getByRole("button", { name: "close" }).click();
  await expect(box).toHaveCount(0);

  // the files of the room are listed from the smallest copy
  await page.goto(`/w/${room.split("/")[2]}/files`);
  await expect(page.locator(".file-rows img").first()).toHaveAttribute("src", `/api/attachments/${picture.id}/thumb/160`);
});
