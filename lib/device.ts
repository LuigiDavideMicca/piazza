// What this browser is, where that changes what piazza can do in it. On an
// iPhone or an iPad every browser is WebKit, and notifications, the number
// on the icon and a window of its own exist only for a web app added to the
// Home Screen - never in a tab, of Safari or of any other browser
// (https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/).
// So a tab there is told how to become one, by the browser it is a tab of.

export type IosBrowser = "safari" | "chrome" | "firefox" | "edge" | "other";

// which browser of an iPhone or iPad this is, or null anywhere else. An iPad
// calls itself a Mac: a Mac with a touch screen is one. Every browser there
// keeps Safari's name and adds its own
// (https://chromium.googlesource.com/chromium/src/+/HEAD/docs/ios/user_agent.md)
export function iosBrowserOf(userAgent: string, platform = "", touchPoints = 0): IosBrowser | null {
  const ios = /iPhone|iPad|iPod/.test(userAgent) || (platform === "MacIntel" && touchPoints > 1);
  if (!ios) return null;
  if (/CriOS\//.test(userAgent)) return "chrome";
  if (/FxiOS\//.test(userAgent)) return "firefox";
  if (/EdgiOS\//.test(userAgent)) return "edge";
  // a web view inside another app (a link opened from a mail or a chat app)
  // has no Share sheet of its own to add anything with
  if (!/Safari\//.test(userAgent) || /GSA\/|FBAN|FBAV|Instagram|Line\//.test(userAgent)) return "other";
  return "safari";
}

export const iosBrowser = (): IosBrowser | null => (typeof navigator === "undefined" ? null : iosBrowserOf(navigator.userAgent, navigator.platform, navigator.maxTouchPoints));

// opened from the Home Screen, or installed on a desk: a window of its own
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  if ((navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
  try {
    return ["standalone", "fullscreen", "minimal-ui"].some((mode) => window.matchMedia(`(display-mode: ${mode})`).matches);
  } catch {
    return false;
  }
}

// what can be done about notifications here:
//   ready   - the browser has them: ask, and subscribe
//   install - an iPhone or iPad in a tab: they come with the Home Screen
//   none    - a browser without them, and nothing to do about it
export type NotifyWay = "ready" | "install" | "none";
export function notifyWayOf(hasNotification: boolean, hasPush: boolean, ios: IosBrowser | null, standalone: boolean): NotifyWay {
  if (hasNotification && hasPush) return "ready";
  if (ios && !standalone) return "install";
  // a browser that shows notifications of an open tab and cannot be reached closed
  return hasNotification ? "ready" : "none";
}
export const notifyWay = (): NotifyWay =>
  typeof window === "undefined" ? "none" : notifyWayOf(typeof Notification !== "undefined", "serviceWorker" in navigator && "PushManager" in window, iosBrowser(), isStandalone());

// How to add piazza to the Home Screen, in the words of each browser's own
// menus (Safari: https://support.apple.com/guide/iphone/iphea86e5236/ios;
// Chrome: https://support.google.com/chrome/answer/15085120). English is
// the key: lib/i18n.tsx
export function installSteps(browser: IosBrowser): string[] {
  const last = "Open piazza from the Home Screen, sign in, and turn notifications on there.";
  switch (browser) {
    case "safari":
      return [
        "Tap the Share button: a square with an arrow pointing up. If you do not see it, tap the ••• button first, then Share.",
        "Scroll down the list and tap Add to Home Screen.",
        "Leave Open as Web App switched on, and tap Add.",
        last,
      ];
    case "chrome":
      return ["Tap the Share button, at the right of the address bar.", "Scroll down the list and tap Add to Home Screen.", "Tap Add.", last];
    case "firefox":
    case "edge":
      return ["Open the browser's menu and tap Share.", "Scroll down the list and tap Add to Home Screen.", "Tap Add.", last];
    default:
      return ["Open this page in Safari or in Chrome: this window cannot add anything to the Home Screen.", "Tap the Share button, then Add to Home Screen.", "Tap Add.", last];
  }
}

export const INSTALL_WORDS: Record<IosBrowser, string> = {
  safari: "In Safari",
  chrome: "In Chrome",
  firefox: "In Firefox",
  edge: "In Edge",
  other: "In this window",
};
