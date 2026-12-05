import { useEffect, type ReactNode } from "react";
import type { LoaderContext } from "borgo-framework";
import { LocaleProvider, pickLocale, provideTables, type Locale } from "@/lib/i18n";

// the language of every page under this layout: what the person chose, or
// what their browser asks for. The loader runs on the server only, and is
// what hands the server every language's words
export async function loader({ request, session }: LoaderContext) {
  // asked for here and not at the top of the file: an import up there stays
  // in what the browser downloads when the loader is taken out of it, and
  // with it every language there is
  provideTables((await import("@/locales")).tables);
  return { locale: pickLocale(session?.lang, request.headers.get("accept-language")) };
}

export default function RootLayout({ children, locale }: { children: ReactNode; locale: Locale }) {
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
    </LocaleProvider>
  );
}
