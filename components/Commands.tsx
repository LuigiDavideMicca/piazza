import { useEffect, useState } from "react";
import { apiFetch, navigate, revalidate, type Session } from "borgo-framework";
import type { Profile, WorkspaceView } from "@/.borgo/api-types";
import { COMMANDS, handleOf, meOf, pollOf, remindOf, shrugOf, statusOf, forHow, type BotCommand, type Command } from "@/lib/commands";
import { dateTime } from "@/lib/format";
import { refused, type Translate } from "@/lib/i18n";

// The composer's slash commands, done. Each is a call the page would make
// anyway - the profile, the quiet hours, how the room rings, the room
// itself, a question, a reminder - so the api asks each what it always
// asks, and what it refuses is said in the composer as any refusal is.

// one entry of the menu: a command of piazza's, or one a bot of the room hears
export type Entry = { name: string; args: string; does: string; bot?: string };

// what a command came to: words to send as a message, something to tell
// the person, or something that went wrong
export type Outcome = { say?: string; notice?: string; error?: string };

// the commands of this field: piazza's, less those that need a room in a
// thread, and the room's bots', read once for each room
export function useCommands(base: string, thread: number): Entry[] {
  const [bots, setBots] = useState<BotCommand[]>([]);
  useEffect(() => {
    let gone = false;
    apiFetch(`${base}/commands`)
      .then((res) => (res.ok ? res.json() : { commands: [] }))
      .then((list: { commands?: BotCommand[] }) => !gone && setBots(list.commands ?? []))
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [base]);
  const own = COMMANDS.filter((c) => !(thread && c.roomOnly)).map((c: Command) => ({ name: c.name, args: c.args, does: c.does }));
  const taken = new Set(own.map((c) => c.name));
  const theirs = bots
    .map((b) => ({ name: b.command.slice(1).toLowerCase(), args: "", does: "", bot: b.bot }))
    .filter((b) => b.name && !taken.has(b.name));
  return [...own, ...theirs];
}

// the menu over the field, as the suggestions of a name are drawn
export function CommandMenu({ entries, pick, t, onPick }: { entries: Entry[]; pick: number; t: Translate; onPick: (entry: Entry) => void }) {
  return (
    <ul className="popover suggest commands" role="listbox" aria-label={t("Commands")}>
      {entries.map((c, i) => (
        <li key={c.name} role="option" aria-selected={i === pick}>
          <button type="button" className={i === pick ? "picked" : undefined} onMouseDown={(e) => (e.preventDefault(), onPick(c))}>
            <span className="command-line">
              <strong>/{c.name}</strong> {c.args && <span className="quiet">{t(c.args)}</span>}
            </span>
            <span className="command-does">{c.bot ? t("Sends what follows to {bot}", { bot: c.bot }) : t(c.does)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

type Context = { base: string; thread: number; view: WorkspaceView; me: Session; t: Translate; local: boolean };

async function ask(method: string, url: string, body?: unknown): Promise<{ ok: boolean; body: any }> {
  const res = await apiFetch(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { ok: res.ok, body: await res.json().catch(() => null) };
}

const refusal = (t: Translate, body: any): Outcome => ({ error: body?.error ? refused(t, body.error) : t("that did not work") });

// the status set by /away, and taken off by /back
const AWAY = "💤";
// /away with no time: until /back, as far ahead as the quiet hours reach
const AWAY_LONGEST = 365 * 86_400_000;

async function setStatus(c: Context, emoji: string, text: string, until: Date | null): Promise<Outcome | null> {
  const got = await ask("GET", "/api/profile");
  if (!got.ok) return refusal(c.t, got.body);
  const p = got.body as Profile;
  const saved = await ask("PATCH", "/api/profile", { displayName: p.displayName, bio: p.bio, statusEmoji: emoji, statusText: text, statusUntil: until ? until.toISOString() : null });
  return saved.ok ? null : refusal(c.t, saved.body);
}

// run does a command of piazza's. A command a room's bot hears is not done
// here: it is sent as the message it is
export async function run(c: Context, name: string, rest: string): Promise<Outcome> {
  const { t, base } = c;
  const known = COMMANDS.find((k) => k.name === name);
  if (!known) return { error: t("There is no command /{name}. To send it as words, begin with //.", { name }) };
  if (c.thread && known.roomOnly) return { error: t("/{name} is for the room, not for a thread.", { name }) };
  const when = (at: Date) => dateTime(at.toISOString(), c.local);
  switch (name) {
    case "status": {
      const { emoji, text, ms } = statusOf(rest);
      const until = ms ? new Date(Date.now() + ms) : null;
      const no = await setStatus(c, emoji, text, until);
      if (no) return no;
      revalidate().catch(() => {});
      if (!emoji && !text) return { notice: t("Your status is cleared.") };
      return { notice: until ? t("Your status is set until {when}.", { when: when(until) }) : t("Your status is set.") };
    }
    case "away": {
      const { ms } = forHow(rest);
      const until = new Date(Date.now() + (ms ?? AWAY_LONGEST));
      const got = await ask("GET", "/api/profile");
      if (!got.ok) return refusal(t, got.body);
      const q = (got.body as Profile).quiet;
      const quiet = await ask("PUT", "/api/profile/quiet", { timezone: q.timezone, from: q.from, to: q.to, until: until.toISOString() });
      if (!quiet.ok) return refusal(t, quiet.body);
      const no = await setStatus(c, AWAY, t("away"), ms ? until : null);
      if (no) return no;
      revalidate().catch(() => {});
      return { notice: ms ? t("You are away until {when}: nothing rings until then.", { when: when(until) }) : t("You are away: nothing rings until you write /back.") };
    }
    case "back": {
      const got = await ask("GET", "/api/profile");
      if (!got.ok) return refusal(t, got.body);
      const p = got.body as Profile;
      const quiet = await ask("PUT", "/api/profile/quiet", { timezone: p.quiet.timezone, from: p.quiet.from, to: p.quiet.to, until: null });
      if (!quiet.ok) return refusal(t, quiet.body);
      if (p.statusEmoji === AWAY) {
        const no = await setStatus(c, "", "", null);
        if (no) return no;
      }
      revalidate().catch(() => {});
      return { notice: t("You are back: everything rings as it did.") };
    }
    case "mute":
    case "unmute": {
      const done = await ask("POST", `${base}/notify`, { level: name === "mute" ? "mentions" : "all" });
      if (!done.ok) return refusal(t, done.body);
      revalidate().catch(() => {});
      return { notice: name === "mute" ? t("This room rings only when you are named.") : t("This room rings for everything.") };
    }
    case "topic": {
      const done = await ask("PATCH", base, { topic: rest });
      if (!done.ok) return refusal(t, done.body);
      revalidate().catch(() => {});
      return { notice: rest ? t("The topic is changed.") : t("The topic is cleared.") };
    }
    case "invite": {
      const handle = handleOf(rest);
      if (!handle) return { error: t("Write who: /invite @name") };
      const who = (c.view.members ?? []).find((p) => p.username.toLowerCase() === handle);
      if (!who) return { error: t("There is nobody here called @{name}.", { name: handle }) };
      const done = await ask("POST", `${base}/members`, { userId: who.id });
      if (!done.ok) return refusal(t, done.body);
      revalidate().catch(() => {});
      return { notice: t("{name} is in this room now.", { name: who.displayName }) };
    }
    case "leave": {
      const done = await ask("DELETE", `${base}/members/${c.me.userId}`);
      if (!done.ok) return refusal(t, done.body);
      navigate(`/w/${c.view.workspace.slug}/rooms`).catch(() => {});
      return { notice: t("You left the room.") };
    }
    case "poll": {
      const poll = pollOf(rest);
      if (!poll) return { error: t('Write the question and two choices or more: /poll "Lunch?" "Pizza" "Sushi"') };
      const done = await ask("POST", `${base}/polls`, { question: poll.question, options: poll.options, multiple: false });
      return done.ok ? {} : refusal(t, done.body);
    }
    case "remind": {
      const r = remindOf(rest);
      if (!r) return { error: t("Write when, then what about: /remind 30m call Ada") };
      if (!r.note) return { error: t("Write what the reminder is about: /remind 30m call Ada") };
      const done = await ask("POST", `/api/w/${c.view.workspace.slug}/reminders`, { note: r.note, remindAt: r.at.toISOString() });
      if (!done.ok) return refusal(t, done.body);
      return { notice: t("You will be reminded on {when}.", { when: when(r.at) }) };
    }
    case "shrug":
      return { say: shrugOf(rest) };
    case "me": {
      const said = meOf(rest);
      return said ? { say: said } : { error: t("Write what you are doing: /me waves") };
    }
  }
  return { error: t("that did not work") };
}
