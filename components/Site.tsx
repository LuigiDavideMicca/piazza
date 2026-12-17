import type { ReactNode } from "react";
import { SkipLink } from "@/components/bits";
import { Sky, Skyline, type Villager } from "@/components/Skyline";
import { LOCALES, parts, useLocale, useT, type Locale } from "@/lib/i18n";
import { AUTHOR, AUTHOR_URL, BORGO, REPO, SPONSOR_URL } from "@/lib/links";

// a village that is always a little awake, for the pages nobody is signed in on
export const TOWNSFOLK: Villager[] = Array.from({ length: 22 }, (_, i) => ({
  id: i + 1,
  name: "",
  online: [0, 1, 3, 4, 7, 8, 12, 15, 18].includes(i),
}));

// The language of the pages, chosen where anybody can: eleven links, each in
// its own language, behind the name of the one in use. Links and nothing
// else - they work with no script, by keyboard, and read aloud - to an
// address that keeps the choice in a cookie and comes back (api/tongue.go).
export function LanguagePicker() {
  const t = useT();
  const locale = useLocale();
  return (
    <details className="lang-pick">
      {/* the two letters a narrow header shows are drawn, not written: the
          button's one name is the language's, and the letters are not read
          as a second, different one (WCAG 2.5.3) */}
      <summary aria-label={`${t("Language")}: ${LOCALES[locale]}`}>
        <span className="lang-code" aria-hidden="true" data-code={locale.toUpperCase()} />
        <span className="lang-name" aria-hidden="true">
          {LOCALES[locale]}
        </span>
      </summary>
      <ul aria-label={t("Language")}>
        {(Object.keys(LOCALES) as Locale[]).map((code) => (
          <li key={code}>
            {/* a whole new page, in another language: target keeps it the browser's
                own to follow - never fetched ahead, never taken by the router */}
            <a href={`/api/language?to=${code}`} target="_top" lang={code} hrefLang={code} rel="nofollow" aria-current={code === locale ? "true" : undefined}>
              {LOCALES[code]}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function SiteHeader({ children }: { children?: ReactNode }) {
  const t = useT();
  return (
    <header className="site-head">
      <a href="/" className="brand">
        <img src="/logo.svg" alt="" width={34} height={34} />
        piazza
      </a>
      <nav>
        <LanguagePicker />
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
      <SkipLink />
      <div className="plaza-sky">
        <Sky />
        <Skyline people={TOWNSFOLK} />
      </div>
      <SiteHeader>{nav}</SiteHeader>
      <main id="content" tabIndex={-1} className={wide === "full" ? "card wide full" : wide ? "card wide" : "card"} lang={lang}>
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
