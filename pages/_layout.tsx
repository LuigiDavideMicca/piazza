import { useEffect, type ReactNode } from "react";
import type { LoaderContext } from "borgo-framework";
import { LocaleProvider, pickLocale, type Locale } from "@/lib/i18n";

// the language of every page under this layout: what the person chose, or
// what their browser asks for
export function loader({ request, session }: LoaderContext) {
  return { locale: pickLocale(session?.lang, request.headers.get("accept-language")) };
}

export default function RootLayout({ children, locale }: { children: ReactNode; locale: Locale }) {
  // the document says which language it is in, for whoever reads it aloud
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return (
    <LocaleProvider locale={locale}>
      <div className="piazza">{children}</div>
    </LocaleProvider>
  );
}
