// A token that listens, in a real browser: the pages for one's own tokens and
// for a workspace's bots say where a token listens and where the api is
// written down, the reference is served, and a script holding a token made
// on the page hears a room as it is spoken in - and stops hearing it when
// the token is withdrawn on the page.
import { expect } from "@playwright/test";
import { BASE, api, person, test, workspace } from "./kit";

test("a token made on the page listens to the rooms its person reads, and is heard no more once withdrawn", async ({ browser, playwright }) => {
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { slug, W, general } = await workspace("ls", "Listening", olga, [[marco, "member"]]);

  const page = marco.page;
  await page.goto(`/w/${slug}/tokens`);
  const ways = page.locator("#tokens .api-ways");
  await expect(ways).toContainText(`GET /api/w/${slug}/events`);
  await expect(ways.getByRole("link", { name: "the api's reference" })).toHaveAttribute("href", /docs\/api-reference\.md$/);
  await expect(ways.getByRole("link", { name: "OpenAPI" })).toHaveAttribute("href", "/api/openapi.json");
  await page.getByLabel("What it is for").fill("listener");
  await page.getByRole("button", { name: "Make a token" }).click();
  const token = await page.locator(".notice input[readonly]").inputValue();
  await page.getByRole("button", { name: "I have kept it" }).click();

  // the reference the link opens, served by this instance
  const anybody = await playwright.request.newContext({ baseURL: BASE });
  const reference = await anybody.get("/api/openapi.json");
  expect(reference.status()).toBe(200);
  expect((await reference.json()).paths["/api/w/{workspace}/events"].get["x-piazza-token"]).toBe("read");
  await anybody.dispose();

  // a script in a tab of its own, holding the token: it reads the stream
  // as it comes, frame by frame
  const script = await (await browser.newContext({ baseURL: BASE })).newPage();
  await script.goto("/login");
  await script.evaluate(
    ({ url, token }) => {
      const w = window as unknown as { heard: Array<{ event: string; data: any }> };
      w.heard = [];
      fetch(url, { headers: { authorization: `Bearer ${token}` } }).then(async (res) => {
        const reader = res.body!.getReader();
        const text = new TextDecoder();
        let held = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          held += text.decode(value, { stream: true });
          let cut: number;
          while ((cut = held.indexOf("\n\n")) >= 0) {
            const block = held.slice(0, cut);
            held = held.slice(cut + 2);
            const event = /^event: (.*)$/m.exec(block)?.[1];
            const data = /^data: (.*)$/m.exec(block)?.[1];
            if (event && data) w.heard.push({ event, data: JSON.parse(data) });
          }
        }
        w.heard.push({ event: "ended", data: null });
      });
    },
    { url: `${W}/events`, token },
  );
  const heard = () => script.evaluate(() => (window as unknown as { heard: Array<{ event: string; data: any }> }).heard);
  await expect.poll(async () => (await heard())[0]?.event).toBe("ready");

  await api(olga, "POST", `${W}/channels/${general.id}/messages`, { body: "is anybody listening?" });
  await expect.poll(async () => (await heard()).some((f) => f.event === "message" && f.data.data.body === "is anybody listening?")).toBe(true);
  const vault = await api(olga, "POST", `${W}/channels`, { slug: "vault", name: "vault", kind: "private", topic: "" });
  await api(olga, "POST", `${W}/channels/${vault.id}/messages`, { body: "not for marco" });
  await api(olga, "POST", `${W}/channels/${general.id}/messages`, { body: "for everybody" });
  await expect.poll(async () => (await heard()).some((f) => f.event === "message" && f.data.data.body === "for everybody")).toBe(true);
  expect((await heard()).some((f) => f.event === "message" && f.data.data.body === "not for marco")).toBe(false);

  // withdrawn on the page: the stream says so and ends
  await page.reload();
  await page.locator("#tokens").getByRole("button", { name: "Withdraw" }).click();
  await page.locator("#tokens").getByRole("button", { name: "yes: it opens nothing from now" }).click();
  await expect(page.getByText("You have no token here.")).toBeVisible();
  await expect.poll(async () => (await heard()).map((f) => f.event).slice(-2)).toEqual(["closed", "ended"]);
  await api(olga, "POST", `${W}/channels/${general.id}/messages`, { body: "after the withdrawal" });
  await script.waitForTimeout(500);
  expect((await heard()).some((f) => f.event === "message" && f.data.data.body === "after the withdrawal")).toBe(false);
  await script.context().close();
});

test("the bots of a workspace say where a bot listens, for whoever keeps them", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const { slug } = await workspace("lb", "Bots listen", olga);
  await olga.page.goto(`/w/${slug}/settings`);
  const ways = olga.page.locator(".api-ways").first();
  await expect(ways).toContainText(`GET /api/w/${slug}/events`);
  await expect(ways.getByRole("link", { name: "OpenAPI" })).toBeVisible();
});
