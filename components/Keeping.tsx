import { apiFetch, revalidate } from "borgo-framework";
import { useState } from "react";
import type { LegalHold, Retention, RetentionPreview, WorkspaceView } from "@/.borgo/api-types";
import { ConfirmButton, Icon } from "@/components/bits";
import { useFrame } from "@/components/Shell";
import { dateTime, useHydrated } from "@/lib/format";
import { parts, refused, useT, type Translate } from "@/lib/i18n";

// what a form's fields say, as the api takes them
const send = async (path: string, method: string, body: unknown, say: (words: string) => void) => {
  try {
    const res = await apiFetch(path, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    say(res.ok ? "" : (data?.error ?? "that did not work"));
    return res.ok ? (data ?? {}) : null;
  } catch {
    say("the connection dropped");
    return null;
  }
};

const LENGTHS = [7, 30, 90, 180, 365, 730];
const daysWords = (t: Translate, d: number) => (d < 365 || !LENGTHS.includes(d) ? t("{n} days", { n: d }) : d === 365 ? t("a year") : t("two years"));

// a number of days, picked from the usual ones; `first` is what stands for "no rule of its own"
function Days({ name, value, first, forGood }: { name: string; value: number | null; first?: string; forGood?: boolean }) {
  const t = useT();
  const held = value === null ? "" : String(value);
  return (
    <select name={name} defaultValue={held} key={held}>
      {first !== undefined && <option value="">{first}</option>}
      {forGood && <option value="0">{t("for good")}</option>}
      {LENGTHS.map((d) => (
        <option key={d} value={d}>
          {daysWords(t, d)}
        </option>
      ))}
      {value !== null && value > 0 && !LENGTHS.includes(value) && <option value={value}>{t("{n} days", { n: value })}</option>}
    </select>
  );
}

const orNull = (raw: FormDataEntryValue | null) => (raw === null || raw === "" ? null : Number(raw));

// How long things are kept: the rooms' rule, the conversations', the files'
// and the voice messages', a room's own - and, before any of it is saved,
// what it would take away.
export function KeepingPanel({ rules }: { rules: Retention }) {
  const t = useT();
  const { view } = useFrame();
  const local = useHydrated();
  const owner = view.workspace.role === "owner";
  const base = `/api/w/${view.workspace.slug}`;
  const [said, setSaid] = useState("");
  const [saved, setSaved] = useState(false);
  const [preview, setPreview] = useState<RetentionPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const rooms = (view.channels ?? []).filter((c) => c.kind !== "dm");
  const own = rules.rooms ?? [];

  const read = (form: HTMLFormElement) => {
    const f = new FormData(form);
    return { days: Number(f.get("days")) || 0, dmDays: orNull(f.get("dmDays")), fileDays: orNull(f.get("fileDays")), voiceDays: orNull(f.get("voiceDays")) };
  };
  const count = async (form: HTMLFormElement) => {
    setBusy(true);
    setSaved(false);
    const got = (await send(`${base}/retention/preview`, "POST", read(form), setSaid)) as RetentionPreview | null;
    setBusy(false);
    setPreview(got);
  };
  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    // nothing is taken away before its count was seen
    if (!preview) return count(form);
    setBusy(true);
    const ok = await send(`${base}/retention`, "PUT", read(form), setSaid);
    setBusy(false);
    if (ok) {
      setSaved(true);
      setPreview(null);
      revalidate();
    }
  };
  const roomRule = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const room = Number(f.get("room")) || 0;
    if (!room) return setSaid("choose a room");
    if (await send(`${base}/channels/${room}/retention`, "PUT", { days: orNull(f.get("roomDays")) }, setSaid)) revalidate();
  };
  const follow = async (room: number) => {
    if (await send(`${base}/channels/${room}/retention`, "PUT", { days: null }, setSaid)) revalidate();
  };
  const nothing = preview && preview.roomMessages + preview.dmMessages + preview.files + preview.voiceMessages === 0;

  return (
    <section className="panel keeping" id="retention">
      <h2>{t("How long things are kept")}</h2>
      {owner ? (
        <form className="keeping-rules" onSubmit={save} onChange={() => setPreview(null)}>
          <label className="field">
            <span>{t("Messages in rooms are kept")}</span>
            <Days name="days" value={rules.days} forGood />
          </label>
          <label className="field">
            <span>{t("Conversations between people are kept")}</span>
            <Days name="dmDays" value={rules.dmDays} first={t("as long as the rooms")} forGood />
          </label>
          <label className="field">
            <span>{t("Files stay on their messages")}</span>
            <Days name="fileDays" value={rules.fileDays} first={t("as long as the message")} />
          </label>
          <label className="field">
            <span>{t("Voice messages stay")}</span>
            <Days name="voiceDays" value={rules.voiceDays} first={t("as long as the message")} />
          </label>
          <div className="keeping-go">
            {preview ? (
              <button type="submit" className="button small danger-button" disabled={busy}>
                {nothing ? t("Save") : t("Save: what is older goes now and does not come back")}
              </button>
            ) : (
              <button type="submit" className="button small" disabled={busy}>
                {t("See what this would delete")}
              </button>
            )}
          </div>
        </form>
      ) : (
        <ul className="keeping-said">
          <li>{rules.days > 0 ? t("Messages are kept {n} days.", { n: rules.days }) : t("Everything is kept.")}</li>
          {rules.dmDays !== null && <li>{rules.dmDays > 0 ? t("Conversations between people are kept {n} days.", { n: rules.dmDays }) : t("Conversations between people are kept for good.")}</li>}
          {rules.fileDays !== null && <li>{t("Files leave their messages after {n} days.", { n: rules.fileDays })}</li>}
          {rules.voiceDays !== null && <li>{t("Voice messages leave after {n} days.", { n: rules.voiceDays })}</li>}
          <li className="quiet">{t("Its owner decides.")}</li>
        </ul>
      )}
      {preview && (
        <div className="notice" role="status">
          {nothing ? (
            <p>{t("Nothing is old enough for these rules yet: saving them deletes nothing now.")}</p>
          ) : (
            <>
              <p>
                <strong>{t("Saved now, these rules would delete:")}</strong>
              </p>
              <ul className="keeping-count">
                {preview.roomMessages > 0 && <li>{t("messages in rooms: {n}", { n: preview.roomMessages })}</li>}
                {preview.dmMessages > 0 && <li>{t("messages between people: {n}", { n: preview.dmMessages })}</li>}
                {preview.files > 0 && <li>{t("files taken off messages that stay: {n}", { n: preview.files })}</li>}
                {preview.voiceMessages > 0 && <li>{t("voice messages: {n}", { n: preview.voiceMessages })}</li>}
              </ul>
              {preview.oldest && <p className="quiet">{t("The oldest of them is from {when}.", { when: dateTime(preview.oldest, local) })}</p>}
            </>
          )}
          {(preview.pinned > 0 || preview.held > 0) && (
            <p className="quiet">
              {preview.pinned > 0 && t("Past their day and kept because they are pinned: {n}.", { n: preview.pinned })}{" "}
              {preview.held > 0 && t("Kept by a legal hold: {n}.", { n: preview.held })}
            </p>
          )}
        </div>
      )}
      {saved && <p role="status">{t("Saved.")}</p>}
      <p className="quiet">
        {t("Past its time a message is deleted with its files, for everybody and for good. A pinned message stays: pinning is how something is said to matter past its day. A legal hold suspends all of this for the rooms and the people it names.")}
      </p>

      <h3>{t("Rooms with a rule of their own")}</h3>
      {own.length === 0 ? (
        <p className="quiet">{t("None: every room follows the workspace.")}</p>
      ) : (
        <ul className="later-list">
          {own.map((r) => (
            <li key={r.channelId}>
              <div>
                <strong>#{r.name}</strong>
                <p className="quiet">{r.days > 0 ? t("Messages are kept {n} days.", { n: r.days }) : t("Everything said in it is kept.")}</p>
              </div>
              {owner && (
                <button type="button" className="ghost" onClick={() => follow(r.channelId)}>
                  {t("follow the workspace")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {owner && (
        <form className="stack inline" onSubmit={roomRule}>
          <label className="field">
            <span>{t("Room")}</span>
            <select name="room" defaultValue="">
              <option value="" disabled>
                {t("choose…")}
              </option>
              {rooms.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t("Its messages are kept")}</span>
            <Days name="roomDays" value={30} forGood />
          </label>
          <ConfirmButton className="button small" sure={t("yes: what is older in that room goes now and does not come back")}>
            {t("Set the room's rule")}
          </ConfirmButton>
        </form>
      )}
      {said && (
        <p className="error" role="alert">
          {refused(t, said)}
        </p>
      )}
    </section>
  );
}

// Legal holds: what must not be lost while something is being settled. For
// the owners alone.
export function HoldsPanel({ holds }: { holds: LegalHold[] }) {
  const t = useT();
  const { view } = useFrame();
  const local = useHydrated();
  const base = `/api/w/${view.workspace.slug}`;
  const [said, setSaid] = useState("");
  const [kind, setKind] = useState<"room" | "person">("room");
  const rooms = (view.channels ?? []).filter((c) => c.kind !== "dm");
  const people = peopleOf(view);
  const standing = holds.filter((h) => !h.releasedAt);
  const past = holds.filter((h) => h.releasedAt);

  const set = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const f = new FormData(form);
    const body = { kind, channelId: Number(f.get("channelId")) || 0, userId: Number(f.get("userId")) || 0, reason: String(f.get("reason") ?? "") };
    if (await send(`${base}/holds`, "POST", body, setSaid)) {
      form.reset();
      revalidate();
    }
  };
  const release = async (id: number) => {
    if (await send(`${base}/holds/${id}`, "DELETE", undefined, setSaid)) revalidate();
  };
  const what = (h: LegalHold) => (h.kind === "room" ? t("everything said in {name}", { name: h.name }) : t("everything {name} wrote", { name: h.name }));

  return (
    <section className="panel holds" id="holds">
      <h2>{t("Legal holds")}</h2>
      <p className="quiet">
        {t("While a hold stands, retention deletes nothing it covers, a message somebody deletes leaves the room and is kept aside for the export, and the room cannot be deleted, and the workspace cannot be closed. A hold keeps: it shows nobody anything they could not read before. Only owners see this list, and setting or releasing a hold is written in the security log.")}
      </p>
      {standing.length === 0 ? (
        <p>{t("No hold stands.")}</p>
      ) : (
        <ul className="later-list">
          {standing.map((h) => (
            <li key={h.id}>
              <div>
                <strong>
                  <Icon name="lock" size={15} /> {what(h)}
                </strong>
                <p className="quiet">
                  {t("set by {who} on {when}", { who: h.setBy, when: dateTime(h.setAt, local) })}
                  {h.reason && <> · {h.reason}</>}
                  {h.kept > 0 && <> · {t("deleted since and kept aside: {n}", { n: h.kept })}</>}
                </p>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  release(h.id);
                }}
              >
                <ConfirmButton sure={t("yes: what it kept aside is destroyed, and retention runs again")}>{t("Release")}</ConfirmButton>
              </form>
            </li>
          ))}
        </ul>
      )}
      <form className="stack inline" onSubmit={set}>
        <label className="field">
          <span>{t("Hold")}</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as "room" | "person")}>
            <option value="room">{t("a room")}</option>
            <option value="person">{t("what a person wrote")}</option>
          </select>
        </label>
        {kind === "room" ? (
          <label className="field">
            <span>{t("Room")}</span>
            <select name="channelId" required defaultValue="">
              <option value="" disabled>
                {t("choose…")}
              </option>
              {rooms.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="field">
            <span>{t("Person")}</span>
            <select name="userId" required defaultValue="">
              <option value="" disabled>
                {t("choose…")}
              </option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.displayName} @{p.username}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span>{parts(t("Why {aside}"), { aside: <span className="quiet">{t("(the matter's name, not its story)")}</span> })}</span>
          <input name="reason" maxLength={200} />
        </label>
        <button type="submit" className="button small">
          {t("Set the hold")}
        </button>
      </form>
      {said && (
        <p className="error" role="alert">
          {refused(t, said)}
        </p>
      )}
      {past.length > 0 && (
        <details className="fold">
          <summary>{t("Released holds: {n}", { n: past.length })}</summary>
          <ul className="record">
            {past.map((h) => (
              <li key={h.id}>
                <time dateTime={h.releasedAt ?? ""}>{dateTime(h.releasedAt ?? h.setAt, local)}</time>
                <span>
                  {what(h)} · {t("set by {who} on {when}", { who: h.setBy, when: dateTime(h.setAt, local) })} · {t("released by {who}", { who: h.releasedBy })}
                  {h.reason && <> · {h.reason}</>}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

// the people a hold may name: who is here and is not a bot
const peopleOf = (view: WorkspaceView) => (view.members ?? []).filter((p) => !p.bot);
