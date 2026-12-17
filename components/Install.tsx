import { useEffect, useState } from "react";
import { useDesktopInstall } from "@/lib/desktop";
import { INSTALL_WORDS, installSteps, iosBrowser, isStandalone, type IosBrowser } from "@/lib/device";
import { useT } from "@/lib/i18n";

// On an iPhone or an iPad a tab cannot notify, whatever browser it is a tab
// of: notifications come with the Home Screen. So a tab there is not told
// "this browser has no notifications" - it is told how to put piazza on the
// Home Screen, in the words of the browser it is in, and of the other one
// most people have.

export function InstallSteps({ browser }: { browser: IosBrowser }) {
  const t = useT();
  // the browser this is first; then Safari or Chrome, whichever it is not
  const others: IosBrowser[] = (["safari", "chrome"] as IosBrowser[]).filter((b) => b !== browser);
  return (
    <div className="install-steps">
      {[browser, ...others].map((b, i) => (
        <details key={b} open={i === 0}>
          <summary>{t(INSTALL_WORDS[b])}</summary>
          <ol>
            {installSteps(b).map((step) => (
              <li key={step}>{t(step)}</li>
            ))}
          </ol>
        </details>
      ))}
    </div>
  );
}

const HINT = "piazza-install-hint";

// on the list of workspaces: said once, put away by a touch, and never
// shown to somebody who already opened piazza from the Home Screen
export function InstallHint() {
  const t = useT();
  const [browser, setBrowser] = useState<IosBrowser | null>(null);
  useEffect(() => {
    try {
      if (localStorage.getItem(HINT) === "off") return;
    } catch {}
    if (!isStandalone()) setBrowser(iosBrowser());
  }, []);
  if (!browser) return null;
  const close = () => {
    try {
      localStorage.setItem(HINT, "off");
    } catch {}
    setBrowser(null);
  };
  return (
    <aside className="install-hint" aria-label={t("Add piazza to the Home Screen")}>
      <div className="install-hint-head">
        <strong>{t("Add piazza to the Home Screen")}</strong>
        <button type="button" className="ghost" onClick={close} aria-label={t("Close")}>
          ×
        </button>
      </div>
      <p className="quiet">{t("On an iPhone or an iPad, piazza can notify you and show how much waits on its icon only once it is on the Home Screen. It takes a moment:")}</p>
      <InstallSteps browser={browser} />
    </aside>
  );
}

// ---- on a desk --------------------------------------------------------------
// Chrome and Edge offer to install piazza as an app of its own, with a
// window, an icon in the taskbar or the Dock and a number on it; Safari on a
// Mac adds it to the Dock from its File menu. Said where it can be done, by
// the browser it is done in (lib/desktop.ts), and nowhere else.

const DESK_HINT = "piazza-desk-hint";

export function DesktopInstall({ hint = false }: { hint?: boolean }) {
  const t = useT();
  const { way, install } = useDesktopInstall();
  const [put, setPut] = useState(false);
  const [away, setAway] = useState(true);
  useEffect(() => {
    if (!hint) return setAway(false);
    try {
      setAway(localStorage.getItem(DESK_HINT) === "off");
    } catch {
      setAway(false);
    }
  }, [hint]);
  if (way === "none" || away || put) return null;
  const close = () => {
    try {
      localStorage.setItem(DESK_HINT, "off");
    } catch {}
    setAway(true);
  };
  const words = (
    <p className="quiet">
      {t("A window of its own, an icon in the taskbar or the Dock with a number on it, and web+piazza links that open in it. Notifications reach it through your browser's push service, sealed for this browser alone.")}
    </p>
  );
  const action =
    way === "prompt" ? (
      <button type="button" className="button small" onClick={() => void install().then((done) => done && setPut(true))}>
        {t("Install piazza")}
      </button>
    ) : (
      <ol className="desk-steps">
        <li>{t("In Safari's menu bar, choose File, then Add to Dock.")}</li>
        <li>{t("Keep the name, and choose Add.")}</li>
      </ol>
    );
  if (!hint) {
    return (
      <div className="install-here" id="desktop">
        <p>
          <strong>{t("piazza on this computer")}</strong>
        </p>
        {words}
        {action}
      </div>
    );
  }
  return (
    <aside className="install-hint" aria-label={t("piazza on this computer")}>
      <div className="install-hint-head">
        <strong>{t("piazza on this computer")}</strong>
        <button type="button" className="ghost" onClick={close} aria-label={t("Close")}>
          ×
        </button>
      </div>
      {words}
      {action}
    </aside>
  );
}
