import { expect, test } from "@playwright/test";
import { api, person, workspace } from "./kit";

test("a draft follows its writer to another device, live, without taking the place of what is being typed, and goes when sent", async ({ browser }) => {
  test.setTimeout(90_000);
  const ada = await person(browser, "ada");
  const bea = await person(browser, "bea");
  const { W, room, general } = await workspace("d1", "Drafts", ada, [[bea, "member"]]);

  // the same account on a second device: a browser of its own
  const phone = await browser.newContext();
  const second = await phone.newPage();
  await second.goto("/login");
  await api({ context: phone }, "POST", "/api/login", { username: ada.username, password: "correct horse battery staple" });

  const field = (p = ada.page) => p.getByRole("textbox", { name: "Message", exact: true });
  await ada.page.goto(room);
  await field().fill("half a thought about the plan");
  // kept on the server a moment after the typing stops
  await expect.poll(async () => (await api(ada, "GET", `${W}/channels/${general.id}/draft`)).body).toBe("half a thought about the plan");

  // the other device opens the room and finds it there
  await second.goto(room);
  await expect(field(second)).toHaveValue("half a thought about the plan");

  // changed on the laptop, it changes on the phone, where nobody is typing
  await field().fill("half a thought about the plan, and the budget");
  await expect(field(second)).toHaveValue("half a thought about the plan, and the budget");

  // somebody else's draft of the same room is their own: they read none of ada's
  expect((await api(bea, "GET", `${W}/channels/${general.id}/draft`)).body).toBe("");

  // sent from the laptop: gone from the phone too, and from the server
  await field().press("Enter");
  await expect(ada.page.locator(".message").filter({ hasText: "and the budget" })).toBeVisible();
  await expect(field(second)).toHaveValue("");
  expect((await api(ada, "GET", `${W}/channels/${general.id}/draft`)).body).toBe("");

  // typed on the phone right now: what the laptop writes meanwhile does not take its place
  await field(second).click();
  await field(second).pressSequentially("from the phone");
  await api(ada, "PUT", `${W}/channels/${general.id}/draft`, { thread: 0, body: "from somewhere else", tab: "elsewhere" });
  await second.waitForTimeout(600);
  await expect(field(second)).toHaveValue("from the phone");
  // and at the next pause it is the phone's words that are kept
  await expect.poll(async () => (await api(ada, "GET", `${W}/channels/${general.id}/draft`)).body).toBe("from the phone");

  // kept on the device only: the server lets go of every draft, and takes none
  await api(ada, "PUT", "/api/profile/drafts", { local: true });
  expect((await api(ada, "GET", `${W}/channels/${general.id}/draft`)).body).toBe("");
  await expect(api(ada, "PUT", `${W}/channels/${general.id}/draft`, { thread: 0, body: "kept here", tab: "x" })).rejects.toThrow(/409/);
  await ada.page.goto("/settings");
  await expect(ada.page.getByRole("switch", { name: "Keep drafts on this device only" })).toHaveAttribute("aria-checked", "true");
  await ada.page.getByRole("switch", { name: "Keep drafts on this device only" }).click();
  await expect(ada.page.getByRole("switch", { name: "Keep drafts on this device only" })).toHaveAttribute("aria-checked", "false");
  await phone.close();
});
