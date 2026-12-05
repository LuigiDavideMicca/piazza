import { apiFetch } from "borgo-framework";

// Reaching this browser when no tab is open: the browser subscribes with
// its maker's push service under this server's key, and the server is told
// where to send. "" when it worked, or why it did not - in which case the
// notifications of an open tab still do.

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

export async function subscribePush(): Promise<string> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return "this browser cannot be reached while it is closed";
  try {
    const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    await navigator.serviceWorker.ready;
    const res = await fetch("/api/push/key");
    if (!res.ok) return "this server cannot reach closed browsers right now";
    const { key } = (await res.json()) as { key: string };
    // a subscription made under another key - another server on this address - is dropped first
    const old = await registration.pushManager.getSubscription();
    if (old && text(old.options.applicationServerKey) !== key) await old.unsubscribe();
    const sub = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
    const kept = await apiFetch("/api/push/subscriptions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ endpoint: sub.endpoint, keys: { p256dh: text(sub.getKey("p256dh")), auth: text(sub.getKey("auth")) } }),
    });
    return kept.ok ? "" : "the subscription could not be kept";
  } catch {
    return "the browser did not let itself be subscribed";
  }
}

export async function unsubscribePush() {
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
