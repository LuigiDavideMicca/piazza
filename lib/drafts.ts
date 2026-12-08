// What a person has half written, kept twice: in this browser, at once and
// for when the connection is gone, and on the server for their other
// devices (api/drafts.go), unless they asked to keep it here only. The last
// word wins, with one care: words arriving from another device never take
// the place of what is being typed here right now.

// a tab's own name: its words, said back to it, are known as its own
export const TAB = Math.random().toString(36).slice(2, 12);

// how long after the last key a field counts as being typed in
export const TYPING_MS = 4000;
// how long after the last key what is written goes to the server
export const SAVE_AFTER_MS = 700;

export type Local = { text: string; at: number };

// Where this browser keeps a field's words: under the person's own number,
// so that two people who share a browser never open each other's - nor
// send them up to their own account as theirs
export const draftKey = (userId: number, where: string) => `piazza-draft-${userId}-${where}`;

// Signed out: nothing half written stays behind for whoever signs in next.
// Drafts kept before 0.7, under no person's number, go with them
export function forgetLocalDrafts() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("piazza-draft-")) localStorage.removeItem(key);
    }
  } catch {}
}

// What the frame's socket hears about drafts, handed to the composers on the
// page: one socket for the person, not one more for each field
type Heard = (event: "draft" | "drafts", data: any) => void;
const listeners = new Set<Heard>();
export function heardDraft(event: "draft" | "drafts", data: any) {
  for (const listen of listeners) listen(event, data);
}
export function onDraft(listen: Heard) {
  listeners.add(listen);
  return () => void listeners.delete(listen);
}
export type Remote = { body: string; updatedAt?: string | null };

// read what this browser kept: the words, and when they were written. A
// draft kept before 0.7 has no time, and counts as older than any
export function readLocal(key: string): Local {
  try {
    const text = localStorage.getItem(key) ?? "";
    const at = Number(localStorage.getItem(`${key}:at`) ?? 0) || 0;
    return { text, at };
  } catch {
    return { text: "", at: 0 };
  }
}

export function writeLocal(key: string, text: string, at = Date.now()) {
  try {
    if (text) {
      localStorage.setItem(key, text);
      localStorage.setItem(`${key}:at`, String(at));
    } else {
      localStorage.removeItem(key);
      localStorage.removeItem(`${key}:at`);
    }
  } catch {}
}

// The field opens: which of the two drafts it shows, and whether this
// browser's goes up because it is the newer. The server's wins when it was
// written later, or when this browser holds none; this browser's when it
// holds words the server has not got.
export function restore(local: Local, remote: Remote | null): { text: string; push: boolean } {
  const there = remote?.body ?? "";
  const when = remote?.updatedAt ? Date.parse(remote.updatedAt) : 0;
  if (!remote) return { text: local.text, push: false };
  if (local.text === there) return { text: there, push: false };
  if (!local.text) return { text: there, push: false };
  if (!there) return { text: local.text, push: true };
  return when > local.at ? { text: there, push: false } : { text: local.text, push: true };
}

// Words from another device, or another tab: taken unless this field has
// words of its own the server has not seen yet, or is being typed in now.
// Kept, the field's own words go up at the next pause, and win.
export function adopt({ draft, synced, typedAt, focused, now = Date.now() }: { draft: string; synced: string; typedAt: number; focused: boolean; now?: number }): boolean {
  if (focused && now - typedAt < TYPING_MS) return false;
  return draft === synced;
}
