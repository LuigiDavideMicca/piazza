import { useEffect, useState } from "react";

export const REACTIONS: Record<string, string> = {
  thumbsup: "👍",
  heart: "❤️",
  laugh: "😂",
  tada: "🎉",
  eyes: "👀",
  pray: "🙏",
  coffee: "☕",
  wine: "🍷",
};

export const ROLES = ["owner", "admin", "member", "guest"] as const;

export function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

// integers only: the server and the browser must agree to the last digit
export function seeded(seed: number) {
  let state = (seed | 0) + 0x6d2b79f5;
  return () => {
    state = Math.imul(state ^ (state >>> 15), state | 1);
    state ^= state + Math.imul(state ^ (state >>> 7), state | 61);
    return ((state ^ (state >>> 14)) >>> 0) % 1000;
  };
}

export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// false on the server and on the first client render, so both print the same
// thing; true once the page is the browser's, which knows its own time zone
export function useHydrated() {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  return hydrated;
}

const zone = (local: boolean) => (local ? undefined : "UTC");

export function clockTime(iso: string, local: boolean) {
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: zone(local) }).format(new Date(iso));
}

export function dayKey(iso: string, local: boolean) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone(local) }).format(new Date(iso));
}

export function dayLabel(iso: string, local: boolean) {
  const key = dayKey(iso, local);
  if (local) {
    const now = Date.now();
    if (key === dayKey(new Date(now).toISOString(), true)) return "Today";
    if (key === dayKey(new Date(now - 86_400_000).toISOString(), true)) return "Yesterday";
  }
  return new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: zone(local) }).format(new Date(iso));
}

export function dateTime(iso: string, local: boolean) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: zone(local),
  }).format(new Date(iso));
}

export type Piece = { kind: "text" | "mention" | "link"; text: string; me?: boolean };

const token = /(https?:\/\/[^\s<>"]+)|(^|[^a-z0-9._@-])@([a-z0-9][a-z0-9._-]{1,30})/gi;

// a body cut into what it says, who it names and where it points. A name is
// a mention only when somebody who reads the room carries it, as on the server
export function pieces(body: string, usernames: Set<string>, me: string): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  const text = (to: number) => {
    if (to > last) out.push({ kind: "text", text: body.slice(last, to) });
  };
  for (const match of body.matchAll(token)) {
    const at = match.index ?? 0;
    if (match[1]) {
      const url = match[1].replace(/[.,;:!?)]+$/, "");
      text(at);
      out.push({ kind: "link", text: url });
      last = at + url.length;
      continue;
    }
    let name = match[3].toLowerCase();
    while (name && !usernames.has(name)) {
      const trimmed = name.replace(/[._-]+$/, "");
      if (trimmed === name) name = "";
      else name = trimmed;
    }
    if (!name) continue;
    const start = at + match[2].length;
    text(start);
    out.push({ kind: "mention", text: `@${name}`, me: name === me });
    last = start + 1 + name.length;
  }
  text(body.length);
  return out;
}

// only a path of this app, never somebody else's site smuggled in ?next=
export function safeNext(raw: string | null | undefined, fallback = "/app") {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return fallback;
  return raw;
}
