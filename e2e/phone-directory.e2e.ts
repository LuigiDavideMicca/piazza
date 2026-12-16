// The identity provider's page on a phone, in the engine an iPhone runs:
// nothing past the edge at any of the widths the release is checked at,
// and everything a finger presses large enough - with rules whose groups
// are the long ids Entra writes, and a SCIM token shown.
import { expect, test, type Browser } from "@playwright/test";
import { api, workspace } from "./kit";
import { IPHONE, WIDTHS, fingerSized, launchPhone, onPhone, sidewaysEverywhere } from "./iphone";

let phone: Browser;
test.beforeAll(async () => {
  phone = await launchPhone();
});
test.afterAll(async () => {
  await phone.close();
});

test(`the identity provider's page fits a phone at ${WIDTHS.join(", ")} wide, and takes a finger`, async () => {
  const owner = await onPhone(phone, "Olga");
  const { slug, W } = await workspace("drp", "Directory on a phone", owner);
  await api(owner, "POST", `${W}/channels`, { slug: "a-room-with-a-name-as-long-as-a-name-may-be", name: "a-room-with-a-name-as-long-as-a-name-may-be", kind: "public", topic: "" });
  await api(owner, "PUT", `${W}/directory/rules`, { group: "0a21f0f2-8d2a-4f8e-bf98-7363c4aed4ef-and-then-some-more-of-it", role: "admin", rooms: [] });
  await api(owner, "PUT", `${W}/directory/rules`, { group: "Engineering", role: "", rooms: [] });
  const page = owner.page;
  await page.goto(`/w/${slug}/directory`);
  await expect(page.getByRole("heading", { name: "Identity provider", level: 1 })).toBeVisible();
  if ((await api(owner, "GET", `${W}/directory`)).scim) {
    await page.getByRole("button", { name: "Make a SCIM token" }).tap();
    await expect(page.getByLabel("Its token")).toHaveValue(/^pzscim_/);
  }
  await page.getByRole("button", { name: "See whom it would put away" }).tap();
  await expect(page.getByText(/Nobody: everybody/)).toBeVisible();
  for (const wide of WIDTHS) {
    await page.setViewportSize({ width: wide, height: IPHONE.viewport.height });
    await sidewaysEverywhere(page, `the identity provider's page at ${wide}`);
  }
  await page.setViewportSize({ width: WIDTHS[0], height: IPHONE.viewport.height });
  await fingerSized(page.locator("main"), "the identity provider's page");
});
