import { defineI18n } from "borgo-framework";
import { SPOKEN } from "./lib/i18n";

// The language of every page, decided by borgo's front once per request
// and read by the pages as their loader's lang. No address names a
// language: /w/acme is the same workspace in whatever language its reader
// chose. In this order:
//
// 1. what the person signed in chose in their settings - api/tongue.go
//    hands it to the front with borgo.SetLanguage, from their session;
// 2. the cookie piazza_lang, the choice a visitor made in the header of the
//    public pages (GET /api/language sets it);
// 3. the first language the browser asks for that piazza speaks;
// 4. English.
//
// The words themselves stay piazza's: locales/, the English sentence as its
// own key, shared with the letters the Go side writes (lang/). borgo's
// messages/ is not used, and no messages/ folder is read.
export const i18n = defineI18n({
  languages: SPOKEN,
  defaultLanguage: "en",
  localePrefix: "never",
  cookie: "piazza_lang",
});
