import { useEffect, useMemo, useRef, useState } from "react";
import { EMOJI, findEmoji, ownName, recentEmoji, rememberEmoji } from "@/lib/emoji";
import { useT } from "@/lib/i18n";
import { byTouch } from "@/lib/viewport";
import { Sheet } from "./Sheet";

// closes on Escape and on a click anywhere else: a popover that has to be
// dismissed by its own button is a dialog pretending
export function usePopover(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: Event) => {
      const target = e.target as Element | null;
      if (!ref.current || ref.current.contains(target)) return;
      // as a sheet it has a back and a button of its own, which close it on
      // the click: closing on the touch would leave the click that follows to
      // land on whatever the page has under the finger
      if (target?.closest?.(".sheet-layer")) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    // the click that opened it must not be the click that closes it.
    // pointerdown, not mousedown: a finger on a part of the page that is
    // nothing to press sends no mouse event on ios, and what had opened
    // stayed open until its own button was found again
    const armed = setTimeout(() => document.addEventListener("pointerdown", away), 0);
    document.addEventListener("keydown", key);
    return () => {
      clearTimeout(armed);
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [onClose]);
  useHeldFocus(ref);
  return ref;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// What opens over the page holds the keyboard while it is open, and hands it
// back to whatever had it: Tab goes round inside, and closing puts the focus
// where it was - not at the top of the document, where a screen reader
// starts the page again.
export function useHeldFocus(ref: { current: HTMLElement | null }) {
  // what had the focus, read as the layer is first drawn: by the time an
  // effect runs, a field inside with autoFocus has already taken it
  const [opener] = useState(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  useEffect(() => {
    const before = opener;
    const box = ref.current;
    // something inside may have asked for the focus itself. Under a finger
    // a field is not given it unasked: the focus brings the keyboard up, over
    // the very thing that was just opened. The layer itself takes it there
    if (box && !box.contains(document.activeElement)) {
      const first = box.querySelector<HTMLElement>(FOCUSABLE);
      if (first && byTouch() && first.matches("input, textarea")) {
        box.tabIndex = -1;
        box.focus({ preventScroll: true });
      } else {
        first?.focus();
      }
    }
    const tab = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !box) return;
      const inside = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (inside.length === 0) return;
      const first = inside[0];
      const last = inside[inside.length - 1];
      const at = document.activeElement;
      if (!box.contains(at)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && at === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", tab);
    return () => {
      document.removeEventListener("keydown", tab);
      // only if the page did not move on to something else meanwhile
      if (before && document.contains(before) && (!document.activeElement || document.activeElement === document.body || box?.contains(document.activeElement))) {
        before.focus();
      }
    };
  }, []);
}

export function EmojiPicker({
  onPick,
  onClose,
  align = "left",
  ours,
  reacting = false,
}: {
  onPick: (glyph: string) => void;
  onClose: () => void;
  align?: "left" | "right";
  // the workspace's own. Picked where text is being written, one is its
  // :name: and a space after it; picked as a reaction, its :name: alone
  ours?: { name: string; url: string }[];
  reacting?: boolean;
}) {
  const t = useT();
  const ref = usePopover(onClose);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => setRecent(recentEmoji()), []);
  const pictures = useMemo(() => new Map((ours ?? []).map((e) => [e.name, e.url])), [ours]);
  const found = useMemo(() => findEmoji(query), [query]);
  const foundOurs = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^:|:$/g, "");
    return q ? (ours ?? []).filter((e) => e.name.includes(q)) : [];
  }, [query, ours]);
  const pick = (glyph: string) => {
    rememberEmoji(glyph);
    onPick(glyph);
  };
  const pickOurs = (name: string) => {
    rememberEmoji(`:${name}:`);
    onPick(reacting ? `:${name}:` : `:${name}: `);
  };
  // one of the workspace's own among the recent ones is shown only where
  // the workspace still has it: on a status, which is a glyph, never
  const button = (glyph: string) => {
    const name = ownName(glyph);
    if (name !== null) {
      const url = pictures.get(name);
      if (!url) return null;
      return (
        <button key={glyph} type="button" onClick={() => pickOurs(name)} aria-label={glyph} title={glyph}>
          <img src={url} alt="" width={22} height={22} loading="lazy" />
        </button>
      );
    }
    return (
      <button key={glyph} type="button" onClick={() => pick(glyph)} aria-label={glyph}>
        {glyph}
      </button>
    );
  };
  const grid = (glyphs: string[]) => <div className="emoji-grid">{glyphs.map(button)}</div>;
  const lately = recent.filter((glyph) => ownName(glyph) === null || pictures.has(ownName(glyph)!));
  return (
    <Sheet onClose={onClose}>
    <div className={`popover emoji-picker align-${align}`} ref={ref} role="dialog" aria-label={t("Pick an emoji")}>
      <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Search: wine, party, thanks…")} aria-label={t("Search emoji")} autoFocus={!byTouch()} />
      {query.trim() ? (
        found.length || foundOurs.length ? (
          grid([...foundOurs.map((e) => `:${e.name}:`), ...found.map((item) => item.glyph)])
        ) : (
          <p className="quiet pad">{t("Nothing by that name.")}</p>
        )
      ) : (
        <>
          <div className="emoji-tabs" role="tablist">
            {EMOJI.map((set, i) => (
              <button key={set.name} type="button" role="tab" aria-selected={i === tab} className={i === tab ? "on" : undefined} onClick={() => setTab(i)} title={t(set.name)}>
                {set.icon}
              </button>
            ))}
          </div>
          {ours && ours.length > 0 && tab === 0 && (
            <>
              <h3>{t("This workspace's")}</h3>
              {grid(ours.map((e) => `:${e.name}:`))}
            </>
          )}
          {lately.length > 0 && tab === 0 && (
            <>
              <h3>{t("Lately")}</h3>
              {grid(lately)}
              <h3>{t(EMOJI[0].name)}</h3>
            </>
          )}
          {grid(EMOJI[tab].items.map((item) => item.glyph))}
        </>
      )}
    </div>
    </Sheet>
  );
}
