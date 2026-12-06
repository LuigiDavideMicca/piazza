import type { Head, HeadContext } from "borgo-framework";
import { isLocale, translator, type Locale, type Translate } from "@/lib/i18n";
import { workspaceName } from "@/lib/format";

// The language a page is written in: what the root layout's loader picked.
// A head reads it there, so the server writes it on <html> and in the title
// before any script has run, for a screen reader and for a browser's tab.
export function localeOf(context: HeadContext | undefined): Locale {
  const picked = context?.layouts[0]?.locale;
  return isLocale(picked) ? picked : "en";
}

// what a head function of piazza is given to write with
export type Said = { t: Translate; lang: Locale; workspace: string };

// export const head = titled(({ t }) => t("Log in"));
// the title is what the function returns, then the name of the place:
// "piazza", or with `in: "workspace"` the workspace the page is shown in
export function titled<Props = unknown>(title: (tools: Said, props: Props) => string, options: { in?: "workspace"; more?: (props: Props, tools: Said) => Omit<Head, "title" | "lang"> } = {}) {
  return (props: Props, context: HeadContext): Head => {
    const lang = localeOf(context);
    const workspace = context ? workspaceName(context) : "piazza";
    const tools: Said = { t: translator(lang), lang, workspace };
    const words = title(tools, props);
    const place = options.in === "workspace" ? workspace : "piazza";
    return { ...(options.more ? options.more(props, tools) : {}), title: `${words} · ${place}`, lang };
  };
}
