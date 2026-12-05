// piazza's service worker does one thing: it shows the few words this
// server sends when its person is named or written to and no tab is open.
// It caches nothing and answers no request - every page comes from the
// server, as it does without it.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let note = {};
  try {
    note = event.data ? event.data.json() : {};
  } catch {
    // not ours, or not whole: nothing is shown that was not understood
    return;
  }
  if (typeof note.title !== "string") return;
  event.waitUntil(
    (async () => {
      // a tab that is open and looked at already says it, in its own way
      const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      if (open.some((client) => client.visibilityState === "visible")) return;
      await self.registration.showNotification(note.title, {
        body: typeof note.body === "string" ? note.body : "",
        tag: typeof note.tag === "string" ? note.tag : "piazza",
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        data: { url: typeof note.url === "string" && note.url.startsWith("/") && !note.url.startsWith("//") ? note.url : "/app" },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? "/app", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of open) {
        if ("focus" in client) {
          await client.focus();
          if ("navigate" in client) await client.navigate(url).catch(() => {});
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
