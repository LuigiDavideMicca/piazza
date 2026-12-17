import { useEffect, useState } from "react";
import type { HeadContext } from "borgo-framework";
import { shortcodes } from "@/lib/emoji";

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

// The language dates are written in follows the same rule as their time
// zone: the server and the first render in the browser print one thing -
// English, UTC - and once the page is the browser's, they are in the
// language the page says it is in. Asked of the document, not of a
// variable: on the server several pages in several languages are being
// rendered at once.
const DATES: Record<string, string> = { de: "de-DE", fr: "fr-FR", it: "it-IT", es: "es-ES", pt: "pt-BR", ru: "ru-RU", zh: "zh-CN", ja: "ja-JP", ko: "ko-KR", af: "af-ZA" };
const tongue = (local: boolean) => (local && typeof document !== "undefined" && DATES[document.documentElement.lang]) || "en-GB";
const DAYS: Record<string, [string, string]> = {
  "de-DE": ["Heute", "Gestern"],
  "fr-FR": ["Aujourd’hui", "Hier"],
  "it-IT": ["Oggi", "Ieri"],
  "es-ES": ["Hoy", "Ayer"],
  "pt-BR": ["Hoje", "Ontem"],
  "ru-RU": ["Сегодня", "Вчера"],
  "zh-CN": ["今天", "昨天"],
  "ja-JP": ["今日", "昨日"],
  "ko-KR": ["오늘", "어제"],
  "af-ZA": ["Vandag", "Gister"],
};

export function clockTime(iso: string, local: boolean) {
  return new Intl.DateTimeFormat(tongue(local), { hour: "2-digit", minute: "2-digit", timeZone: zone(local) }).format(new Date(iso));
}

export function dayKey(iso: string, local: boolean) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone(local) }).format(new Date(iso));
}

export function dayLabel(iso: string, local: boolean) {
  const key = dayKey(iso, local);
  if (local) {
    const now = Date.now();
    if (key === dayKey(new Date(now).toISOString(), true)) return DAYS[tongue(local)]?.[0] ?? "Today";
    if (key === dayKey(new Date(now - 86_400_000).toISOString(), true)) return DAYS[tongue(local)]?.[1] ?? "Yesterday";
  }
  return new Intl.DateTimeFormat(tongue(local), { weekday: "long", day: "numeric", month: "long", timeZone: zone(local) }).format(new Date(iso));
}

export function dateTime(iso: string, local: boolean) {
  return new Intl.DateTimeFormat(tongue(local), {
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

export type Inline = { kind: "text" | "bold" | "italic" | "strike" | "code" | "link" | "mention" | "emoji"; text: string; me?: boolean; label?: string };
export type Align = "left" | "center" | "right" | "";
export type Block = {
  kind: "p" | "quote" | "code" | "list" | "heading" | "table";
  text: string;
  inline: Inline[];
  // code: the language named after the fence, "" for none
  lang?: string;
  // list: one line each, and whether they are numbered
  items?: Inline[][];
  ordered?: boolean;
  // heading: 1 to 3
  level?: number;
  // table: the first row, the others, and how each column is aligned
  head?: Inline[][];
  rows?: Inline[][][];
  align?: Align[];
};

// A table is written as on GitHub: a row of cells between pipes, a row of
// dashes under it that says where each column leans (:--, :-:, --:), then a
// row per line. A pipe inside a cell is written \|. A row with fewer cells
// than the first is filled with empty ones, and one with more is cut: what a
// pasted table looks like is the first row's business.
const MAX_COLUMNS = 20;
const delimiterCell = /^:?-+:?$/;

export function cells(line: string): string[] {
  let row = line.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|") && !row.endsWith("\\|")) row = row.slice(0, -1);
  const out: string[] = [];
  let cell = "";
  for (let i = 0; i < row.length; i++) {
    if (row[i] === "\\" && row[i + 1] === "|") {
      cell += "|";
      i++;
    } else if (row[i] === "|") {
      out.push(cell.trim());
      cell = "";
    } else cell += row[i];
  }
  out.push(cell.trim());
  return out;
}

function delimiter(line: string): Align[] | null {
  if (!line.includes("|") && !line.includes("-")) return null;
  const row = cells(line);
  if (!line.includes("|") || row.some((c) => !delimiterCell.test(c))) return null;
  return row.map((c) => (c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : c.startsWith(":") ? "left" : ""));
}

// whether a table begins at this line: a row of cells, and the row of
// dashes under it with as many
function tableAt(lines: string[], i: number): Align[] | null {
  if (i + 1 >= lines.length || !lines[i].includes("|")) return null;
  const align = delimiter(lines[i + 1]);
  if (!align || align.length !== cells(lines[i]).length || align.length > MAX_COLUMNS) return null;
  return align;
}

const inlineToken =
  /(?<code>`[^`\n]+`)|(?<bold>\*\*[^*\n]+\*\*)|(?<strike>~~[^~\n]+~~)|(?<italic>(?<![\w*])\*[^*\s][^*\n]*\*(?![\w*])|(?<![\w_\\])_[^_\s][^_\n]*_(?![\w_]))|(?<url>https?:\/\/[^\s<>"]+)|(?<mention>(?<![a-z0-9._@-])@[a-z0-9][a-z0-9._-]{1,30})|(?<short>(?<![a-z0-9:]):[a-z0-9_+-]{2,30}:(?![a-z0-9:]))/gi;

// a line cut into what it says, how it says it, who it names and where it
// points. A name is a mention only when somebody who reads the room carries
// it, as on the server
function inline(line: string, usernames: Set<string>, me: string, pictures?: Pictures): Inline[] {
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
    } else if (g.short) {
      // :tada: is the glyph somebody would have picked; a name nobody
      // gave a glyph is left as it was typed
      const name = g.short.slice(1, -1).toLowerCase();
      // the workspace's own picture first: it chose the name
      const picture = pictures?.get(name);
      const found = shortcodes().get(name);
      if (!picture && !found) continue;
      text(at);
      out.push(picture ? { kind: "emoji", text: picture, label: g.short } : { kind: "text", text: found! });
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

// a message's small grammar: ``` fences a block of code and may name its
// language, > quotes a line, - or 1. starts a line of a list, # to ### a
// heading, and inside a line **bold**, *italic*, ~~struck~~, `code` and
// :shortcode:
// a workspace's own emoji: the name typed between two colons, and where its picture is
export type Pictures = Map<string, string>;

export function rich(body: string, usernames: Set<string>, me: string, pictures?: Pictures): Block[] {
  const blocks: Block[] = [];
  const lines = body.split("\n");
  let para: string[] = [];
  const flush = () => {
    // a blank line between two blocks is a gap, not a paragraph
    if (para.some((l) => l.trim())) blocks.push({ kind: "p", text: "", inline: inline(para.join("\n"), usernames, me, pictures) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trimStart().startsWith("```")) {
      const end = lines.findIndex((l, j) => j > i && l.trimStart().startsWith("```"));
      if (end > i) {
        flush();
        const first = line.trimStart().slice(3);
        // one word after the fence, with code under it, names a language
        const named = /^[A-Za-z0-9+#-]{1,20}$/.test(first.trim()) && end > i + 1;
        const code = named ? lines.slice(i + 1, end) : [first, ...lines.slice(i + 1, end)].filter((l, j) => j > 0 || l.trim());
        blocks.push({ kind: "code", text: code.join("\n"), inline: [], lang: named ? first.trim().toLowerCase() : "" });
        i = end;
        continue;
      }
    }
    if (line.startsWith("> ") || line === ">") {
      flush();
      const quoted = [line.slice(2)];
      while (i + 1 < lines.length && (lines[i + 1].startsWith("> ") || lines[i + 1] === ">")) quoted.push(lines[++i].slice(2));
      blocks.push({ kind: "quote", text: "", inline: inline(quoted.join("\n"), usernames, me, pictures) });
      continue;
    }
    const align = tableAt(lines, i);
    if (align) {
      flush();
      const width = align.length;
      const row = (line: string) => {
        const cut = cells(line).slice(0, width);
        while (cut.length < width) cut.push("");
        return cut.map((cell) => inline(cell, usernames, me, pictures));
      };
      const head = row(line);
      const rows: Inline[][][] = [];
      i += 1;
      while (i + 1 < lines.length && lines[i + 1].includes("|") && lines[i + 1].trim()) rows.push(row(lines[++i]));
      blocks.push({ kind: "table", text: "", inline: [], head, rows, align });
      continue;
    }
    const heading = /^(#{1,3}) +(\S.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ kind: "heading", text: "", inline: inline(heading[2], usernames, me, pictures), level: heading[1].length });
      continue;
    }
    const bullet = /^[-*] +(\S.*)$/;
    const numbered = /^\d{1,3}[.)] +(\S.*)$/;
    const mark = bullet.test(line) ? bullet : numbered.test(line) ? numbered : null;
    if (mark) {
      flush();
      const items = [inline(mark.exec(line)![1], usernames, me, pictures)];
      while (i + 1 < lines.length && mark.test(lines[i + 1])) items.push(inline(mark.exec(lines[++i])![1], usernames, me, pictures));
      blocks.push({ kind: "list", text: "", inline: [], items, ordered: mark === numbered });
      continue;
    }
    para.push(line);
  }
  flush();
  return blocks;
}

// a table as its words: the row of dashes goes, and the cells of a row are
// said one after the other
function untable(body: string) {
  const lines = body.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!tableAt(lines, i)) {
      out.push(lines[i]);
      continue;
    }
    out.push(cells(lines[i]).join(" "));
    i += 1;
    while (i + 1 < lines.length && lines[i + 1].includes("|") && lines[i + 1].trim()) out.push(cells(lines[++i]).join(" "));
  }
  return out.join("\n");
}

// the same body with its marks taken off: for a quote, a notification, a title
export function plain(body: string) {
  return untable(body)
    .replace(/```/g, "")
    .replace(/(\*\*|~~|`)/g, "")
    .replace(/^(> |#{1,3} +|[-*] +)/gm, "")
    .replace(/(?<![a-z0-9:]):[a-z0-9_+-]{2,30}:(?![a-z0-9:])/gi, (short) => {
      const found = shortcodes().get(short.slice(1, -1).toLowerCase());
      return found ?? short;
    })
    .replace(/\s+/g, " ")
    .trim();
}

// only a path of this app, never somebody else's site smuggled in ?next=
export function safeNext(raw: string | null | undefined, fallback = "/app") {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return fallback;
  return raw;
}
