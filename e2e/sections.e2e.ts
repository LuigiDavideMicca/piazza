import { expect } from "@playwright/test";
import { api, person, workspace, test } from "./kit";

test("sections of one's own sidebar: made, filled by dragging and from the header, folded, ordered, and the same in every tab", async ({ browser }) => {
  test.setTimeout(90_000);
  const olga = await person(browser, "olga");
  const marco = await person(browser, "marco");
  const { slug, W, room } = await workspace("sect", "Sections", olga, [[marco, "member"]]);
  const clients = await api(olga, "POST", `${W}/channels`, { slug: "acme", name: "acme", kind: "public", topic: "" });
  const vault = await api(olga, "POST", `${W}/channels`, { slug: "vault", name: "vault", kind: "private", topic: "" });
  await api(olga, "POST", `${W}/channels/${vault.id}/members`, { userId: marco.id });

  const page = marco.page;
  const other = await marco.context.newPage();
  await page.goto(room);
  await other.goto(room);
  const side = (p = page) => p.locator("nav.portico");
  const section = (name: string, p = page) => side(p).locator("section.side-section", { has: p.getByRole("button", { name, exact: true }) });

  // a section made in one tab is in the other at once
  await side().getByRole("button", { name: "New section" }).click();
  await side().getByLabel("Name of the new section").fill("Clients");
  await side().getByRole("button", { name: "Save" }).click();
  await expect(section("Clients")).toBeVisible();
  await expect(section("Clients", other)).toBeVisible();
  await expect(section("Clients")).toContainText("Drag a room here");

  // a second name, and no two alike
  await side().getByRole("button", { name: "New section" }).click();
  await side().getByLabel("Name of the new section").fill("clients");
  await side().getByRole("button", { name: "Save" }).click();
  await expect(side().getByRole("alert")).toContainText("you have a section by that name already");
  await side().getByLabel("Name of the new section").fill("Team");
  await side().getByRole("button", { name: "Save" }).click();
  await expect(section("Team")).toBeVisible();

  // a room moved from its own header, as a finger or a keyboard would
  await page.goto(`/w/${slug}/c/${clients.id}`);
  await page.getByLabel("The section of your sidebar acme is in").selectOption({ label: "Clients" });
  await expect(section("Clients").locator("a.row")).toContainText("acme");
  await expect(section("Clients", other).locator("a.row")).toContainText("acme");
  await expect(side().locator("section").filter({ has: page.getByRole("heading", { name: "Rooms", exact: true }) })).not.toContainText("acme");

  // and one dragged in with the mouse, before it
  await page.goto(room);
  // a drag before the sidebar has hydrated lands on rows with no handlers
  // yet: the drag is tried again until the page takes it
  await expect(async () => {
    await side().locator("a.row", { hasText: "vault" }).dragTo(section("Clients").locator("li", { hasText: "acme" }));
    await expect(section("Clients").locator("a.row")).toHaveText([/vault/, /acme/], { timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  await expect(section("Clients", other).locator("a.row")).toHaveText([/vault/, /acme/]);

  // folded: what waits there and the room open now are still shown
  await section("Clients").getByRole("button", { name: "Clients", exact: true }).click();
  await expect(section("Clients").getByRole("button", { name: "Clients", exact: true })).toHaveAttribute("aria-expanded", "false");
  await expect(section("Clients").locator("a.row")).toHaveCount(0);
  await expect(section("Clients", other).locator("a.row")).toHaveCount(0);
  await section("Clients").getByRole("button", { name: "Clients", exact: true }).click();
  await expect(section("Clients").locator("a.row")).toHaveCount(2);

  // ordered from its menu
  await section("Team").getByRole("button", { name: "Options of the section Team" }).click();
  await section("Team").getByRole("button", { name: "Move up" }).click();
  await expect(side().locator("section.side-section .side-fold")).toHaveText(["Team", "Clients"]);
  await other.reload();
  await expect(side(other).locator("section.side-section .side-fold")).toHaveText(["Team", "Clients"]);

  // nobody else sees any of it
  const theirs = await api(olga, "GET", W);
  expect(theirs.sections).toEqual([]);

  // put out of the private room: it leaves the section, for good
  await api(olga, "DELETE", `${W}/channels/${vault.id}/members/${marco.id}`);
  const mine = await api(marco, "GET", `${W}/sections`);
  expect(mine.sections.find((s: { name: string }) => s.name === "Clients").rooms).toEqual([clients.id]);
  await page.reload();
  await expect(section("Clients").locator("a.row")).toHaveText([/acme/]);

  // deleted: its rooms go back where they were
  await section("Clients").getByRole("button", { name: "Options of the section Clients" }).click();
  await section("Clients").getByRole("button", { name: "Delete the section" }).click();
  await section("Clients").getByRole("button", { name: /yes, delete it/ }).click();
  await expect(section("Clients")).toHaveCount(0);
  await expect(side().locator("section").filter({ has: page.getByRole("heading", { name: "Rooms", exact: true }) })).toContainText("acme");

  // in their own copy of their data
  const copy = await api(marco, "GET", "/api/profile/export");
  expect(copy.sections.map((s: { name: string }) => s.name)).toContain("Team");
});
