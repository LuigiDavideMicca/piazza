import { useEffect, useState } from "react";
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
