import { useEffect, useState } from "react";
import type { HeadContext } from "borgo-framework";

// The name of the workspace a page is shown in, for its title: what the
// frame's layout loaded, read from there instead of asked for again
export function workspaceName({ layouts }: HeadContext): string {
  for (const data of layouts) {
    const view = data?.view as { workspace?: { name?: unknown } } | undefined;
    if (typeof view?.workspace?.name === "string") return view.workspace.name;
  }
  return "piazza";
}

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

// the two words that call a whole room: everybody who reads it, or whoever
// of them is around
export const CALLS = new Set(["channel", "here"]);

export type Inline = { kind: "text" | "bold" | "italic" | "strike" | "code" | "link" | "mention"; text: string; me?: boolean };
export type Block = { kind: "p" | "quote" | "code"; text: string; inline: Inline[] };

const inlineToken =
  /(?<code>`[^`\n]+`)|(?<bold>\*\*[^*\n]+\*\*)|(?<strike>~~[^~\n]+~~)|(?<italic>(?<![\w*])\*[^*\s][^*\n]*\*(?![\w*])|(?<![\w_])_[^_\s][^_\n]*_(?![\w_]))|(?<url>https?:\/\/[^\s<>"]+)|(?<mention>(?<![a-z0-9._@-])@[a-z0-9][a-z0-9._-]{1,30})/gi;

// a line cut into what it says, how it says it, who it names and where it
// points. A name is a mention only when somebody who reads the room carries
// it, as on the server
function inline(line: string, usernames: Set<string>, me: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  const text = (to: number) => {
    if (to > last) out.push({ kind: "text", text: line.slice(last, to) });
  };
  for (const match of line.matchAll(inlineToken)) {
    const at = match.index ?? 0;
    const g = match.groups ?? {};
    let length = match[0].length;
    if (g.code) {
      text(at);
      out.push({ kind: "code", text: g.code.slice(1, -1) });
    } else if (g.bold) {
      text(at);
      out.push({ kind: "bold", text: g.bold.slice(2, -2) });
    } else if (g.strike) {
      text(at);
      out.push({ kind: "strike", text: g.strike.slice(2, -2) });
    } else if (g.italic) {
      text(at);
      out.push({ kind: "italic", text: g.italic.slice(1, -1) });
    } else if (g.url) {
      const url = g.url.replace(/[.,;:!?)*_~]+$/, "");
      text(at);
      out.push({ kind: "link", text: url });
      length = url.length;
    } else if (g.mention) {
      let name = g.mention.slice(1).toLowerCase();
      while (name && !usernames.has(name)) {
        const trimmed = name.replace(/[._-]+$/, "");
        name = trimmed === name ? "" : trimmed;
      }
      if (!name) continue;
      text(at);
      // a call to the room is a call to whoever reads it
      out.push({ kind: "mention", text: `@${name}`, me: name === me || CALLS.has(name) });
      length = name.length + 1;
    }
    last = at + length;
  }
  text(line.length);
  return out;
}

// a message's small grammar: ``` fences a block of code, > quotes a line,
// and inside a line **bold**, *italic*, ~~struck~~ and `code`
export function rich(body: string, usernames: Set<string>, me: string): Block[] {
  const blocks: Block[] = [];
  const lines = body.split("\n");
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: "p", text: "", inline: inline(para.join("\n"), usernames, me) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trimStart().startsWith("```")) {
      const end = lines.findIndex((l, j) => j > i && l.trimStart().startsWith("```"));
      if (end > i) {
        flush();
        const first = line.trimStart().slice(3);
        blocks.push({ kind: "code", text: [first, ...lines.slice(i + 1, end)].filter((l, j) => j > 0 || l.trim()).join("\n"), inline: [] });
        i = end;
        continue;
      }
    }
    if (line.startsWith("> ") || line === ">") {
      flush();
      const quoted = [line.slice(2)];
      while (i + 1 < lines.length && (lines[i + 1].startsWith("> ") || lines[i + 1] === ">")) quoted.push(lines[++i].slice(2));
      blocks.push({ kind: "quote", text: "", inline: inline(quoted.join("\n"), usernames, me) });
      continue;
    }
    para.push(line);
  }
  flush();
  return blocks;
}

// the same body with its marks taken off: for a quote, a notification, a title
export function plain(body: string) {
  return body.replace(/```/g, "").replace(/(\*\*|~~|`)/g, "").replace(/^> /gm, "").replace(/\s+/g, " ").trim();
}

// only a path of this app, never somebody else's site smuggled in ?next=
export function safeNext(raw: string | null | undefined, fallback = "/app") {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return fallback;
  return raw;
}
