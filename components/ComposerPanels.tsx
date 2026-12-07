import { apiFetch } from "borgo-framework";
import { useState } from "react";
import { usePopover } from "@/components/EmojiPicker";
import { refused, useT } from "@/lib/i18n";
import { Sheet } from "./Sheet";

// the time as a datetime-local field writes it, in the reader's own zone
const localStamp = (at: Date) => {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}T${two(at.getHours())}:${two(at.getMinutes())}`;
};

// the times people mean when they say "later"
export function laterChoices(now = new Date()): Array<[string, Date]> {
  const at = (hours: number) => new Date(now.getTime() + hours * 3600_000);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  const monday = new Date(now);
  monday.setDate(monday.getDate() + ((8 - monday.getDay()) % 7 || 7));
  monday.setHours(9, 0, 0, 0);
  return [
    ["in 20 minutes", at(1 / 3)],
    ["in an hour", at(1)],
    ["in three hours", at(3)],
    ["tomorrow at 9", tomorrow],
    ["Monday at 9", monday],
  ];
}

export function WhenField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const t = useT();
  return (
    <>
      <div className="when-quick">
        {laterChoices().map(([label, at]) => (
          <button key={label} type="button" className="ghost" onClick={() => onChange(localStamp(at))}>
            {t(label)}
          </button>
        ))}
      </div>
      <label>
        {t("or at")}
        <input type="datetime-local" value={value} min={localStamp(new Date())} onChange={(e) => onChange(e.target.value)} />
      </label>
    </>
  );
}

// "Send later": what is in the composer, said at a time of its author's choosing
export function LaterPanel({ base, draft, onSent, onClose }: { base: string; draft: string; onSent: () => void; onClose: () => void }) {
  const t = useT();
  const ref = usePopover(onClose);
  const [when, setWhen] = useState("");
  const [said, setSaid] = useState("");
  const send = async () => {
    if (!draft.trim()) return setSaid(t("write the message first"));
    if (!when) return setSaid(t("choose a time"));
    try {
      const res = await apiFetch(`${base}/scheduled`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: draft, sendAt: new Date(when).toISOString() }),
      });
      if (res.ok) return onSent();
      setSaid((await res.json().catch(() => null))?.error ?? t("that did not work"));
    } catch {
      setSaid(t("the connection dropped"));
    }
  };
  return (
    <Sheet onClose={onClose}>
    <div className="popover panel-form" ref={ref} role="dialog" aria-label={t("Send later")}>
      <h2>{t("Send later")}</h2>
      <p className="quiet">{t("What is written below is said at the time you choose, in your name. Until then it waits under Later, where it can be let go.")}</p>
      <WhenField value={when} onChange={setWhen} />
      <button type="button" className="button small" onClick={send}>
        {t("Keep it for then")}
      </button>
      {said && (
        <p className="error" role="alert">
          {refused(t, said)}
        </p>
      )}
    </div>
    </Sheet>
  );
}

// "Ask the room": a question with two to ten choices
export function AskPanel({ base, onAsked, onClose }: { base: string; onAsked: () => void; onClose: () => void }) {
  const t = useT();
  const ref = usePopover(onClose);
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", "", ""]);
  const [multiple, setMultiple] = useState(false);
  const [said, setSaid] = useState("");
  const ask = async () => {
    try {
      const res = await apiFetch(`${base}/polls`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question, options, multiple }),
      });
      if (res.ok) return onAsked();
      setSaid((await res.json().catch(() => null))?.error ?? t("that did not work"));
    } catch {
      setSaid(t("the connection dropped"));
    }
  };
  return (
    // not a form: it opens inside the composer's, and a form in a form is
    // dropped by the browser, leaving its button to send the message
    <Sheet onClose={onClose}>
    <div
      className="popover panel-form"
      ref={ref}
      role="dialog"
      aria-label={t("Ask the room")}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          ask();
        }
      }}
    >
      <h2>{t("Ask the room")}</h2>
      <label>
        {t("The question")}
        <input type="text" value={question} maxLength={500} onChange={(e) => setQuestion(e.target.value)} autoFocus />
      </label>
      {options.map((value, i) => (
        <label key={i}>
          {t("Choice {n}", { n: i + 1 })}
          <input
            type="text"
            value={value}
            maxLength={120}
            onChange={(e) => {
              const next = options.map((o, j) => (j === i ? e.target.value : o));
              // a line to write the next one in, up to ten
              setOptions(i === next.length - 1 && e.target.value && next.length < 10 ? [...next, ""] : next);
            }}
          />
        </label>
      ))}
      <label className="tick">
        <input type="checkbox" checked={multiple} onChange={(e) => setMultiple(e.target.checked)} /> {t("more than one choice may be made")}
      </label>
      <button type="button" className="button small" onClick={ask}>
        {t("Ask")}
      </button>
      {said && (
        <p className="error" role="alert">
          {refused(t, said)}
        </p>
      )}
    </div>
    </Sheet>
  );
}
