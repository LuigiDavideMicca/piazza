import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { LoaderContext } from "borgo-framework";
import { LocaleProvider, isLocale, provideTables, translator, type Locale } from "@/lib/i18n";
import { useLaunchQueue } from "@/lib/desktop";
import { OFFLINE_WORDS, useLaunch, type Launched } from "@/lib/launch";
import { DEFAULT_LOOK, LookProvider, lookAttributes, lookOf, useLookEvents, type Look } from "@/lib/look";

// the language of every page under this layout, as borgo's front decided it
// (i18n.ts): what the person chose, what this browser was told, or what it
// asks for. The loader runs on the server only, and is what hands the
// server every language's words
export async function loader({ lang, session }: LoaderContext) {
  // asked for here and not at the top of the file: an import up there stays
  // in what the browser downloads when the loader is taken out of it, and
  // with it every language there is
  provideTables((await import("@/locales")).tables);
  // and who is signed in, for what every launch does in the browser (lib/launch.ts)
  const launched: Launched = session ? { userId: session.userId, sid: session.sid ?? "" } : null;
  // and how they want piazza to look, drawn by the server so that the first
  // paint is already theirs (api/look.go). The theme is borgo's, and is on
  // <html> already; the density and the contrast are written here
  const look = session ? lookOf(await (await import("@/.borgo/go")).go.lookOf(session.userId).catch(() => null)) : DEFAULT_LOOK;
  return { locale: isLocale(lang) ? lang : "en", launched, look };
}

export default function RootLayout({ children, locale, launched, look: drawn }: { children: ReactNode; locale: Locale; launched?: Launched; look?: Look }) {
  const t = translator(locale);
  // what the settings, or another tab or device of the same person, chose since
  const [look, setLook] = useState(() => lookOf(drawn));
  useEffect(() => setLook(lookOf(drawn)), [drawn?.theme, drawn?.density, drawn?.contrast]);
  useLookEvents(useCallback((next: Look) => setLook(next), []));
  // opened again from outside on a desk: a link, a shortcut, a shared page (lib/desktop.ts)
  useLaunchQueue();
  const [offered, dismiss] = useLaunch(launched ?? null, { "@lang": locale, ...Object.fromEntries(OFFLINE_WORDS.map((words) => [words, t(words)])) });
  useEffect(() => {
    // the document says which language it is in, for whoever reads it aloud
    document.documentElement.lang = locale;
    // the words in this tab are another language's - it was changed in
    // settings, or in another tab: the page is loaded again with its own
    if ((window.__piazzaLocale ?? "en") !== locale) location.reload();
  }, [locale]);
  return (
    <LocaleProvider locale={locale}>
      {/* this language's words, before the page's own script runs. English is in the code */}
      {locale !== "en" && <script src={`/locales/${locale}.js`} />}
      <LookProvider value={look}>
        {/* the title bar of the installed app on a desk, where it draws its own
            (window-controls-overlay): a strip that moves the window, over the
            sky of the page, and nothing to press under the window's buttons */}
        <div className="titlebar" aria-hidden="true" />
        <div className="piazza" {...lookAttributes(look)}>
          {children}
        </div>
      </LookProvider>
      {/* an iPhone tapped on a notification and opened nothing: what it was about, one touch away */}
      {offered && (
        <div className="offered" role="status">
          <a href={offered.url} onClick={dismiss}>
            <strong>{offered.title}</strong>
            <span>{t("Open it")}</span>
          </a>
          <button type="button" className="ghost" onClick={dismiss} aria-label={t("Close")}>
            ×
          </button>
        </div>
      )}
    </LocaleProvider>
  );
}
