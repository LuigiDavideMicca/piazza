// The page holds a window into a room, or a thread: never more than WINDOW
// messages at once, however far back somebody reads. What falls out of it is
// fetched again when they go back there - the earlier and later buttons,
// the way back to the latest, a jump to a message - so a long history read
// from end to end costs the page what three hundred messages do.

export const WINDOW = 300;

// which end of the window gives way: the oldest when the room grows at its
// foot (live messages, later pages, a catch-up), the newest when an earlier
// page is read in at its head
export type End = "older" | "newer";

// The list cut to the window. Whatever is kept - the message somebody is
// reading, editing, has touched, or was taken to - stays: the window moves
// to hold it rather than drop it, and grows past WINDOW only when what is
// kept is itself spread wider than that. older/newer say whether it let go
// of anything on that side: there is more to fetch there again.
export function fit<T extends { id: number }>(list: T[], drop: End, keep: Iterable<number> = [], cap = WINDOW): { list: T[]; older: boolean; newer: boolean } {
  const n = list.length;
  if (n <= cap) return { list, older: false, newer: false };
  const wanted = new Set(keep);
  let lo = -1;
  let hi = -1;
  list.forEach((m, i) => {
    if (!wanted.has(m.id)) return;
    if (lo < 0) lo = i;
    hi = i;
  });
  const size = lo < 0 ? cap : Math.max(cap, hi - lo + 1);
  // as near the end that stays as what is kept allows
  const start = drop === "older" ? (lo < 0 ? n - size : Math.min(n - size, lo)) : lo < 0 ? 0 : Math.max(0, hi + 1 - size);
  const end = start + size;
  return { list: list.slice(start, end), older: start > 0, newer: end < n };
}

// The first message on the screen of a scrolling list and how far below the
// list's top edge it stands: where its reader is. Messages are the list's
// <li class="message"> whose ids are prefix + id
export type Place = { id: number; top: number };
export function place(scroller: HTMLElement, prefix: string): Place | null {
  const edge = scroller.getBoundingClientRect().top;
  for (const li of scroller.querySelectorAll<HTMLElement>("ol[role=log] > li.message")) {
    const box = li.getBoundingClientRect();
    if (box.bottom > edge && li.id.startsWith(prefix)) return { id: Number(li.id.slice(prefix.length)), top: box.top - edge };
  }
  return null;
}

// puts that message back where it stood, whatever came or went above it
export function restore(scroller: HTMLElement, prefix: string, at: Place) {
  const li = scroller.querySelector<HTMLElement>(`#${prefix}${at.id}`);
  if (!li) return;
  scroller.scrollTop += li.getBoundingClientRect().top - scroller.getBoundingClientRect().top - at.top;
}

// the messages on the page that must not leave it: one being edited, and
// the one that holds the focus
export function held(scroller: HTMLElement, prefix: string): number[] {
  const out: number[] = [];
  const own = (el: Element | null) => {
    const li = el?.closest<HTMLElement>("ol[role=log] > li.message");
    if (li && scroller.contains(li) && li.id.startsWith(prefix)) out.push(Number(li.id.slice(prefix.length)));
  };
  for (const form of scroller.querySelectorAll("ol[role=log] > li.message form.edit")) own(form);
  own(document.activeElement);
  return out;
}
