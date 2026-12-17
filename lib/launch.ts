import { useEffect, useState } from "react";
import { registerServiceWorker } from "borgo-framework";
import type { Waiting as WaitingForMe, WaitingNote } from "@/.borgo/api-types";
import { iosBrowser, isStandalone } from "@/lib/device";
import { forgetLocalDrafts } from "@/lib/drafts";
import { forgetKept, keep } from "@/lib/kept";
import { keepFlushing } from "@/lib/outbox";
import { renewPush, setNotifications, subscribePush, unsubscribePush } from "@/lib/push";

// What happens every time piazza is opened in a browser, on whatever page:
// the service worker is there, the subscription to notifications is still
// good or is made again, what waited for a connection is sent, the number
// on the icon is right - and a browser nobody is signed in to any more
// keeps nothing of whoever was.

const ME = "piazza-me";

// the sentences public/offline.js and public/sw.js say, which have no
// tables of their own: left for them in this reader's language
export const OFFLINE_WORDS = [
  "You are offline",
  "piazza cannot reach its server. These are your rooms as they were when you last had a connection. What you write here waits on this device, and is sent when the connection is back.",
  "Try again",
  "As it was on {when}",
  "Nothing was kept on this device. Open piazza once with a connection, and your rooms will be here the next time there is none.",
  "Rooms",
  "Conversations",
  "Back to the rooms",
  "Message",
  "Keep it to send",
  "Waiting to be sent",
  "Discard",
  "Something new is waiting for you",
  "The connection is back.",
  "Open piazza",
] as const;

export type Launched = { userId: number; sid: string } | null;

// everything this browser holds of its person, let go of: at sign-out, and
// when the session is found ended
export async function forgetThisBrowser() {
  forgetLocalDrafts();
  try {
    localStorage.removeItem(ME);
    sessionStorage.removeItem("piazza-offered");
  } catch {}
  await forgetKept();
  await setBadge(0);
  rememberWorkspace("");
}

// the workspace last opened on this browser, for the shortcuts on the
// installed app's icon (pages/open.tsx): kept on this device only, as the
// drafts are; "" forgets it
export const LAST_WORKSPACE = "piazza-last-workspace";
export function rememberWorkspace(slug: string) {
  try {
    if (slug) localStorage.setItem(LAST_WORKSPACE, slug);
    else localStorage.removeItem(LAST_WORKSPACE);
  } catch {}
}

// signing out, from any page: the server forgets where to write to this
// browser, and this browser what it kept
export async function leave() {
  await unsubscribePush();
  setNotifications(false);
  await forgetThisBrowser();
}

// the server says nobody is signed in on this browser: 401, and nothing
// else - an error or no connection is not an answer
async function signedOut(): Promise<boolean> {
  const res = await fetch("/api/waiting", { cache: "no-store" }).catch(() => null);
  // only the status is read: the rest is let go of, or the request stays open behind the page
  await res?.body?.cancel().catch(() => {});
  return res?.status === 401;
}

type BadgeNavigator = Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };

// the number on the app's icon, where the browser draws one: an installed
// app, on an iPhone once notifications are allowed (Badging API)
export async function setBadge(count: number) {
  const nav = navigator as BadgeNavigator;
  try {
    if (count > 0) await nav.setAppBadge?.(count);
    else await nav.clearAppBadge?.();
  } catch {
    // not allowed, or not installed: no number
  }
}

let asked = 0;
// what waits for this person everywhere, asked of the server: the icon is
// set from it, and whoever asked is told
export async function refreshWaiting(): Promise<WaitingForMe | null> {
  const mine = (asked += 1);
  const res = await fetch("/api/waiting").catch(() => null);
  if (!res?.ok || mine !== asked) return null;
  const waiting = (await res.json()) as WaitingForMe;
  await setBadge(waiting.count);
  return waiting;
}

// any page that read something says so, and the icon follows
export const READ_EVENT = "piazza-read";
export const saidRead = () => window.dispatchEvent(new Event(READ_EVENT));

// const offered = useLaunch(me, words) in the root layout. offered is the
// newest notification still unread, when the app came to the front on an
// iPhone without being taken to it: a tap on a notification there does not
// always open what it was about (https://bugs.webkit.org/show_bug.cgi?id=268797)
export function useLaunch(me: Launched, words: Record<string, string>): [WaitingNote | null, () => void] {
  const [offered, setOffered] = useState<WaitingNote | null>(null);
  const userId = me?.userId ?? 0;
  const sid = me?.sid ?? "";

  useEffect(() => {
    let was = "";
    try {
      was = localStorage.getItem(ME) ?? "";
    } catch {}
    if (!userId) {
      // The page says nobody is signed in. A public page kept for everybody
      // (about, privacy, terms) says so to its signed-in readers too: it was
      // rendered once, for nobody. So the server is asked, and this browser
      // is emptied only when it answers that the session has ended - not on
      // the page's word, and not when the server cannot be reached: a
      // message that waits to be sent is not lost by reading the terms
      if (!was) return;
      let stale = false;
      void signedOut().then((out) => {
        if (out && !stale) void forgetThisBrowser();
      });
      return () => {
        stale = true;
      };
    }
    let gone = false;
    (async () => {
      // somebody else's browser until now: emptied before anything is kept
      if (was && was !== String(userId)) await forgetKept();
      try {
        localStorage.setItem(ME, String(userId));
      } catch {}
      await keep("words", words).catch(() => {});
    })();
    registerServiceWorker("/sw.js");
    void renewPush(sid || String(userId));
    const stop = keepFlushing(userId);

    const offer = (note: WaitingNote | null | undefined) => {
      if (gone) return;
      // only where a tap may have opened nothing: the app on an iPhone's Home Screen
      if (!note || !iosBrowser() || !isStandalone()) return setOffered(null);
      let seen = "";
      try {
        seen = sessionStorage.getItem("piazza-offered") ?? "";
      } catch {}
      const here = location.pathname + location.search;
      const there = note.url.split("#")[0];
      setOffered(seen === note.at || here === there ? null : note);
    };
    let last = 0;
    const look = async (front: boolean) => {
      if (document.visibilityState !== "visible" || Date.now() - last < 4000) return;
      last = Date.now();
      const waiting = await refreshWaiting();
      if (front) offer(waiting?.latest);
      else if (!waiting?.latest) offer(null);
    };
    const front = () => void look(true);
    const read = () => {
      last = 0;
      void look(false);
    };
    void look(true);
    document.addEventListener("visibilitychange", front);
    window.addEventListener(READ_EVENT, read);

    // the service worker's word: go there, or the subscription was replaced
    const heard = (event: MessageEvent) => {
      const data = event.data as { type?: string; url?: string } | null;
      if (data?.type === "piazza-open" && typeof data.url === "string" && data.url.startsWith("/")) {
        // on this server only, as the browser itself reads the address: //host and /\host are another site
        let to: URL | null = null;
        try {
          to = new URL(data.url, location.origin);
        } catch {}
        if (to && to.origin === location.origin) location.assign(to.pathname + to.search + to.hash);
      }
      if (data?.type === "piazza-push-changed") void subscribePush();
    };
    navigator.serviceWorker?.addEventListener("message", heard);
    return () => {
      gone = true;
      stop();
      document.removeEventListener("visibilitychange", front);
      window.removeEventListener(READ_EVENT, read);
      navigator.serviceWorker?.removeEventListener("message", heard);
    };
  }, [userId, sid]);

  const dismiss = () => {
    try {
      if (offered) sessionStorage.setItem("piazza-offered", String(offered.at));
    } catch {}
    setOffered(null);
  };
  return [offered, dismiss];
}
