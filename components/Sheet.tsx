import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useT } from "@/lib/i18n";
import { Icon } from "./bits";

const PHONE = "(max-width: 820px)";

// a screen narrow enough that what opens over the page is a sheet
export function usePhone() {
  // what uses this is only ever drawn after a tap, never by the server
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(PHONE).matches);
  useEffect(() => {
    const media = window.matchMedia(PHONE);
    const tell = () => setPhone(media.matches);
    tell();
    media.addEventListener("change", tell);
    return () => media.removeEventListener("change", tell);
  }, []);
  return phone;
}

// What opens over the page. On a desk it stays where it is written, beside
// the thing that opened it. On a phone it is a sheet from the bottom of the
// screen, and it is drawn at the end of the document, not where it was
// written: inside a room it sat in a list that scrolls, and a phone's
// browser cut it to that list or placed it by it, which left a sheet half
// off the screen with nothing to close it by. Out here nothing above it can
// clip it or move it. It has a back that takes the taps meant to put it
// away, so they do not land on the page under it, and a button that closes
// it for whoever does not think of tapping beside.
export function Sheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const phone = usePhone();
  const t = useT();
  if (!phone) return <>{children}</>;
  const close = (e: { stopPropagation: () => void }) => {
    // drawn elsewhere, but still inside the message or the field as far as
    // their own handlers are told: a tap here is not a tap on them
    e.stopPropagation();
    onClose();
  };
  return createPortal(
    <div className="piazza sheet-layer" onClick={(e) => e.stopPropagation()}>
      <div className="sheet-back" onClick={close} />
      <div className="sheet-frame">
        <div className="sheet-head">
          <span className="sheet-grip" aria-hidden="true" />
          <button type="button" className="ghost sheet-close" onClick={close} aria-label={t("Close")} title={t("Close")}>
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
