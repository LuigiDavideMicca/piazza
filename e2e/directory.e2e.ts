// The identity provider's page of a workspace, in a real browser: an admin
// writes a rule and cannot write one that makes admins, the owner writes
// that one, looks at whom the provider would put away before letting it
// decide, and makes a SCIM token that is shown once. The suite's server has
// no provider and SCIM switched on (SCIM=on in the environment it is
// started with); without it the SCIM part says it is off.
import { expect } from "@playwright/test";
import { api, person, workspace, test } from "./kit";

test("an admin writes a rule, an owner the one that makes admins, lets the provider decide after seeing whom it would put away, and makes a SCIM token shown once", async ({ browser }) => {
  const olga = await person(browser, "olga");
  const ada = await person(browser, "ada");
  const marco = await person(browser, "marco");
  const { slug, W } = await workspace("dr", "Directory", olga, [[ada, "admin"], [marco, "member"]]);
  const vault = await api(olga, "POST", `${W}/channels`, { slug: "vault", name: "vault", kind: "private", topic: "" });

  // a member is sent back to the workspace
  await marco.page.goto(`/w/${slug}/directory`);
  await expect(marco.page).toHaveURL(new RegExp(`/w/${slug}(/c/\\d+)?$`));

  // the admin, from the settings
  const page = ada.page;
  await page.goto(`/w/${slug}/settings`);
  await page.getByRole("link", { name: "Rules and SCIM" }).click();
  await expect(page.getByRole("heading", { name: "Identity provider", level: 1 })).toBeVisible();
  const role = page.getByLabel("Its people are");
  await expect(role.locator("option", { hasText: "admins" })).toHaveCount(0);
  await page.getByLabel("The group, as the provider names it").fill("Engineering");
  await role.selectOption("member");
  await page.getByRole("group", { name: "And are let into" }).getByLabel("general").check();
  await page.getByRole("button", { name: "Save the rule" }).click();
  const rule = page.locator(".later-list li", { hasText: "Engineering" });
  await expect(rule).toContainText("makes its people members");
  await expect(rule).toContainText("lets them into #general");
  // the owner's parts are not the admin's
  await expect(page.getByRole("heading", { name: "The provider decides who is in" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "SCIM" })).toHaveCount(0);
  // nor is a rule that makes admins, from the api either
  await expect(api(ada, "PUT", `${W}/directory/rules`, { group: "Leads", role: "admin", rooms: [] })).rejects.toThrow(/403/);

  // the owner
  const desk = olga.page;
  await desk.goto(`/w/${slug}/directory`);
  await desk.getByLabel("The group, as the provider names it").fill("Leads");
  await desk.getByLabel("Its people are").selectOption("admin");
  await desk.getByRole("group", { name: "And are let into" }).getByLabel("vault").check();
  await desk.getByRole("button", { name: "Save the rule" }).click();
  await expect(desk.locator(".later-list li", { hasText: "Leads" })).toContainText("makes its people admins");
  await expect(desk.locator(".later-list li", { hasText: "Leads" })).toContainText(`#${vault.name}`);
  // whom it would put away, first
  await desk.getByRole("button", { name: "See whom it would put away" }).click();
  await expect(desk.getByText("Nobody: everybody the provider knows is let in by a rule.")).toBeVisible();
  await desk.getByRole("button", { name: "Switch it on" }).click();
  await desk.getByRole("button", { name: "yes: the provider decides" }).click();
  await expect(desk.getByText("It decides.")).toBeVisible();
  await desk.getByRole("button", { name: "Switch it off" }).click();
  await expect(desk.getByText("It does not decide: people come and go as the admins say.")).toBeVisible();

  // a SCIM token, shown once
  const scimOn = (await api(olga, "GET", `${W}/directory`)).scim;
  if (scimOn) {
    await expect(desk.getByText("No SCIM token yet.")).toBeVisible();
    await desk.getByRole("button", { name: "Make a SCIM token" }).click();
    const secret = desk.getByLabel("Its token");
    await expect(secret).toHaveValue(/^pzscim_[0-9a-f]{64}$/);
    await expect(desk.getByLabel("The address to give the provider")).toHaveValue(/\/api\/scim\/v2$/);
    await desk.getByRole("button", { name: "I have kept it" }).click();
    await expect(desk.getByLabel("Its token")).toHaveCount(0);
    const token = desk.locator("#scim .later-list li").first();
    await expect(token).toContainText("Made by olga");
    await expect(token).toContainText("never used");
    await token.getByRole("button", { name: "Withdraw" }).click();
    await token.getByRole("button", { name: "yes: it opens nothing from now" }).click();
    await expect(desk.getByText("No SCIM token yet.")).toBeVisible();
  } else {
    await expect(desk.getByText("SCIM is switched off on this server.")).toBeVisible();
  }

  // the rule taken away, and the security log says what was done
  await desk.locator(".later-list li", { hasText: "Engineering" }).getByRole("button", { name: "Remove" }).click();
  await desk.getByRole("button", { name: "yes: take the rule away" }).click();
  await expect(desk.locator(".later-list li", { hasText: "Engineering" })).toHaveCount(0);
  await desk.goto(`/w/${slug}/security?kind=directory`);
  await expect(desk.locator(".security-log")).toContainText("wrote a rule of the identity provider:");
  await expect(desk.locator(".security-log")).toContainText("took away the rule for the group");
});
