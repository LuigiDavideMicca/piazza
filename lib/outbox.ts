import { apiFetch } from "borgo-framework";
import { dropWaiting, putWaiting, waitingList, type Waiting } from "@/lib/kept";

// What was written without a connection waits here, in this browser, and is
// sent when the connection is back: at once when the browser says so, when
// piazza is next opened or looked at, and every little while in between -
// no browser on an iPhone sends anything in the background
// (https://bugs.webkit.org/show_bug.cgi?id=204117).
//
// Each message carries a key made here before it is first tried. The server
// says a key once (api/outbox.go): a message whose answer was lost in a
// tunnel and is sent again is not said twice.

export type { Waiting };

// a message that waited longer than this is not sent by itself: what was
// meant on Monday is asked about on Wednesday
export const SEND_ALONE_FOR = 24 * 60 * 60 * 1000;
export const WAITED_TOO_LONG = "It waited for more than a day, and was not sent by itself.";

export function newKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// ---- whoever shows the queue hears when it changes, in this tab or another
const listeners = new Set<() => void>();
const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("piazza-outbox");
if (channel) channel.onmessage = () => listeners.forEach((fn) => fn());
const changed = () => {
  listeners.forEach((fn) => fn());
  channel?.postMessage("changed");
};
export function onOutbox(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export async function queue(message: Omit<Waiting, "at">): Promise<void> {
  await putWaiting({ ...message, at: Date.now() });
  changed();
}

export async function discard(key: string): Promise<void> {
  await dropWaiting(key);
  changed();
}

// what waits for one field: a room's own, or a thread's
export async function waitingIn(userId: number, slug: string, channelId: number, thread: number): Promise<Waiting[]> {
  try {
    return (await waitingList()).filter((w) => w.userId === userId && w.slug === slug && w.channelId === channelId && w.thread === thread);
  } catch {
    return [];
  }
}

// what one try came to
export type Outcome = "sent" | "later" | "refused";

// The rule of the queue, apart from the network, so that it can be tested:
// what an answer means for the message it was about.
export function outcomeOf(status: number): Outcome {
  // said now, or said before under the same key
  if (status === 200 || status === 201) return "sent";
  // on its way in another request; the server busy, restarting or asking
  // to slow down; a sign-in that ended: all tried again later
  if (status === 409 || status === 429 || status === 401 || status >= 500) return "later";
  // the room is gone or closed to its writer, or the words are refused:
  // trying again changes nothing, and its writer is told
  return "refused";
}

async function send(message: Waiting): Promise<Outcome> {
  let res: Response;
  try {
    res = await apiFetch(`/api/w/${message.slug}/channels/${message.channelId}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      // draft: the server lets go of what it kept of these words for the
      // writer's other devices, as it does for a message sent at once
      body: JSON.stringify({ body: message.body, replyTo: message.thread || undefined, alsoInRoom: message.thread > 0 && message.alsoInRoom, key: message.key, draft: message.thread }),
    });
  } catch {
    return "later";
  }
  const outcome = outcomeOf(res.status);
  if (outcome === "sent") await dropWaiting(message.key);
  if (outcome === "refused") {
    const why = ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "that could not be sent";
    await putWaiting({ ...message, refused: why });
  }
  return outcome;
}

let flushing: Promise<void> | null = null;

// send what waits for this person, oldest first. One at a time in this tab;
// two tabs at once is what the key is for
export function flush(userId: number, only?: string): Promise<void> {
  flushing ??= (async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      const waiting = (await waitingList()).filter((w) => w.userId === userId && (only ? w.key === only : !w.refused));
      let moved = false;
      for (const message of waiting) {
        if (!only && Date.now() - message.at > SEND_ALONE_FOR) {
          await putWaiting({ ...message, refused: WAITED_TOO_LONG });
          moved = true;
          continue;
        }
        const outcome = await send(message);
        moved ||= outcome !== "later";
        // the order of a conversation is kept: nothing overtakes what could not go yet
        if (outcome === "later") break;
      }
      if (moved) changed();
    } catch {
      // no database, nothing waits
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

// asked for by its writer: tried now, however long it waited
export async function sendNow(userId: number, key: string): Promise<void> {
  const message = (await waitingList()).find((w) => w.key === key);
  if (!message) return;
  await putWaiting({ ...message, refused: undefined, at: message.at });
  await flushing;
  await flush(userId, key);
  changed();
}

// while piazza is open: sent when the connection is back, when the page is
// looked at again, and every little while
export function keepFlushing(userId: number): () => void {
  const go = () => void flush(userId);
  const looked = () => document.visibilityState === "visible" && go();
  window.addEventListener("online", go);
  document.addEventListener("visibilitychange", looked);
  const timer = setInterval(go, 20_000);
  go();
  return () => {
    window.removeEventListener("online", go);
    document.removeEventListener("visibilitychange", looked);
    clearInterval(timer);
  };
}
