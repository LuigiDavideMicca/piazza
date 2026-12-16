import { useEffect, useRef } from "react";
import { useHeldFocus } from "@/components/EmojiPicker";
import { useT } from "@/lib/i18n";

const KEYS: Array<[string[], string]> = [
  [["Ctrl", "K"], "Go to a room or a person"],
  [["?"], "This list"],
  [["Enter"], "Send what is written"],
  [["Shift", "Enter"], "A new line in the message"],
  [["↑"], "Edit the last thing you said, from an empty message"],
  [["@"], "Name somebody, a group, or the room"],
  [[":name:"], "An emoji by its name, like :tada:"],
  [["/"], "A command, at the start of a message: your status, the room, a question, a reminder"],
  [["Tab"], "Take the suggestion"],
  [["Esc"], "Close what is open, or stop answering"],
  [["Shift", "Esc"], "Mark every room of the workspace read"],
];

// Every key that does something here, in one place: opened with ? from
// anywhere that is not a place to type.
export function Shortcuts({ onClose }: { onClose: () => void }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  useHeldFocus(box);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="lightbox shortcuts" role="dialog" aria-modal="true" aria-label={t("Keyboard shortcuts")} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="panel" ref={box}>
        <h2>{t("Keys")}</h2>
        <dl>
          {KEYS.map((entry) => {
            const keys = entry[0];
            const what = entry[entry.length - 1] as string;
            return (
              <div key={what}>
                <dt>
                  {keys.map((k) => (
                    <kbd key={k}>{k}</kbd>
                  ))}
                </dt>
                <dd>{t(what)}</dd>
              </div>
            );
          })}
        </dl>
        <button type="button" className="button small" onClick={onClose}>
          {t("Close")}
        </button>
      </div>
    </div>
  );
}
