import { useEffect, useState } from "react";
import type { Gif, GifResults } from "@/.borgo/api-types";
import { usePopover } from "@/components/EmojiPicker";
import { parts, refused, useT } from "@/lib/i18n";
import { byTouch } from "@/lib/viewport";
import { Sheet } from "./Sheet";

// the pictures come from this app's own address: only the server talks to
// the gif service, with the key it keeps
export function GifPicker({ onPick, onClose }: { onPick: (gif: Gif) => void; onClose: () => void }) {
  const t = useT();
  const ref = usePopover(onClose);
  const [query, setQuery] = useState("");
  const [state, setState] = useState<{ loading: boolean; enabled: boolean; gifs: Gif[]; error: string }>({ loading: true, enabled: true, gifs: [], error: "" });

  useEffect(() => {
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/gifs?q=${encodeURIComponent(query.trim())}`);
        if (stale) return;
        if (!res.ok) return setState({ loading: false, enabled: true, gifs: [], error: (await res.json().catch(() => null))?.error ?? t("the search failed") });
        const found: GifResults = await res.json();
        setState({ loading: false, enabled: found.enabled, gifs: found.gifs ?? [], error: "" });
      } catch {
        if (!stale) setState({ loading: false, enabled: true, gifs: [], error: t("the connection dropped") });
      }
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query]);

  return (
    <Sheet onClose={onClose}>
    <div className="popover gif-picker" ref={ref} role="dialog" aria-label={t("Pick a gif")}>
      {state.enabled ? (
        <>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Search for a gif")} aria-label={t("Search gifs")} autoFocus={!byTouch()} />
          {state.error ? (
            <p className="error pad">{refused(t, state.error)}</p>
          ) : state.loading ? (
            <p className="quiet pad">{t("looking…")}</p>
          ) : state.gifs.length === 0 ? (
            <p className="quiet pad">{t("Nothing moves by that name.")}</p>
          ) : (
            <div className="gif-grid">
              {state.gifs.map((gif) => (
                <button key={gif.id} type="button" onClick={() => onPick(gif)} title={gif.title}>
                  <img src={gif.preview} alt={gif.title} loading="lazy" width={gif.width || undefined} height={gif.height || undefined} />
                </button>
              ))}
            </div>
          )}
          <p className="attribution">Powered by GIPHY</p>
        </>
      ) : (
        <p className="quiet pad">
          {parts(t("Gif search is switched off on this server: it needs a {key}. A gif you drop or paste here is sent like any other picture, and it moves."), {
            key: <code>GIPHY_API_KEY</code>,
          })}
        </p>
      )}
    </div>
    </Sheet>
  );
}
