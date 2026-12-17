import { createHmac } from "node:crypto";
import { expect } from "@playwright/test";
import { person, test } from "./kit";

// the six digits an authenticator would show for a key
function digits(key: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of key.replace(/\s+/g, "")) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const secret = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const mac = createHmac("sha1", secret).update(counter).digest();
  const o = mac[mac.length - 1] & 0xf;
  return String((mac.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

test("a second step is turned on, asked at the next sign-in, and a lost phone has its codes", async ({ browser }) => {
  const ada = await person(browser, "ada");
  const page = ada.page;
  await page.goto("/settings");
  await expect(page.locator(".browsers li")).toHaveCount(1);
  await expect(page.locator(".browsers")).toContainText("this one");

  // the password first: a browser left open sets no step of its own
  await page.locator(".two-step").getByLabel("Your password").fill("correct horse battery staple");
  await page.getByRole("button", { name: "Set it up" }).click();
  const key = (await page.locator(".two-step .secret").textContent())!;
  await page.getByLabel("The six digits it shows now").fill(digits(key));
  await page.getByRole("button", { name: "Turn it on" }).click();
  const codes = (await page.locator(".two-step .recovery").textContent())!.trim().split("\n");
  expect(codes).toHaveLength(10);
  await page.getByRole("button", { name: "I have kept them" }).click();
  await expect(page.locator(".two-step")).toContainText("On: after your password");

  // another browser: the password, then asked for the code
  const context = await browser.newContext();
  const door = await context.newPage();
  await door.goto("/login");
  await door.getByLabel("Username or email").fill(ada.username);
  await door.getByLabel("Password", { exact: true }).fill("correct horse battery staple");
  await door.getByRole("button", { name: "Log in" }).click();
  await expect(door.getByLabel("The code your authenticator shows")).toBeVisible();
  await expect(door).toHaveURL(/\/login/);
  await door.getByLabel("Password", { exact: true }).fill("correct horse battery staple");
  await door.getByLabel("The code your authenticator shows").fill("000000");
  await door.getByRole("button", { name: "Log in" }).click();
  await expect(door.locator(".error")).toContainText("not right");
  // one of the codes kept for a lost phone: no waiting for a new thirty seconds
  await door.getByLabel("Password", { exact: true }).fill("correct horse battery staple");
  await door.getByLabel("The code your authenticator shows").fill(codes[0]);
  await door.getByRole("button", { name: "Log in" }).click();
  await expect(door).toHaveURL(/\/app/);

  // both browsers are listed to her, and the other is signed out from here
  await page.reload();
  await expect(page.locator(".browsers li")).toHaveCount(2);
  await page.locator(".browsers li").filter({ hasNotText: "this one" }).getByRole("button", { name: "sign it out" }).click();
  await page.getByRole("button", { name: "yes, sign it out" }).click();
  await expect(page.locator(".browsers li")).toHaveCount(1);
  await door.goto("/app");
  await expect(door).toHaveURL(/\/login/);
  await context.close();
});
