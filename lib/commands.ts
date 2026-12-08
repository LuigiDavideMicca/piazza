// The slash commands of the composer: what each is called, what it takes
// and what it does, and how what follows it is read. Nothing here calls the
// api: components/Composer.tsx does, through the routes the page uses
// anyway, and the api asks each call what it always asks.

export type Command = {
  name: string;
  // what follows it, as the menu shows it; "" for nothing
  args: string;
  // what it does, in a few words. Both are keys of the language tables
  does: string;
  // only where a room is: a thread's field has no room of its own to change
  roomOnly?: boolean;
  // said in a room: it is a message, not something done to the room
  says?: boolean;
};

export const COMMANDS: Command[] = [
  { name: "status", args: "[emoji] [what you are doing] [for 2h]", does: "Set your status, or clear it with nothing after" },
  { name: "away", args: "[for 2h]", does: "Go quiet: nothing rings, and your status says away" },
  { name: "back", args: "", does: "Ring again, and take the away status off" },
  { name: "mute", args: "", does: "This room rings only when you are named" },
  { name: "unmute", args: "", does: "This room rings for everything" },
  { name: "topic", args: "[the new topic]", does: "Change the room's topic", roomOnly: true },
  { name: "invite", args: "@person", does: "Let somebody into this room", roomOnly: true },
  { name: "leave", args: "", does: "Leave this room", roomOnly: true },
  { name: "poll", args: '"question" "choice" "choice"', does: "Ask the room a question with choices", roomOnly: true },
  { name: "remind", args: "[in 30m | 2h | 1d | tomorrow] [what about]", does: "Be reminded of something, here, later" },
  { name: "shrug", args: "[words]", does: "Send ¯\\_(ツ)_/¯, after your words", says: true },
  { name: "me", args: "[what you do]", does: "Say what you are doing, in italics", says: true },
];

export const SHRUG = "¯\\_(ツ)_/¯";

// a command of a room's bot: sent as the message it is, for the bot to hear
export type BotCommand = { command: string; bot: string };

// typed reads the field: the command it begins with, and the rest. "//" is
// a slash and nothing more, and so is a slash followed by a space or by
// nothing that names anything
export function typed(text: string): { name: string; rest: string } | null {
  const m = /^\/([a-z][a-z0-9_-]{0,39})(?:\s+([\s\S]*))?$/i.exec(text.trim());
  if (!m || text.trimStart().startsWith("//")) return null;
  return { name: m[1].toLowerCase(), rest: (m[2] ?? "").trim() };
}

// asking says whether the menu is open: a slash at the start of the field,
// and a name being typed, not yet followed by anything
export function asking(text: string): string | null {
  const m = /^\/([a-z0-9_-]{0,40})$/i.exec(text);
  return m ? m[1].toLowerCase() : null;
}

// the commands a name being typed may be, the ones it begins first
export function matching<T extends { name: string }>(list: T[], prefix: string): T[] {
  const p = prefix.toLowerCase();
  const starts = list.filter((c) => c.name.startsWith(p));
  const inside = list.filter((c) => !c.name.startsWith(p) && c.name.includes(p));
  return [...starts, ...inside];
}

// a stretch of time as it is typed: 30m, 2h, 1d, 1w, 90 (minutes); null for
// anything else. In milliseconds
export function duration(text: string): number | null {
  const m = /^(\d{1,4})\s*(m|min|mins|minutes?|h|hours?|d|days?|w|weeks?)?$/i.exec(text.trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (n <= 0) return null;
  const unit = (m[2] ?? "m").toLowerCase()[0];
  return n * { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 }[unit as "m" | "h" | "d" | "w"];
}

// "... for 2h" at the end of what follows a command: the words before it,
// and the time
export function forHow(rest: string): { words: string; ms: number | null } {
  const m = /^(.*?)\s*\bfor\s+(\S+(?:\s+(?:m|min|mins|minutes?|h|hours?|d|days?|w|weeks?))?)$/i.exec(rest);
  if (m) {
    const ms = duration(m[2]);
    if (ms) return { words: m[1].trim(), ms };
  }
  return { words: rest.trim(), ms: null };
}

const PICTOGRAPH = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator})/u;

// what /status takes: an emoji first if there is one, the words, and how
// long it lasts
export function statusOf(rest: string): { emoji: string; text: string; ms: number | null } {
  const { words, ms } = forHow(rest);
  const [first, ...others] = words.split(/\s+/).filter(Boolean);
  if (first && PICTOGRAPH.test(first)) return { emoji: first, text: others.join(" "), ms };
  return { emoji: "", text: words, ms };
}

// what /poll takes: the question and its choices, each between quotes, or
// separated by a bar
export function pollOf(rest: string): { question: string; options: string[] } | null {
  const quoted = [...rest.matchAll(/"([^"]*)"|“([^”]*)”/g)].map((m) => (m[1] ?? m[2] ?? "").trim()).filter(Boolean);
  const parts = quoted.length >= 3 ? quoted : rest.split("|").map((p) => p.trim()).filter(Boolean);
  if (parts.length < 3) return null;
  return { question: parts[0], options: parts.slice(1) };
}

// what /remind takes: when, then what about. "in" is allowed before the
// time; "tomorrow" is nine o'clock tomorrow, on the clock of this browser
export function remindOf(rest: string, now = new Date()): { at: Date; note: string } | null {
  const words = rest.trim().replace(/^in\s+/i, "");
  const tomorrow = /^tomorrow\b\s*([\s\S]*)$/i.exec(words);
  if (tomorrow) {
    const at = new Date(now);
    at.setDate(at.getDate() + 1);
    at.setHours(9, 0, 0, 0);
    return { at, note: tomorrow[1].trim() };
  }
  const m = /^(\d{1,4}\s*(?:m|min|mins|minutes?|h|hours?|d|days?|w|weeks?)?)(?:\s+([\s\S]*))?$/i.exec(words);
  if (!m) return null;
  const ms = duration(m[1]);
  if (!ms) return null;
  return { at: new Date(now.getTime() + ms), note: (m[2] ?? "").trim() };
}

// what /invite takes: a username, with or without its @
export function handleOf(rest: string): string {
  return rest.trim().replace(/^@/, "").split(/\s+/)[0]?.toLowerCase() ?? "";
}

// what /me says: the words in italics, which the message's grammar draws
export function meOf(rest: string): string {
  const words = rest.trim().replace(/_/g, "");
  return words ? `_${words}_` : "";
}

export function shrugOf(rest: string): string {
  return rest.trim() ? `${rest.trim()} ${SHRUG}` : SHRUG;
}
