import { expect, type BrowserContext, type CDPSession, type Page } from "@playwright/test";
import { person, test } from "./kit";

// Passkeys, made and used in a real browser: Chromium's own virtual
// authenticator stands for the phone, through the DevTools protocol, and
// the server checks what it signs as it checks a real one. The server must
// answer at a name for a passkey to be made: the suite runs it with
// PUBLIC_URL=http://localhost:<port>, and skips this file otherwise.

const PASSWORD = "correct horse battery staple";

test.skip(!process.env.PUBLIC_URL?.startsWith("http://localhost"), "passkeys need PUBLIC_URL=http://localhost:<E2E_PORT>");

type Credential = { credentialId: string; isResidentCredential: boolean; rpId: string; privateKey: string; userHandle?: string; signCount: number };

// a device that keeps passkeys, in this browser; and the passkeys of another
// device copied into it, as a synced passkey arrives on a second phone
async function device(context: BrowserContext, page: Page, carry: Credential[] = []): Promise<{ cdp: CDPSession; id: string }> {
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  for (const credential of carry) await cdp.send("WebAuthn.addCredential", { authenticatorId, credential });
  return { cdp, id: authenticatorId };
}

const kept = async (d: { cdp: CDPSession; id: string }) => (await d.cdp.send("WebAuthn.getCredentials", { authenticatorId: d.id })).credentials as Credential[];

// Chromium's virtual authenticator answers the request that waits in the
// name field (conditional mediation) at once, where a person would pick the
// passkey from a list: a page with one signs itself in as soon as it is
// shown. A context made by this has a browser that lists no passkeys among
// a field's suggestions, so the button, or the password and its second step,
// are what is tested in it
async function noAutofill(context: BrowserContext) {
  await context.addInitScript(() => {
    if (window.PublicKeyCredential) Object.defineProperty(window.PublicKeyCredential, "isConditionalMediationAvailable", { value: async () => false });
  });
}

// how many answers a page sent to the api: one sign-in is one
function answers(page: Page): () => number {
  let n = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && new URL(r.url()).pathname === "/api/login/passkey") n++;
  });
  return () => n;
}

test("a passkey is made in the settings, signs in by itself and after the password, is renamed and taken away", async ({ browser }) => {
  const ada = await person(browser, "ada");
  const page = ada.page;
  const phone = await device(ada.context, page);
  await page.goto("/settings");
  const keys = page.locator(".passkeys");
  await expect(keys).toContainText("None yet");

  // the password first, then the device is asked
  await keys.getByRole("button", { name: "Add a passkey" }).click();
  await keys.getByLabel("A name for it").fill("Desk computer");
  await keys.getByLabel("Your password").fill("not my password");
  await keys.getByRole("button", { name: "Go on" }).click();
  await expect(keys.locator(".error")).toContainText("not your password");
  await keys.getByLabel("Your password").fill(PASSWORD);
  await keys.getByRole("button", { name: "Go on" }).click();
  await keys.getByRole("button", { name: "Make the passkey" }).click();
  // the first second step: the codes for a lost device, once
  const codes = (await keys.locator(".recovery").textContent())!.trim().split("\n");
  expect(codes).toHaveLength(10);
  await keys.getByRole("button", { name: "I have kept them" }).click();
  await expect(keys.locator("li")).toHaveCount(1);
  await expect(keys.locator("li")).toContainText("Desk computer");
  await expect(keys.locator("li")).toContainText("not used yet");
  const made = await kept(phone);
  expect(made).toHaveLength(1);
  expect(made[0].isResidentCredential).toBe(true);
  expect(made[0].rpId).toBe("localhost");

  // another browser, with the passkey synced to it: the passkey among the
  // name field's suggestions signs her in by itself, nothing pressed, and
  // the api is sent its answer once
  const other = await browser.newContext();
  const door = await other.newPage();
  const sentFromDoor = answers(door);
  await door.goto("/login");
  const second = await device(other, door, made);
  await expect(door).toHaveURL(/\/app/);
  expect(sentFromDoor()).toBe(1);
  // the key as it is now, the count of its signatures with it: a copy that
  // stayed behind on an older count is taken for what it is, a copy
  const afterField = await kept(second);
  expect(afterField[0].signCount).toBeGreaterThan(made[0].signCount);

  // and in a browser that lists no passkeys in the field: by the button
  const buttoned = await browser.newContext();
  await noAutofill(buttoned);
  const press = await buttoned.newPage();
  const sentFromButton = answers(press);
  await press.goto("/login");
  const pressed = await device(buttoned, press, afterField);
  await press.getByRole("button", { name: "Sign in with a passkey" }).click();
  await expect(press).toHaveURL(/\/app/);
  expect(sentFromButton()).toBe(1);
  const now = await kept(pressed);
  expect(now[0].signCount).toBeGreaterThan(afterField[0].signCount);

  // a third: the password, and the passkey for the second step. No passkey
  // in the field here: it would sign her in before the password was typed
  const third = await browser.newContext();
  await noAutofill(third);
  const gate = await third.newPage();
  await gate.goto("/login");
  const thirdDevice = await device(third, gate, now);
  await gate.getByLabel("Username or email").fill(ada.username);
  await gate.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await gate.getByRole("button", { name: "Log in" }).click();
  await expect(gate.getByRole("button", { name: "Use your passkey" })).toBeVisible();
  await expect(gate.getByLabel("The code your authenticator shows")).toBeVisible();
  await gate.getByRole("button", { name: "Use your passkey" }).click();
  await expect(gate).toHaveURL(/\/app/);

  // her settings say where and how: three more browsers, each a passkey's
  await page.reload();
  await expect(page.locator(".browsers li")).toHaveCount(4);
  await expect(page.locator(".recent-activity")).toContainText("signed in with a passkey");
  await expect(page.locator(".recent-activity")).toContainText("after the password");
  await expect(keys.locator("li")).not.toContainText("not used yet");

  // renamed, then taken away with the password
  await keys.getByRole("button", { name: "Rename Desk computer" }).click();
  await keys.getByLabel("A name for it").fill("Old desk");
  await keys.getByRole("button", { name: "Save" }).click();
  await expect(keys.locator("li")).toContainText("Old desk");
  await page.reload();
  await expect(keys.locator("li")).toContainText("Old desk");
  await keys.getByRole("button", { name: "Take Old desk away" }).click();
  await keys.getByLabel("Your password").fill(PASSWORD);
  await keys.getByRole("button", { name: "yes, take it away" }).click();
  await expect(keys.locator("li")).toHaveCount(0);

  // the password alone opens again, and the synced passkey opens nothing.
  // By the button: in the field, a passkey refused would be offered again,
  // and the virtual authenticator would answer it again, for ever
  const fourth = await browser.newContext();
  await noAutofill(fourth);
  const last = await fourth.newPage();
  await last.goto("/login");
  await device(fourth, last, await kept(thirdDevice));
  await last.getByRole("button", { name: "Sign in with a passkey" }).click();
  await expect(last.locator(".passkey-door .error")).toBeVisible();
  await expect(last).toHaveURL(/\/login/);
  await last.getByLabel("Username or email").fill(ada.username);
  await last.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await last.getByRole("button", { name: "Log in" }).click();
  await expect(last).toHaveURL(/\/app/);
  for (const c of [other, buttoned, third, fourth]) await c.close();
});

test("what the pages are told: a person's own list, and a challenge at the door that names nobody", async ({ browser }) => {
  const bea = await person(browser, "bea");
  const page = bea.page;
  await device(bea.context, page);
  const res = await page.request.get("/api/profile/passkeys");
  const list = await res.json();
  expect(list.on).toBe(true);
  expect(list.password).toBe(true);
  expect(list.passkeys).toEqual([]);
  // the sign-in page offers a passkey to nobody in particular: the
  // challenge names no account and no passkey
  const anon = await browser.newContext();
  const door = await anon.newPage();
  await door.goto("/login");
  const begun = await door.evaluate(async () => {
    const csrf = document.cookie.match(/borgo_csrf=([^;]+)/)?.[1] ?? "";
    const r = await fetch("/api/login/passkey/begin", { method: "POST", headers: { "x-csrf-token": csrf } });
    return r.json();
  });
  expect(begun.credentials).toEqual([]);
  expect(begun.userVerification).toBe("required");
  expect(begun.userId ?? "").toBe("");
  await anon.close();
});
