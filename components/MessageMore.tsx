import { apiFetch, href } from "borgo-framework";
import { useEffect, useState } from "react";
import type { EditHistory, Message } from "@/.borgo/api-types";
import { Icon } from "@/components/bits";
import { IllegalNote, REPORT_KINDS } from "@/components/Reports";
import { WhenField } from "@/components/ComposerPanels";
import { usePopover } from "@/components/EmojiPicker";
import { useFrame } from "@/components/Shell";
import { dateTime } from "@/lib/format";
import { parts, refused, useT } from "@/lib/i18n";
import { Sheet } from "./Sheet";

// What is done with a message besides answering it: kept for later, put
// back among the unread, its address copied, carried to another room, and
// what it said before it was edited.
export function MessageMore({
  base,
  message,
  saved,
  local,
  onSaved,
  onTopLink,
  onClose,
}: {
  base: string;
  message: Message;
  saved: boolean;
  local: boolean;
  onSaved: (id: number, saved: boolean) => void;
  // set for whoever may keep links at the top of the room (components/RoomLinks.tsx)
  onTopLink?: () => Promise<string>;
  onClose: () => void;
}) {
  const t = useT();
  const ref = usePopover(onClose);
  const { view, me } = useFrame();
  const [panel, setPanel] = useState<"" | "carry" | "past" | "remind" | "report" | "reported">("");
  const [kind, setKind] = useState("");
  const [why, setWhy] = useState("");
  const [when, setWhen] = useState("");
  const [said, setSaid] = useState("");
  const [note, setNote] = useState("");
  const [to, setTo] = useState(0);
  const [past, setPast] = useState<EditHistory["edits"] | null>(null);
  const at = `${base}/messages/${message.id}`;
  const rooms = (view.channels ?? []).filter((c) => !c.archived);

  const post = async (path: string, body?: unknown) => {
    try {
      const res = await apiFetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
      if (!res.ok) setSaid((await res.json().catch(() => null))?.error ?? t("that did not work"));
      return res.ok;
    } catch {
      setSaid(t("the connection dropped"));
      return false;
    }
  };
  useEffect(() => {
    if (panel !== "past") return;
    fetch(`${at}/edits`)
      .then((res) => (res.ok ? res.json() : { edits: [] }))
      .then((history: EditHistory) => setPast(history.edits ?? []))
      .catch(() => setPast([]));
  }, [panel, at]);

  const keep = async () => {
    if (await post(`${at}/save`, { saved: !saved })) {
      onSaved(message.id, !saved);
      onClose();
    }
  };
  const unread = async () => {
    // the room may be about to say it was read - it says so a moment after
    // it opens, and after what arrives: that word is held back, or it would
    // undo this one (components/Room.tsx)
    window.dispatchEvent(new CustomEvent("piazza:unread", { detail: message.channelId }));
    if (await post(`${at}/unread`)) onClose();
  };
  const copy = async () => {
    const address = `${location.origin}/w/${view.workspace.slug}/c/${message.channelId}#m-${message.id}`;
    try {
      await navigator.clipboard.writeText(address);
      setSaid(t("address copied"));
    } catch {
      setSaid(address);
    }
  };
  const remind = async () => {
    if (!when) return setSaid(t("choose a time"));
    const ok = await post(`/api/w/${view.workspace.slug}/reminders`, {
      note: "",
      remindAt: new Date(when).toISOString(),
      messageId: message.id,
      channelId: message.channelId,
    });
    if (ok) {
      setSaid(t("you will be reminded"));
      setPanel("");
    }
  };
  const report = async () => {
    if (!kind) return setSaid(t("choose what is wrong with it"));
    if (await post(`${at}/report`, { category: kind, reason: why })) {
      setSaid("");
      setPanel("reported");
    }
  };
  const carry = async () => {
    if (!to) return setSaid(t("choose a room"));
    if (await post(`${at}/forward`, { channelId: to, body: note })) {
      setSaid(t("carried"));
      setPanel("");
    }
  };

  return (
    <Sheet onClose={onClose}>
    <div className="popover more" ref={ref} role="dialog" aria-label={t("More for this message")}>
      {panel === "" && (
        <ul role="menu">
          <li role="none">
            <button type="button" role="menuitem" onClick={keep}>
              <Icon name="bookmark" size={16} /> {saved ? t("Let it go") : t("Keep for later")}
            </button>
          </li>
          <li role="none">
            <button type="button" role="menuitem" onClick={unread}>
              <Icon name="bell" size={16} /> {t("Unread from here")}
            </button>
          </li>
          <li role="none">
            <button type="button" role="menuitem" onClick={copy}>
              <Icon name="link" size={16} /> {t("Copy its address")}
            </button>
          </li>
          {onTopLink && (
            <li role="none">
              <button type="button" role="menuitem" onClick={async () => setSaid(await onTopLink())}>
                <Icon name="pin" size={16} /> {t("Keep it at the top of the room")}
              </button>
            </li>
          )}
          <li role="none">
            <button type="button" role="menuitem" onClick={() => setPanel("carry")}>
              <Icon name="arrow" size={16} /> {t("Carry to another room")}
            </button>
          </li>
          <li role="none">
            <button type="button" role="menuitem" onClick={() => setPanel("remind")}>
              <Icon name="clock" size={16} /> {t("Remind me of it")}
            </button>
          </li>
          {message.editedAt && (
            <li role="none">
              <button type="button" role="menuitem" onClick={() => setPanel("past")}>
                <Icon name="pencil" size={16} /> {t("What it said before")}
              </button>
            </li>
          )}
          {view.reports && message.userId !== me.userId && !message.deleted && (
            <li role="none">
              <button type="button" role="menuitem" onClick={() => setPanel("report")}>
                <Icon name="warn" size={16} /> {t("Report to the admins")}
              </button>
            </li>
          )}
        </ul>
      )}
      {panel === "report" && (
        <form
          className="report-form"
          onSubmit={(e) => {
            e.preventDefault();
            report();
          }}
        >
          <label>
            {t("What is wrong with it")}
            <select value={kind} onChange={(e) => setKind(e.target.value)} autoFocus required>
              <option value="">{t("choose…")}</option>
              {Object.keys(REPORT_KINDS).map((k) => (
                <option key={k} value={k}>
                  {t(REPORT_KINDS[k])}
                </option>
              ))}
            </select>
          </label>
          <label>
            {parts(t("In your words {aside}"), { aside: <span className="quiet">{kind === "other" ? t("(a few will do)") : t("(or none)")}</span> })}
            <textarea value={why} maxLength={1000} rows={3} onChange={(e) => setWhy(e.target.value)} required={kind === "other"} />
          </label>
          <p className="quiet">{t("The admins of this workspace see the message, your name and what you write here. Whoever wrote the message is not told who reported it.")}</p>
          <IllegalNote contact={view.reportContact} />
          <button type="submit" className="button small">
            {t("Send the report")}
          </button>
          <button type="button" className="ghost" onClick={() => setPanel("")}>
            {t("back")}
          </button>
        </form>
      )}
      {panel === "reported" && (
        <div className="past" role="status">
          <p>{t("Reported. An admin will look at it, and you will be told what was decided.")}</p>
          <p>
            <a href={href("/w/[slug]/reports", { slug: view.workspace.slug })}>{t("What you reported")}</a>
          </p>
          <button type="button" className="ghost" onClick={onClose}>
            {t("close")}
          </button>
        </div>
      )}
      {panel === "carry" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            carry();
          }}
        >
          <label>
            {t("Where to")}
            <select value={to} onChange={(e) => setTo(Number(e.target.value))} autoFocus>
              <option value={0}>{t("choose a room")}</option>
              {rooms.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.kind === "dm" ? c.peerName : `#${c.name}`}
                </option>
              ))}
            </select>
          </label>
          <label>
            {parts(t("A word with it {aside}"), { aside: <span className="quiet">{t("(or none)")}</span> })}
            <input type="text" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button type="submit" className="button small">
            {t("Carry it there")}
          </button>
          <button type="button" className="ghost" onClick={() => setPanel("")}>
            {t("back")}
          </button>
        </form>
      )}
      {panel === "remind" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            remind();
          }}
        >
          <WhenField value={when} onChange={setWhen} />
          <button type="submit" className="button small">
            {t("Remind me then")}
          </button>
          <button type="button" className="ghost" onClick={() => setPanel("")}>
            {t("back")}
          </button>
        </form>
      )}
      {panel === "past" && (
        <div className="past">
          {past === null ? (
            <p className="quiet">{t("looking…")}</p>
          ) : past.length === 0 ? (
            <p className="quiet">{t("Nothing is kept of what it said before.")}</p>
          ) : (
            <ol>
              {past.map((p, i) => (
                <li key={i}>
                  <small>{t("until {when}", { when: dateTime(p.replacedAt, local) })}</small>
                  <p>{p.body}</p>
                </li>
              ))}
            </ol>
          )}
          <button type="button" className="ghost" onClick={() => setPanel("")}>
            {t("back")}
          </button>
        </div>
      )}
      {said && (
        <p className="quiet" role="status">
          {refused(t, said)}
        </p>
      )}
    </div>
    </Sheet>
  );
}
