import { useEffect, useMemo, useRef, useState } from "react";
import { EMOJI, findEmoji, recentEmoji, rememberEmoji } from "@/lib/emoji";

// closes on Escape and on a click anywhere else: a popover that has to be
// dismissed by its own button is a dialog pretending
export function usePopover(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    // the click that opened it must not be the click that closes it
    const armed = setTimeout(() => document.addEventListener("mousedown", away), 0);
    document.addEventListener("keydown", key);
    return () => {
      clearTimeout(armed);
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", key);
    };
  }, [onClose]);
  return ref;
}

export function EmojiPicker({
  onPick,
  onClose,
  align = "left",
  ours,
}: {
  onPick: (glyph: string) => void;
  onClose: () => void;
  align?: "left" | "right";
  // the workspace's own, where text is being written: picked, one is its :name:
  ours?: { name: string; url: string }[];
}) {
  const ref = usePopover(onClose);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => setRecent(recentEmoji()), []);
  const found = useMemo(() => findEmoji(query), [query]);
  const pick = (glyph: string) => {
    rememberEmoji(glyph);
    onPick(glyph);
  };
  const grid = (glyphs: string[]) => (
    <div className="emoji-grid">
      {glyphs.map((glyph) => (
        <button key={glyph} type="button" onClick={() => pick(glyph)} aria-label={glyph}>
          {glyph}
        </button>
      ))}
    </div>
  );
  return (
    <div className={`popover emoji-picker align-${align}`} ref={ref} role="dialog" aria-label="Pick an emoji">
      <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search: wine, party, thanks…" aria-label="Search emoji" autoFocus />
      {query.trim() ? (
        found.length ? (
          grid(found.map((item) => item.glyph))
        ) : (
          <p className="quiet pad">Nothing by that name.</p>
        )
      ) : (
        <>
          <div className="emoji-tabs" role="tablist">
            {EMOJI.map((set, i) => (
              <button key={set.name} type="button" role="tab" aria-selected={i === tab} className={i === tab ? "on" : undefined} onClick={() => setTab(i)} title={set.name}>
                {set.icon}
              </button>
            ))}
          </div>
          {ours && ours.length > 0 && tab === 0 && (
            <>
              <h3>This workspace's</h3>
              <div className="emoji-grid">
                {ours.map((e) => (
                  <button key={e.name} type="button" onClick={() => onPick(`:${e.name}: `)} aria-label={`:${e.name}:`} title={`:${e.name}:`}>
                    <img src={e.url} alt="" width={22} height={22} loading="lazy" />
                  </button>
                ))}
              </div>
            </>
          )}
          {recent.length > 0 && tab === 0 && (
            <>
              <h3>Lately</h3>
              {grid(recent)}
              <h3>{EMOJI[0].name}</h3>
            </>
          )}
          {grid(EMOJI[tab].items.map((item) => item.glyph))}
        </>
      )}
    </div>
  );
}
