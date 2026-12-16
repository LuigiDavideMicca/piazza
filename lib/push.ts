import { apiFetch } from "borgo-framework";

// Reaching this browser when no tab is open: the browser subscribes with
// its maker's push service under this server's key, and the server is told
// where to send. "" when it worked, or why it did not - in which case the
// notifications of an open tab still do.
//
// A subscription does not last by itself. An iPhone drops it without
// telling anybody - `pushsubscriptionchange` is never sent there
// (https://bugs.webkit.org/show_bug.cgi?id=294421) - and a server can lose
// its side of it. So it is asked about every time piazza is opened
// (renewPush, from lib/launch.ts), and made again when it is gone.

const NOTIFY = "piazza-notify";
const TOLD = "piazza-push-told";
// the server is told again this often, whatever the browser says
const TELL_EVERY = 12 * 60 * 60 * 1000;

// this browser was asked to notify, and still may
export const wantsNotifications = () => {
  try {
    return typeof Notification !== "undefined" && Notification.permission === "granted" && localStorage.getItem(NOTIFY) === "on";
  } catch {
    return false;
  }
};
export const setNotifications = (on: boolean) => {
  try {
    localStorage.setItem(NOTIFY, on ? "on" : "off");
    if (!on) localStorage.removeItem(TOLD);
  } catch {}
};

const keyBytes = (key: string) => {
  const padded = key.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(key.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
};
const text = (bytes: ArrayBuffer | null) =>
  bytes
    ? btoa(String.fromCharCode(...new Uint8Array(bytes)))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "")
    : "";

// who was told what, and when: the server is not told again what it knows.
// `who` is this sign-in - a subscription belongs to the session it was made in
const told = (who: string, endpoint: string) => {
  try {
    const [whose, where, when] = (localStorage.getItem(TOLD) ?? "").split("|");
    return whose === who && where === endpoint && Date.now() - Number(when) < TELL_EVERY;
  } catch {
    return false;
  }
};

// who: this sign-in, when the call is the one made at every launch - the
// server is then told only what it does not know yet
export async function subscribePush(who = ""): Promise<string> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return "this browser cannot be reached while it is closed";
  try {
    const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    await navigator.serviceWorker.ready;
    const res = await fetch("/api/push/key");
    if (!res.ok) return "this server cannot reach closed browsers right now";
    const { key } = (await res.json()) as { key: string };
    // a subscription made under another key - another server on this address - is dropped first
    let sub = await registration.pushManager.getSubscription();
    if (sub && text(sub.options.applicationServerKey) !== key) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
    if (who && told(who, sub.endpoint)) return "";
    const kept = await apiFetch("/api/push/subscriptions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ endpoint: sub.endpoint, keys: { p256dh: text(sub.getKey("p256dh")), auth: text(sub.getKey("auth")) } }),
    });
    if (!kept.ok) return "the subscription could not be kept";
    try {
      if (who) localStorage.setItem(TOLD, [who, sub.endpoint, Date.now()].join("|"));
    } catch {}
    return "";
  } catch {
    return "the browser did not let itself be subscribed";
  }
}

// every launch: a browser that asked to be reached is still reachable, or is
// made so again, without asking anything of its person
export async function renewPush(who: string): Promise<void> {
  if (!wantsNotifications()) return;
  await subscribePush(who).catch(() => {});
}

export async function unsubscribePush() {
  try {
    localStorage.removeItem(TOLD);
  } catch {}
  try {
    const registration = await navigator.serviceWorker?.getRegistration("/");
    const sub = await registration?.pushManager.getSubscription();
    if (!sub) return;
    await apiFetch("/api/push/subscriptions", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
    await sub.unsubscribe();
  } catch {
    // nothing to take back
  }
}
