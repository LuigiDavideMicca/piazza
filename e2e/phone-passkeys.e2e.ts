// Passkeys in a hand: the settings that list and make them, the button at
// the door, and the second step after the password, on the release check's
// phone, in WebKit. The engine on a desk has no authenticator to ask, so the
// page is given one that says no, as a person closing the sheet does: what
// is checked here is what the page shows around it, by a finger, at every
// width. The ceremony itself is e2e/passkeys.e2e.ts, in Chromium.
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { BASE, api, run, type Person } from "./kit";
import { IPHONE, PASSWORD, WIDTHS, fingerSized, launchPhone, sidewaysEverywhere } from "./iphone";

test.skip(!process.env.PUBLIC_URL?.startsWith("http://localhost"), "passkeys need PUBLIC_URL=http://localhost:<E2E_PORT>");

let browser: Browser;
test.beforeAll(async () => {
  browser = await launchPhone();
});
test.afterAll(async () => {
  await browser?.close();
});

// a device that keeps passkeys, which on this engine the page does not
// have: every request to it is answered as a closed sheet is
const closedSheet = () => {
  const no = () => Promise.reject(new DOMException("The operation either timed out or was not allowed.", "NotAllowedError"));
  Object.defineProperty(navigator, "credentials", { configurable: true, value: { create: no, get: no } });
};

let made = 0;
async function phoneUser(name: string): Promise<Person> {
  const context: BrowserContext = await browser.newContext({ ...IPHONE, baseURL: BASE, locale: "en-GB" });
  context.setDefaultTimeout(30_000);
  await context.addInitScript(closedSheet);
  const page = await context.newPage();
  await page.goto("/login");
  const username = `${name.toLowerCase()}${run.slice(-5)}k${(made += 1)}`;
  const signed = await api({ context }, "POST", "/api/signup", { email: `${username}@example.test`, username, displayName: name, password: PASSWORD });
  return { context, page, id: signed.userId, username, name };
}

// a passkey made for them by a key of the test's own, through the api, as
// a phone's would be: so that the list has something in it to lay out
async function passkeyFor(who: Person, name: string) {
  const options = await api(who, "POST", "/api/profile/passkeys/begin", { password: PASSWORD });
  const { publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const id = randomBytes(32);
  const len = Buffer.alloc(2);
  len.writeUInt16BE(id.length);
  const cose = Buffer.concat([Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]), Buffer.from(jwk.x!, "base64url"), Buffer.from([0x22, 0x58, 0x20]), Buffer.from(jwk.y!, "base64url")]);
  const data = Buffer.concat([createHash("sha256").update(new URL(BASE).hostname).digest(), Buffer.from([0x45, 0, 0, 0, 0]), Buffer.alloc(16), len, id, cose]);
  const client = Buffer.from(JSON.stringify({ type: "webauthn.create", challenge: options.challenge, origin: new URL(BASE).origin }));
  return api(who, "POST", "/api/profile/passkeys", {
    name,
    credential: { id: id.toString("base64url"), clientDataJSON: client.toString("base64url"), authenticatorData: data.toString("base64url"), publicKey: publicKey.export({ type: "spki", format: "der" }).toString("base64url"), algorithm: -7 },
  });
}

async function everyWidth(page: Page, what: string) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: IPHONE.viewport.height });
    await sidewaysEverywhere(page, `${what} at ${width}`);
  }
  await page.setViewportSize(IPHONE.viewport);
}

test("passkeys on a phone: the settings list them and make one by a finger, and the door offers one", async () => {
  test.setTimeout(150_000);
  const ada = await phoneUser("Ada");
  const page = ada.page;

  // none yet: the button to make one, a finger wide
  await page.goto("/settings");
  const keys = page.locator(".passkeys");
  await keys.scrollIntoViewIfNeeded();
  await expect(keys).toContainText("None yet");
  await fingerSized(keys, "the passkeys of the settings");
  await keys.getByRole("button", { name: "Add a passkey" }).tap();
  await keys.getByLabel("A name for it").fill("iPhone");
  await keys.getByLabel("Your password").fill(PASSWORD);
  await fingerSized(keys, "the form that begins a passkey");
  await everyWidth(page, "the settings, beginning a passkey");
  await keys.getByRole("button", { name: "Go on" }).tap();
  await expect(keys.getByRole("button", { name: "Make the passkey" })).toBeVisible();
  await fingerSized(keys, "the button that asks the phone");
  // the sheet closed: said as what it is, and the page still fits
  await keys.getByRole("button", { name: "Make the passkey" }).tap();
  await expect(keys.locator(".error")).toContainText("was not used");
  await everyWidth(page, "the settings, the sheet closed");

  // a list with a long name in it, its buttons a finger wide
  await passkeyFor(ada, "The phone in the drawer of the kitchen, the one with a crack");
  await passkeyFor(ada, "Chiave");
  await page.reload();
  await keys.scrollIntoViewIfNeeded();
  await expect(keys.locator("li")).toHaveCount(2);
  await fingerSized(keys, "the list of passkeys");
  await everyWidth(page, "the settings with two passkeys");
  await keys.getByRole("button", { name: "Take Chiave away" }).tap();
  await fingerSized(keys, "taking a passkey away");
  await everyWidth(page, "the settings, taking a passkey away");
  await keys.getByLabel("Your password").fill(PASSWORD);
  await keys.getByRole("button", { name: "yes, take it away" }).tap();
  await expect(keys.locator("li")).toHaveCount(1);

  // the door, for somebody else's phone: a passkey offered beside the password
  const door = await browser.newContext({ ...IPHONE, baseURL: BASE, locale: "en-GB" });
  await door.addInitScript(closedSheet);
  const gate = await door.newPage();
  await gate.goto("/login");
  const offer = gate.getByRole("button", { name: "Sign in with a passkey" });
  await expect(offer).toBeVisible();
  await fingerSized(gate.locator("main"), "the sign-in page with a passkey");
  await offer.tap();
  await expect(gate.locator(".passkey-door .error")).toContainText("was not used");
  await everyWidth(gate, "the sign-in page");

  // the password, then the passkey or a code
  await gate.getByLabel(/username/i).first().fill(ada.username);
  await gate.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await gate.getByRole("button", { name: "Log in", exact: true }).tap();
  await expect(gate.getByRole("button", { name: "Use your passkey" })).toBeVisible();
  await expect(gate.getByLabel("The code your authenticator shows")).toBeVisible();
  await fingerSized(gate.locator("main"), "the second step with a passkey");
  await everyWidth(gate, "the second step with a passkey");
  await door.close();
  await ada.context.close();
});
