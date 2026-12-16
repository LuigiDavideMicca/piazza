import { expect, test } from "bun:test";
import { installSteps, iosBrowserOf, notifyWayOf } from "./device";

// what each browser calls itself, as its maker documents it
const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
const CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/142.0.7444.77 Mobile/15E148 Safari/604.1";
const FIREFOX = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/144.0 Mobile/15E148 Safari/605.1.15";
const EDGE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) EdgiOS/141.0.3537.71 Mobile/15E148 Safari/605.1.15";
const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15";
const WEBVIEW = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36";
const DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";

test("every browser of an iPhone is told apart, and nothing else is taken for one", () => {
  expect(iosBrowserOf(SAFARI, "iPhone", 5)).toBe("safari");
  expect(iosBrowserOf(CHROME, "iPhone", 5)).toBe("chrome");
  expect(iosBrowserOf(FIREFOX, "iPhone", 5)).toBe("firefox");
  expect(iosBrowserOf(EDGE, "iPhone", 5)).toBe("edge");
  // a page opened inside another app has no Share sheet of its own
  expect(iosBrowserOf(WEBVIEW, "iPhone", 5)).toBe("other");
  // an iPad calls itself a Mac, and has a touch screen; a Mac has none
  expect(iosBrowserOf(IPAD, "MacIntel", 5)).toBe("safari");
  expect(iosBrowserOf(IPAD, "MacIntel", 0)).toBeNull();
  expect(iosBrowserOf(ANDROID, "Linux armv81", 5)).toBeNull();
  expect(iosBrowserOf(DESKTOP, "Win32", 0)).toBeNull();
});

test("a tab on an iPhone is shown the way to the Home Screen, never told there are no notifications", () => {
  // a tab of Safari or Chrome on an iPhone: no Notification at all
  expect(notifyWayOf(false, false, "chrome", false)).toBe("install");
  expect(notifyWayOf(false, false, "safari", false)).toBe("install");
  // opened from the Home Screen: there they are
  expect(notifyWayOf(true, true, "chrome", true)).toBe("ready");
  // from the Home Screen of an iPhone too old for them: nothing to install
  expect(notifyWayOf(false, false, "safari", true)).toBe("none");
  expect(notifyWayOf(true, true, null, false)).toBe("ready");
  expect(notifyWayOf(false, false, null, false)).toBe("none");
});

test("the steps are those of the browser, and all end on the Home Screen", () => {
  for (const browser of ["safari", "chrome", "firefox", "edge", "other"] as const) {
    const steps = installSteps(browser);
    expect(steps.length).toBe(4);
    expect(steps.join(" ")).toContain("Add to Home Screen");
    expect(steps[3]).toContain("turn notifications on");
  }
  expect(installSteps("chrome")[0]).toContain("right of the address bar");
  expect(installSteps("safari")[2]).toContain("Open as Web App");
  expect(installSteps("safari")).not.toEqual(installSteps("chrome"));
});
