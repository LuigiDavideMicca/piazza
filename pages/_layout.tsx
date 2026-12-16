import { useEffect, type ReactNode } from "react";
import type { LoaderContext } from "borgo-framework";
import { LocaleProvider, isLocale, provideTables, translator, type Locale } from "@/lib/i18n";
import { OFFLINE_WORDS, useLaunch, type Launched } from "@/lib/launch";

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
  return { locale: isLocale(lang) ? lang : "en", launched };
}

export default function RootLayout({ children, locale, launched }: { children: ReactNode; locale: Locale; launched?: Launched }) {
  const t = translator(locale);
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
      <div className="piazza">{children}</div>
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
