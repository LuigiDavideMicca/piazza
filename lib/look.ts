import { createContext, useContext, useEffect } from "react";
import { setTheme } from "borgo-framework";
import type { Look } from "@/.borgo/api-types";

// How piazza looks to its person (api/look.go): the theme, which is
// borgo's (theme.ts: the cookie borgo_theme and <html data-theme>); and the
// density and the contrast, which are piazza's, written on the frame of
// every page (pages/_layout.tsx) as data-density and data-contrast, where
// style.scss reads them. All three are a setting of the account.
//
// The theme of the hour - dark at night, light by day, everybody's until
// they choose another - is none of borgo's three words: it is no
// borgo_theme cookie at all, which borgo paints as its default, "system",
// and public/phase.js follows the hour over that with data-paper on <html>.

export type { Look };

export const DEFAULT_LOOK: Look = { theme: "hour", density: "comfortable", contrast: "system" };

const THEMES = ["hour", "light", "dark", "system"] as const;
const DENSITIES = ["comfortable", "compact"] as const;
const CONTRASTS = ["system", "more"] as const;

// a look as the server or an event said it, every part of it one piazza
// knows: what is not, is the default's. Nothing read off the wire is
// written on the page before it is one of the words
export function lookOf(value: unknown): Look {
  const said = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const pick = <T extends string>(word: unknown, words: readonly T[], fallback: T): T => (words.includes(word as T) ? (word as T) : fallback);
  return {
    theme: pick(said.theme, THEMES, DEFAULT_LOOK.theme),
    density: pick(said.density, DENSITIES, DEFAULT_LOOK.density),
    contrast: pick(said.contrast, CONTRASTS, DEFAULT_LOOK.contrast),
  };
}

// what the frame says on itself, for style.scss
export const lookAttributes = (look: Look) => ({ "data-density": look.density, "data-contrast": look.contrast });

export const sameLook = (a: Look, b: Look) => a.theme === b.theme && a.density === b.density && a.contrast === b.contrast;

// The event a tab says a new look with, to the frame that draws it: the
// settings after a choice, and the frame of the workspace when another tab
// or device of the same person chose (the "look" event of the api)
export const LOOK_EVENT = "piazza:look";

// borgo's cookie, THEME_COOKIE in borgo-framework's theme.ts
const THEME_COOKIE = "borgo_theme";

// paints a look in this tab: the theme through borgo, which writes its
// cookie and <html>; the rest by the frame, told by the event.
//
// The hour's is borgo's default with no cookie: borgo has no way to take a
// choice back (FRICTION F43), so it is painted as "system" - which tells
// this browser's other tabs too - and the cookie that wrote is taken away
// at once, before any other tab hears it; phase.js then follows the hour
export function showLook(look: Look) {
  if (typeof document === "undefined") return;
  if (look.theme === "hour") {
    const held = document.cookie.split(";").some((part) => part.split("=")[0].trim() === THEME_COOKIE);
    if (held || document.documentElement.getAttribute("data-theme") !== "system") {
      setTheme("system");
      document.cookie = `${THEME_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0${location.protocol === "https:" ? "; Secure" : ""}`;
    }
    window.piazzaPhase?.paint();
  } else if (document.documentElement.getAttribute("data-theme") !== look.theme) {
    setTheme(look.theme);
  }
  window.dispatchEvent(new CustomEvent(LOOK_EVENT, { detail: look }));
}

// the look the frame was drawn in, for whoever wants to know it now
const LookContext = createContext<Look>(DEFAULT_LOOK);
export const LookProvider = LookContext.Provider;
export const useLook = () => useContext(LookContext);

// the frame keeps its look up to date with what the tab is told
export function useLookEvents(onLook: (look: Look) => void) {
  useEffect(() => {
    const told = (e: Event) => onLook(lookOf((e as CustomEvent).detail));
    window.addEventListener(LOOK_EVENT, told);
    return () => window.removeEventListener(LOOK_EVENT, told);
  }, [onLook]);
}
