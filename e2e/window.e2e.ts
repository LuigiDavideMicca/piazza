import { expect } from "@playwright/test";
import { api, person, workspace, test } from "./kit";

// lib/window.ts: the page holds at most this many messages of a room
const WINDOW = 300;

// A long room read back to its beginning and forward again: the page never
// holds more than a window of it, and every way about it still works - the
// earlier and later buttons, a jump to an old message, the way back to the
// latest, what is said meanwhile.
test("a long room is read through a window of it", async ({ browser }) => {
  test.setTimeout(180_000);
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { W, general, room } = await workspace("wi", "Long room", olga, [[marco, "member"]]);
  const G = `${W}/channels/${general.id}`;

  // more than the window, written twenty at a time
  const total = WINDOW + 60;
  const said: Array<{ id: number }> = [];
  for (let i = 0; i < total; i += 20) {
    const batch = await Promise.all(
      Array.from({ length: Math.min(20, total - i) }, (_, j) => api(marco, "POST", `${G}/messages`, { body: `line ${String(i + j).padStart(3, "0")} of the long room` })),
    );
    said.push(...batch);
  }
  said.sort((a, b) => a.id - b.id);
  const oldest = said[0];
  const newest = said[said.length - 1];

  const page = olga.page;
  const listed = page.locator(".messages [role=log] ol > li.message");
  const earlier = page.locator(".messages").getByRole("button", { name: "earlier messages" });
  const later = page.locator(".messages").getByRole("button", { name: "later messages" });
  const first = () => listed.first().getAttribute("id");

  await page.goto(room);
  // unread, she arrives at the line above them; the newest is on the page
  await expect(page.locator(`#m-${newest.id}`)).toBeAttached();

  // back to the beginning, a page at a time: never more than the window
  for (let round = 0; round < 12 && (await earlier.count()) > 0; round++) {
    const was = await first();
    await earlier.click();
    await expect.poll(first).not.toBe(was);
    expect(await listed.count(), "messages on the page while reading back").toBeLessThanOrEqual(WINDOW);
  }
  await expect(page.locator(".beginning")).toBeVisible();
  await expect(page.locator(`#m-${oldest.id}`)).toBeAttached();
  // the newest have left the page: it is a window into the past now
  await expect(page.locator(`#m-${newest.id}`)).toHaveCount(0);
  await expect(later).toBeVisible();
  await expect(page.locator(".to-latest")).toBeVisible();

  // what is said meanwhile is counted, not added after a gap
  await api(marco, "POST", `${G}/messages`, { body: "said while olga reads the beginning" });
  await expect(page.locator(".to-latest")).toContainText("1 new");
  await expect(page.locator(".messages")).not.toContainText("said while olga reads the beginning");

  // forward again with the later button: the oldest leave, the earlier button is back
  for (let round = 0; round < 12 && (await later.count()) > 0; round++) {
    const was = await listed.last().getAttribute("id");
    await later.click();
    await expect.poll(() => listed.last().getAttribute("id")).not.toBe(was);
    expect(await listed.count(), "messages on the page while reading forward").toBeLessThanOrEqual(WINDOW);
  }
  await expect(earlier).toBeVisible();
  await expect(page.locator(`#m-${oldest.id}`)).toHaveCount(0);

  // a jump to a message the page let go of: read with what surrounds it
  const old = said[10];
  await page.evaluate((id) => (location.hash = `#m-${id}`), old.id);
  await expect(page.locator(`#m-${old.id}`)).toBeInViewport();
  expect(await listed.count()).toBeLessThanOrEqual(WINDOW);

  // and the way back to the latest, with what was said meanwhile
  await page.locator(".to-latest").click();
  await expect(page.locator(".messages")).toContainText("said while olga reads the beginning");
  await expect(page.locator(`#m-${newest.id}`)).toBeAttached();
  expect(await listed.count()).toBeLessThanOrEqual(WINDOW);

  // at the foot, what is said arrives on the page as it is said
  await api(marco, "POST", `${G}/messages`, { body: "and the room goes on" });
  await expect(page.locator(".messages")).toContainText("and the room goes on");
});
