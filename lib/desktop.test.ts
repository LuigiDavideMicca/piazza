import { describe, expect, test } from "bun:test";
import { desktopWayOf } from "./desktop";

const CHROME_WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const EDGE_WIN = `${CHROME_WIN} Edg/143.0.0.0`;
const SAFARI_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Safari/605.1.15";
const SAFARI_16 = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15";
const CHROME_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const FIREFOX_LINUX = "Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0";
const IPAD = SAFARI_MAC; // an iPad says it is a Mac, and has a touch screen
const ANDROID = "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";

describe("how piazza is put on this computer", () => {
  test("Chrome and Edge, once they offered it: their own prompt", () => {
    expect(desktopWayOf(CHROME_WIN, 0, true, false)).toBe("prompt");
    expect(desktopWayOf(EDGE_WIN, 0, true, false)).toBe("prompt");
    expect(desktopWayOf(CHROME_MAC, 0, true, false)).toBe("prompt");
  });
  test("not offered, or installed already: nothing to say", () => {
    expect(desktopWayOf(CHROME_WIN, 0, false, false)).toBe("none");
    expect(desktopWayOf(CHROME_WIN, 0, true, true)).toBe("none");
    expect(desktopWayOf(SAFARI_MAC, 0, false, true)).toBe("none");
    expect(desktopWayOf(FIREFOX_LINUX, 0, false, false)).toBe("none");
  });
  test("Safari on a Mac, 17 and later: Add to Dock", () => {
    expect(desktopWayOf(SAFARI_MAC, 0, false, false)).toBe("safari");
    expect(desktopWayOf(SAFARI_16, 0, false, false)).toBe("none");
    expect(desktopWayOf(CHROME_MAC, 0, false, false)).toBe("none");
  });
  test("a phone or a tablet is the Home Screen's, not this", () => {
    expect(desktopWayOf(IPAD, 5, false, false)).toBe("none");
    expect(desktopWayOf(ANDROID, 5, true, false)).toBe("none");
  });
});
