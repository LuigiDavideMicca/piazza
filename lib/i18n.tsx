import { createContext, useContext, type ReactNode } from "react";

// piazza in more than one language. The words in the code are English and
// are their own key: a sentence nobody has translated yet is shown as it is
// written, never as a code. A language is a table from those sentences to
// its own.
export const LOCALES = {
  en: "English",
  it: "Italiano",
  es: "Español",
  pt: "Português",
  ru: "Русский",
  zh: "中文",
  ja: "日本語",
  ko: "한국어",
  af: "Afrikaans",
} as const;
export type Locale = keyof typeof LOCALES;

// for a cached page: the languages it is kept in, one shared copy for each.
// English first: it is what a browser that asks for none of them is given
export const SPOKEN = Object.keys(LOCALES);

// Where the words are. The server holds every language, handed over by
// the root layout's loader - server-only code, so the tables stay out of
// what a browser downloads. A browser holds one: the file its page loaded
// before anything else ran, public/locales/<code>.js.
let server: Record<string, Record<string, string>> = {};
export function provideTables(tables: Record<string, Record<string, string>>) {
  server = tables;
}

declare global {
  interface Window {
    __piazzaLocale?: string;
    __piazzaWords?: Record<string, string>;
  }
}

const tableOf = (locale: Locale): Record<string, string> => {
  if (typeof window === "undefined") return server[locale] ?? {};
  return window.__piazzaLocale === locale ? (window.__piazzaWords ?? {}) : {};
};

export const isLocale = (value: unknown): value is Locale => typeof value === "string" && value in LOCALES;

// what somebody chose, or else the first language their browser asks for
// that piazza speaks, or else English
export function pickLocale(chosen: unknown, acceptLanguage: string | null): Locale {
  if (isLocale(chosen)) return chosen;
  for (const part of (acceptLanguage ?? "").split(",")) {
    const tag = part.split(";")[0].trim().toLowerCase().split("-")[0];
    if (isLocale(tag)) return tag;
  }
  return "en";
}

type Vars = Record<string, string | number>;

// {name} in a sentence is filled from vars; a name with nothing to fill it stays as written
const fill = (text: string, vars?: Vars) => (vars ? text.replace(/\{(\w+)\}/g, (whole, name) => (name in vars ? String(vars[name]) : whole)) : text);

export type Translate = (text: string, vars?: Vars) => string;

export const translator = (locale: Locale): Translate => {
  const table = tableOf(locale);
  return (text, vars) => fill(table[text] ?? text, vars);
};

const LocaleContext = createContext<Locale>("en");

export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export const useLocale = () => useContext(LocaleContext);

// const t = useT();  t("Send")  t("{n} people chose", { n })
export function useT(): Translate {
  return translator(useContext(LocaleContext));
}

// What the api said when it refused, in this language. The api's words are
// their own key, but one refusal carries a number the server chose - the
// fewest characters of a password, PASSWORD_MIN_LENGTH - and is translated
// with the number in its place.
export function refused(t: Translate, words: string): string {
  const short = /^at least (\d+) characters$/.exec(words);
  return short ? t("at least {n} characters", { n: Number(short[1]) }) : t(words);
}

// a length of time given in minutes, in the largest unit it is a whole number of
export function lasting(t: Translate, minutes: number): string {
  if (minutes % 1440 === 0) return minutes === 1440 ? t("a day") : t("{n} days", { n: minutes / 1440 });
  if (minutes % 60 === 0) return minutes === 60 ? t("an hour") : t("{n} hours", { n: minutes / 60 });
  return t("{n} minutes", { n: minutes });
}

// A sentence with something in the middle of it that is not text - a link,
// a name in bold - is translated whole, with a mark where each piece goes:
//
//   parts(t("Add an account by {link}, or by typing this key:"), { link: <a href={uri}>{t("this link")}</a> })
//
// so that a language that puts the pieces in another order can.
export function parts(text: string, nodes: Record<string, ReactNode>): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(/\{(\w+)\}/g)) {
    if (!(match[1] in nodes)) continue;
    const at = match.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    out.push(<span key={key++}>{nodes[match[1]]}</span>);
    last = at + match[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
