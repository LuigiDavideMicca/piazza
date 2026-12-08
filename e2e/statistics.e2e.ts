import { expect, test } from "@playwright/test";
import { BASE, api, instanceAdmin, person, workspace } from "./kit";

test("statistics are read by a workspace's admins only, as charts with tables, a range and CSV", async ({ browser }) => {
  test.setTimeout(90_000);
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const gina = await person(browser, "gina");
  const { slug, W } = await workspace("st", "Counted", olga, [
    [marco, "member"],
    [gina, "guest"],
  ]);

  // a member and a guest are sent back, and the api refuses them
  await marco.page.goto(`/w/${slug}/statistics`);
  await expect(marco.page).toHaveURL(new RegExp(`/w/${slug}/rooms`));
  await expect(api(marco, "GET", `${W}/statistics`)).rejects.toThrow(/403/);
  await expect(api(gina, "GET", `${W}/statistics/export`)).rejects.toThrow(/403/);
  await expect(marco.page.locator("nav.portico")).not.toContainText("Statistics");

  // the owner finds them in the sidebar
  const page = olga.page;
  await page.goto(`/w/${slug}`);
  await page.locator("nav.portico").getByRole("link", { name: "Statistics" }).click();
  await expect(page.getByRole("heading", { name: "Statistics", level: 1 })).toBeVisible();
  await expect(page.locator(".statistics")).toContainText("Counts only");
  await expect(page.locator(".stats-tiles")).toContainText("Messages");

  // a range: by week over ninety days, and one refused falls back to thirty days
  await page.getByRole("link", { name: "90 days" }).click();
  await expect(page.getByLabel("By")).toHaveValue("week");
  await page.goto(`/w/${slug}/statistics?from=2020-01-01&to=2026-01-01`);
  await expect(page.getByRole("alert")).toContainText("a range of up to two years");

  // the numbers as CSV, held back where the page holds them back
  const res = await olga.context.request.get(`${BASE}${W}/statistics/export?by=day`);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("text/csv");
  expect((await res.text()).split("\n")[0]).toBe("day,messages,active_people,files,file_bytes,voice_messages,calls,members,joined,storage_bytes");
  const rooms = await olga.context.request.get(`${BASE}${W}/statistics/export?table=rooms`);
  expect((await rooms.text()).split("\n")[0]).toBe("id,name,kind,messages,files");

  // nothing in any answer names a person
  const stats = await api(olga, "GET", `${W}/statistics`);
  expect(JSON.stringify(stats)).not.toContain(marco.username);
  expect(stats.minCount).toBeGreaterThanOrEqual(3);
});

test("the instance's statistics, for whoever runs it: charts, each with its table, and the workspaces", async ({ browser }) => {
  const admin = await instanceAdmin(browser);
  const page = admin.page;
  await page.goto("/admin?tab=statistics");
  await expect(page.getByRole("link", { name: "Statistics" })).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".stats-tiles")).toContainText("Accounts");
  // counted at the start of this server: the charts are drawn, each one an image with words
  const chart = page.locator("figure.chart svg[role=img]").first();
  await expect(chart).toHaveAttribute("aria-label", /Messages/);
  await page.getByText("The same numbers as a table").click();
  await expect(page.locator(".stats-table table tbody tr").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "By workspace" })).toBeVisible();
  // and nobody else has an instance to read
  const someone = await person(browser, "nosy");
  await expect(api(someone, "GET", "/api/admin/statistics")).rejects.toThrow(/404/);
});
