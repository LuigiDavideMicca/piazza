import { apiFetch } from "borgo-framework";
import { useEffect, useState } from "react";
import type { EditHistory, Message } from "@/.borgo/api-types";
import { Icon } from "@/components/bits";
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
  onClose,
}: {
  base: string;
  message: Message;
  saved: boolean;
  local: boolean;
  onSaved: (id: number, saved: boolean) => void;
  onClose: () => void;
}) {
  const t = useT();
  const ref = usePopover(onClose);
  const { view } = useFrame();
  const [panel, setPanel] = useState<"" | "carry" | "past" | "remind">("");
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
        </ul>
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
