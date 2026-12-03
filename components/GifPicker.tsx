import { useEffect, useState } from "react";
import type { Gif, GifResults } from "@/.borgo/api-types";
import { usePopover } from "@/components/EmojiPicker";

// the pictures come from this app's own address: only the server talks to
// the gif service, with the key it keeps
export function GifPicker({ onPick, onClose }: { onPick: (gif: Gif) => void; onClose: () => void }) {
  const ref = usePopover(onClose);
  const [query, setQuery] = useState("");
  const [state, setState] = useState<{ loading: boolean; enabled: boolean; gifs: Gif[]; error: string }>({ loading: true, enabled: true, gifs: [], error: "" });

  useEffect(() => {
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/gifs?q=${encodeURIComponent(query.trim())}`);
        if (stale) return;
        if (!res.ok) return setState({ loading: false, enabled: true, gifs: [], error: (await res.json().catch(() => null))?.error ?? "the search failed" });
        const found: GifResults = await res.json();
        setState({ loading: false, enabled: found.enabled, gifs: found.gifs ?? [], error: "" });
      } catch {
        if (!stale) setState({ loading: false, enabled: true, gifs: [], error: "the connection dropped" });
      }
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query]);

  return (
    <div className="popover gif-picker" ref={ref} role="dialog" aria-label="Pick a gif">
      {state.enabled ? (
        <>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search for a gif" aria-label="Search gifs" autoFocus />
          {state.error ? (
            <p className="error pad">{state.error}</p>
          ) : state.loading ? (
            <p className="quiet pad">looking…</p>
          ) : state.gifs.length === 0 ? (
            <p className="quiet pad">Nothing moves by that name.</p>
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
          Gif search is switched off on this server: it needs a <code>GIPHY_API_KEY</code>. A gif you drop or paste here is sent like any
          other picture, and it moves.
        </p>
      )}
    </div>
  );
}
