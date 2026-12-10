// piazza's service worker does two things.
//
// It shows the few words this server sends when its person is named or
// written to and is not looking - always: whatever arrives is shown, read or
// not, because a browser takes the subscription away from a site that was
// sent a push and showed nothing (an iPhone at the third time:
// docs/phone.md). Not sending one that is not needed is the server's work.
//
// And it answers one request by itself: a page asked for while there is no
// connection is answered with the offline page, which is a file with nobody's
// data in it. It keeps no page of the app and nothing the api said - every
// page comes from the server, as it does without it.

// rewritten by every `borgo build`, so that a new build is a new worker
const BUILD = "unbuilt";
const SHELL = "piazza-shell-" + BUILD;
// what the offline page is made of: files anybody may read
const OFFLINE = ["/offline.html", "/offline.css", "/offline.js", "/logo.svg", "/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((cache) => cache.addAll(OFFLINE.map((path) => new Request(path, { cache: "reload" }))))
      // a worker that could not fetch the offline page still shows notifications
      .catch(() => {}),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("piazza-shell-") && key !== SHELL).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

const kept = async (path) => (await (await caches.open(SHELL)).match(path)) ?? Response.error();

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  // a page: from the server, and when the server cannot be reached at all,
  // the offline page in its place. An answer of any kind is the answer
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => kept("/offline.html")));
    return;
  }
  // what the offline page is made of: from the server while it answers
  if (OFFLINE.includes(url.pathname)) event.respondWith(fetch(request).catch(() => kept(url.pathname)));
});

// ---- what the page left for the worker: a sentence in its reader's language
// for a push that cannot be read. Never waited for longer than a moment
function keptWords() {
  const asked = new Promise((resolve) => {
    try {
      const open = indexedDB.open("piazza", 1);
      // never opened by a page: nothing was left, and nothing is made here
      open.onupgradeneeded = () => open.transaction.abort();
      open.onerror = () => resolve(null);
      open.onsuccess = () => {
        const db = open.result;
        try {
          const get = db.transaction("kept").objectStore("kept").get("words");
          get.onsuccess = () => (db.close(), resolve(get.result ?? null));
          get.onerror = () => (db.close(), resolve(null));
        } catch {
          db.close();
          resolve(null);
        }
      };
    } catch {
      resolve(null);
    }
  });
  return Promise.race([asked, new Promise((resolve) => setTimeout(() => resolve(null), 400))]);
}

// a path of this server, or nothing: read as the browser will read it when
// it is opened, so that //host and /\host - another site, to a browser -
// are not taken for a path
const ownPath = (value) => {
  if (typeof value !== "string" || !value.startsWith("/")) return "";
  try {
    const to = new URL(value, self.location.origin);
    return to.origin === self.location.origin ? to.pathname + to.search + to.hash : "";
  } catch {
    return "";
  }
};

// What a push says. The server sends a declarative web push message
// ({ web_push: 8030, notification: { title, body, navigate, tag, lang },
// app_badge }): a browser that knows the form never wakes this worker for
// it. Read here by every other browser; and what piazza sent before 0.8
// ({ title, body, url, tag }) is still read, for a push that waited in a
// queue across the upgrade.
function read(data) {
  let sent = null;
  try {
    sent = data ? data.json() : null;
  } catch {
    sent = null;
  }
  if (!sent || typeof sent !== "object") return null;
  const note = sent.web_push === 8030 && sent.notification && typeof sent.notification === "object" ? sent.notification : sent;
  if (typeof note.title !== "string" || note.title === "") return null;
  let url = ownPath(note.url);
  if (!url && typeof note.navigate === "string") {
    try {
      const to = new URL(note.navigate, self.location.origin);
      // the address is opened on this server only, whoever wrote the push
      url = ownPath(to.pathname + to.search + to.hash);
    } catch {
      url = "";
    }
  }
  const badge = Number(sent.app_badge ?? sent.badge ?? NaN);
  return {
    title: note.title,
    body: typeof note.body === "string" ? note.body : "",
    tag: typeof note.tag === "string" && note.tag ? note.tag : "piazza",
    lang: typeof note.lang === "string" ? note.lang : "",
    url: url || "/app",
    badge: Number.isFinite(badge) && badge >= 0 ? Math.floor(badge) : null,
  };
}

async function show(event) {
  let note = read(event.data);
  if (!note) {
    // not ours, or not whole: still shown, in words that say nothing wrong
    const words = await keptWords();
    const waits = "Something new is waiting for you";
    note = { title: "piazza", body: (words && words[waits]) || waits, tag: "piazza", lang: "", url: "/app", badge: null };
  }
  const options = { body: note.body, tag: note.tag, icon: "/icon-192.png", data: { url: note.url } };
  if (note.lang) options.lang = note.lang;
  try {
    await self.registration.showNotification(note.title, options);
  } catch {
    // whatever was wrong with it, something is shown
    await self.registration.showNotification("piazza", { tag: "piazza", data: { url: "/app" } }).catch(() => {});
  }
  // the number on the app's icon, where there is one
  // never waited for: a browser that does not answer about its badge must
  // not hold the push, or the next one waits behind it
  if (note.badge !== null && "setAppBadge" in self.navigator) {
    const set = (note.badge > 0 ? self.navigator.setAppBadge(note.badge) : self.navigator.clearAppBadge()).catch(() => {});
    await Promise.race([set, new Promise((resolve) => setTimeout(resolve, 1000))]);
  }
}

self.addEventListener("push", (event) => {
  event.waitUntil(show(event));
});

// A tap opens what the note was about: in the window that is already there,
// or in a new one. (Where the browser showed the note by itself, it opens
// the address by itself, and this is not asked.)
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = ownPath(event.notification.data?.url) || "/app";
  const url = new URL(path, self.location.origin).href;
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const client = open.find((c) => c.url === url) ?? open.find((c) => c.visibilityState === "visible") ?? open[0];
      if (client) {
        if ("focus" in client) await client.focus().catch(() => {});
        if (client.url === url) return;
        // the window is taken there; one that cannot be is asked to go itself
        const moved =
          "navigate" in client
            ? await client.navigate(url).then(
                () => true,
                () => false,
              )
            : false;
        if (!moved) client.postMessage({ type: "piazza-open", url: path });
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});

// The browser replaced the subscription (no iPhone ever says so - the page
// asks at every launch instead: lib/push.ts): the open pages are told, and
// tell the server where to write from now.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of open) client.postMessage({ type: "piazza-push-changed" });
    })(),
  );
});
