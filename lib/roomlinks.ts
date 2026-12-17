// The links at the top of a room (api/roomlinks.go), as the page edits
// them: a list written whole, in its order. What is checked here is only to
// say it sooner - the api checks all of it again, and is what decides.

export type LinkDraft = {
  // stable while the list is edited: the key of its row
  key: string;
  title: string;
  url: string;
  messageId: number;
};

export const MAX_ROOM_LINKS = 10;
export const MAX_LINK_TITLE = 80;

// the address of a message of this room, as "Copy its address" writes it
// (components/MessageMore.tsx): its id, or 0 for any other address
export function messageIdFromAddress(address: string, origin: string, slug: string, channelId: number): number {
  const said = address.trim();
  const at = `${origin}/w/${slug}/c/${channelId}#m-`;
  if (!said.startsWith(at)) return 0;
  const id = said.slice(at.length);
  return /^[1-9]\d{0,17}$/.test(id) ? Number(id) : 0;
}

// whether an address is one the bar takes: http or https, and nothing
// that hides where it goes
export function linkable(address: string): boolean {
  let url: URL;
  try {
    url = new URL(address.trim());
  } catch {
    return false;
  }
  return (url.protocol === "https:" || url.protocol === "http:") && url.hostname !== "" && url.username === "" && url.password === "";
}

// the domain an address goes to, as the browser will ask for it: lower
// case, and a name in another alphabet in its xn-- form
export function hostOf(address: string): string {
  try {
    return new URL(address.trim()).hostname.replace(/\.$/, "");
  } catch {
    return "";
  }
}

// the list with one of its rows moved up (-1) or down (1); as it was where
// there is no room to move
export function moveLink<T>(list: readonly T[], index: number, by: -1 | 1): T[] {
  const to = index + by;
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return [...list];
  const next = [...list];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

// a message's name in the bar until somebody gives it one: its first words
export function titleFromWords(words: string, fallback: string): string {
  const line = words.replace(/\s+/g, " ").trim();
  if (!line) return fallback;
  const chars = [...line];
  return chars.length <= 40 ? line : chars.slice(0, 39).join("").trimEnd() + "…";
}

// the bar as the api takes it: a message's address pasted where an address
// goes is that message, and every name and address trimmed
export function linksToSend(drafts: readonly LinkDraft[], origin: string, slug: string, channelId: number) {
  return drafts.map((d) => {
    const message = d.messageId || messageIdFromAddress(d.url, origin, slug, channelId);
    return message ? { title: d.title.trim(), url: "", messageId: message } : { title: d.title.trim(), url: d.url.trim(), messageId: 0 };
  });
}
