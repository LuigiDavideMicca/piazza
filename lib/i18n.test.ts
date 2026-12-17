import { describe, expect, test } from "bun:test";
import { refused, type Translate } from "./i18n";
import { forBrowser, forServer } from "../scripts/tables";
import { tables } from "../locales";

// a translator over a table of its own, as useT() makes one over the page's
const over = (table: Record<string, string>): Translate =>
  Object.assign((text: string, vars?: Record<string, string | number>) => {
    const words = table[text] ?? text;
    return vars ? words.replace(/\{(\w+)\}/g, (whole, name) => (name in vars ? String(vars[name]) : whole)) : words;
  }, { table });

const it = over({
  "sign in to continue": "accedi per continuare",
  "at least {n} characters": "almeno {n} caratteri",
  "up to {n} addresses at once": "fino a {n} indirizzi alla volta",
  "these do not look like email addresses: {addresses}": "questi non sembrano indirizzi email: {addresses}",
  "{what}. Try again {when}": "{what}. Riprova {when}",
  "too many attempts": "troppi tentativi",
  "in {n} minutes": "tra {n} minuti",
  "in a moment": "tra un momento",
  "you are already in {workspace}": "sei già in {workspace}",
});

describe("refused", () => {
  test("a refusal that is a key is its translation", () => {
    expect(refused(it, "sign in to continue")).toBe("accedi per continuare");
  });
  test("a refusal with a number the server chose is translated with the number in its place", () => {
    expect(refused(it, "at least 12 characters")).toBe("almeno 12 caratteri");
    expect(refused(it, "up to 100 addresses at once")).toBe("fino a 100 indirizzi alla volta");
  });
  test("what fills a mark is kept as it came, unless it is words of ours", () => {
    expect(refused(it, "these do not look like email addresses: a@b, c d")).toBe("questi non sembrano indirizzi email: a@b, c d");
    expect(refused(it, "you are already in Acme")).toBe("sei già in Acme");
    expect(refused(it, "too many attempts. Try again in 5 minutes")).toBe("troppi tentativi. Riprova tra 5 minuti");
    expect(refused(it, "too many attempts. Try again in a moment")).toBe("troppi tentativi. Riprova tra un momento");
  });
  test("a refusal no table knows stays in English", () => {
    expect(refused(it, "the server is on fire")).toBe("the server is on fire");
    expect(refused(over({}), "at least 12 characters")).toBe("at least 12 characters");
  });
  test("every language's table turns the api's composed refusals back into its own words", () => {
    for (const [code, table] of Object.entries(tables)) {
      const t = over(table);
      if (!("at least {n} characters" in table)) continue;
      const out = refused(t, "at least 10 characters");
      expect(out, code).toContain("10");
      expect(out, code).not.toBe("at least 10 characters");
    }
  });
});

describe("the tables as they are written", () => {
  test("for the browser: a script that sets the language and its words", () => {
    const script = forBrowser("it", { Send: "Invia" });
    const window: Record<string, unknown> = {};
    new Function("window", script)(window);
    expect(window.__piazzaLocale).toBe("it");
    expect(window.__piazzaWords).toEqual({ Send: "Invia" });
  });
  test("for the server: plain json of strings, keys in order, so the same words make the same file", () => {
    const a = forServer({ b: "2", a: "1", "{n} days": "{n} giorni" });
    const b = forServer({ "{n} days": "{n} giorni", a: "1", b: "2" });
    expect(a).toBe(b);
    expect(Object.keys(JSON.parse(a))).toEqual(["a", "b", "{n} days"]);
    expect(JSON.parse(forServer({ ok: "sì", odd: 3 as unknown as string }))).toEqual({ ok: "sì" });
  });
  test("every language piazza speaks has a table for the server", () => {
    expect(Object.keys(tables).sort()).toEqual(["af", "de", "es", "fr", "it", "ja", "ko", "pt", "ru", "zh"]);
    for (const table of Object.values(tables)) expect(Object.keys(JSON.parse(forServer(table))).length).toBeGreaterThan(500);
  });
});
