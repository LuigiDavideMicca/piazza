import type { ReactNode } from "react";
import { Sky, Skyline, type Villager } from "@/components/Skyline";
import { parts, useLocale, useT } from "@/lib/i18n";
import { AUTHOR, AUTHOR_URL, BORGO, REPO, SPONSOR_URL } from "@/lib/links";

// a village that is always a little awake, for the pages nobody is signed in on
export const TOWNSFOLK: Villager[] = Array.from({ length: 22 }, (_, i) => ({
  id: i + 1,
  name: "",
  online: [0, 1, 3, 4, 7, 8, 12, 15, 18].includes(i),
}));

export function SiteHeader({ children }: { children?: ReactNode }) {
  const t = useT();
  return (
    <header className="site-head">
      <a href="/" className="brand">
        <img src="/logo.svg" alt="" width={34} height={34} />
        piazza
      </a>
      <nav>
        {children ?? (
          <>
            <a href="/about" className="wide-only">
              {t("About")}
            </a>
            <a href="/login">{t("Log in")}</a>
            <a href="/signup" className="button small">
              {t("Open a workspace")}
            </a>
          </>
        )}
      </nav>
    </header>
  );
}

// the same on every page outside a workspace: what this is, whose it is, and
// the two pages a visitor is owed before they hand over an address
export function SiteFooter() {
  const t = useT();
  // said again here: the footer is in the reader's language also under a
  // page whose text is not
  const locale = useLocale();
  return (
    <footer className="site-foot" lang={locale}>
      <p>
        <a href="/about">{t("About")}</a> · <a href="/privacy">{t("Privacy")}</a> · <a href="/terms">{t("Terms")}</a> · <a href="/accessibility">{t("Accessibility")}</a> · <a href={REPO}>{t("Source")}</a> · <a href={SPONSOR_URL}>{t("Support it")}</a>
      </p>
      <p>
        {parts(t("piazza is free software, built on {borgo} by {author}."), { borgo: <a href={BORGO}>borgo</a>, author: <a href={AUTHOR_URL}>{AUTHOR}</a> })}
      </p>
    </footer>
  );
}

// the frame of every page outside a workspace: a card on the square
// lang: the language of what is inside, when it is not the page's - a
// page written in one language only, under a header in the reader's
export function Plaza({ children, nav, wide = false, lang }: { children: ReactNode; nav?: ReactNode; wide?: boolean | "full"; lang?: string }) {
  return (
    <div className="plaza">
      <div className="plaza-sky">
        <Sky />
        <Skyline people={TOWNSFOLK} />
      </div>
      <SiteHeader>{nav}</SiteHeader>
      <main className={wide === "full" ? "card wide full" : wide ? "card wide" : "card"} lang={lang}>
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
