import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { DEFAULT_LOOK, lookAttributes, lookOf, sameLook } from "./look";

describe("a look as the wire says it", () => {
  test("the words piazza knows are kept", () => {
    expect(lookOf({ theme: "dark", density: "compact", contrast: "more" })).toEqual({ theme: "dark", density: "compact", contrast: "more" });
    expect(lookOf({ theme: "light", density: "comfortable", contrast: "system" })).toEqual({ theme: "light", density: "comfortable", contrast: "system" });
  });
  test("anything else is the default's, a part at a time", () => {
    expect(lookOf(null)).toEqual(DEFAULT_LOOK);
    expect(lookOf("dark")).toEqual(DEFAULT_LOOK);
    expect(lookOf({ theme: "neon", density: "compact", contrast: 1 })).toEqual({ ...DEFAULT_LOOK, density: "compact" });
    expect(lookOf({ theme: '"><script>', density: "x".repeat(5000) })).toEqual(DEFAULT_LOOK);
  });
  test("the frame says the density and the contrast, and nothing of the theme, which is borgo's", () => {
    expect(lookAttributes({ theme: "dark", density: "compact", contrast: "more" })).toEqual({ "data-density": "compact", "data-contrast": "more" });
  });
  test("two looks are the same when every part is", () => {
    expect(sameLook(DEFAULT_LOOK, { ...DEFAULT_LOOK })).toBe(true);
    expect(sameLook(DEFAULT_LOOK, { ...DEFAULT_LOOK, contrast: "more" })).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// The colours, as style.scss writes them, checked against WCAG 2.2 AA: in
// both themes, at each of the four hours, with more contrast and without.
// What carries words is 4.5:1 against what it is written on; a line or a
// ring that says where something is, 3:1.

const scss = readFileSync(new URL("../style.scss", import.meta.url), "utf8");

// the custom properties of the first block that opens with this text
function block(opening: string): Record<string, string> {
  const at = scss.indexOf(opening);
  if (at < 0) throw new Error(`style.scss has no ${opening}`);
  let depth = 0;
  let end = at;
  for (let i = scss.indexOf("{", at); i < scss.length; i++) {
    if (scss[i] === "{") depth++;
    if (scss[i] === "}" && --depth === 0) {
      end = i;
      break;
    }
  }
  const out: Record<string, string> = {};
  for (const m of scss.slice(at, end).matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)) out[m[1]] = m[2].trim();
  return out;
}

type RGBA = [number, number, number, number];

function parse(value: string): RGBA {
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)).concat(1) as RGBA;
  const rgba = /^rgba?\(([^)]+)\)$/.exec(value);
  if (rgba) {
    const [r, g, b, a = "1"] = rgba[1].split(",").map((s) => s.trim());
    return [Number(r), Number(g), Number(b), Number(a)];
  }
  throw new Error(`not a colour the test reads: ${value}`);
}

// a colour drawn over another, as the screen shows it
const over = (top: RGBA, under: RGBA): RGBA => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1) as RGBA;
// color-mix(in srgb, a p%, b)
const mix = (a: RGBA, p: number, b: RGBA): RGBA => [0, 1, 2, 3].map((i) => a[i] * p + b[i] * (1 - p)) as RGBA;

function luminance([r, g, b]: RGBA) {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function ratio(fg: RGBA, bg: RGBA) {
  const solid = over(fg, bg);
  const [a, b] = [luminance(solid), luminance(bg)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}

const base = block(":root {\n  // what a phone keeps");
const phases: Record<string, Record<string, string>> = {
  alba: block('[data-phase="alba"] {'),
  giorno: {},
  tramonto: block('[data-phase="tramonto"] {'),
  notte: block('[data-phase="notte"] {'),
};
const dark = block("@mixin dark-paper {");
const more = block("@mixin more-contrast {");

// "color-mix(in srgb, var(--ink) 86%, var(--paper))" and its like, read off the mixin
function moreOf(tokens: Record<string, RGBA>): Record<string, RGBA> {
  const out: Record<string, RGBA> = {};
  for (const [name, value] of Object.entries(more)) {
    const m = /^color-mix\(in srgb, var\((--[\w-]+)\) (\d+)%, (?:var\((--[\w-]+)\)|transparent)\)$/.exec(value);
    const alias = /^var\((--[\w-]+)\)$/.exec(value);
    if (m) out[name] = mix(tokens[m[1]], Number(m[2]) / 100, m[3] ? tokens[m[3]] : [tokens[m[1]][0], tokens[m[1]][1], tokens[m[1]][2], 0]);
    else if (alias) out[name] = tokens[alias[1]];
    else throw new Error(`more contrast says ${name}: ${value}, which the test does not read`);
  }
  return out;
}

function palette(theme: "light" | "dark", phase: string, high: boolean): Record<string, RGBA> {
  const words = { ...base, ...phases[phase], ...(theme === "dark" ? dark : {}) };
  const tokens: Record<string, RGBA> = {};
  for (const [name, value] of Object.entries(words)) {
    try {
      tokens[name] = parse(value);
    } catch {}
  }
  return high ? { ...tokens, ...moreOf(tokens) } : tokens;
}

// what carries words, on what it is written on
const TEXT: [string, string][] = [
  ["--ink", "--paper"],
  ["--ink", "--paper-2"],
  ["--ink", "--stone"],
  ["--ink-soft", "--paper"],
  ["--ink-soft", "--paper-2"],
  ["--ink-soft", "--stone"],
  ["--accent", "--paper"],
  ["--accent", "--paper-2"],
  ["--accent", "--stone"],
  ["--danger", "--paper"],
  ["--danger", "--paper-2"],
  ["--sage", "--paper"],
  ["--sage", "--paper-2"],
  ["--on-accent", "--accent-strong"],
  ["--on-danger", "--danger"],
];

const looks = (["light", "dark"] as const).flatMap((theme) =>
  Object.keys(phases).flatMap((phase) => [false, true].map((high) => ({ theme, phase, high, name: `${theme}, ${phase}${high ? ", more contrast" : ""}` }))),
);

describe("contrast, WCAG AA", () => {
  for (const look of looks) {
    test(look.name, () => {
      const p = palette(look.theme, look.phase, look.high);
      const low: string[] = [];
      const need = (fg: RGBA, bg: RGBA, min: number, what: string) => {
        const r = ratio(fg, bg);
        if (r < min) low.push(`${what}: ${r.toFixed(2)} < ${min}`);
      };
      for (const [fg, bg] of TEXT) need(p[fg], p[bg], 4.5, `${fg} on ${bg}`);
      // a message under the pointer, a row of a list: the words on the hover
      need(p["--ink"], over(p["--hover"], p["--paper"]), 4.5, "--ink on --hover");
      need(p["--ink-soft"], over(p["--hover"], p["--paper"]), 4.5, "--ink-soft on --hover");
      // a name called in a message: the accent on its own tint
      need(p["--accent"], over([p["--accent"][0], p["--accent"][1], p["--accent"][2], 0.14], p["--paper"]), 4.5, "a mention");
      // the ring around what has the focus, and a link's border at the top of a room
      need(p["--accent"], p["--paper"], 3, "the focus ring");
      need(p["--accent"], p["--paper-2"], 3, "the focus ring on --paper-2");
      if (look.high) need(p["--line"], p["--paper"], 3, "a line, with more contrast");
      // words written straight on the sky, outside a workspace: at its top
      need(p["--sky-ink"], p["--sky-top"], 4.5, "--sky-ink on --sky-top");
      expect(low).toEqual([]);
    });
  }

  test("more contrast is more, in every look", () => {
    for (const look of looks.filter((l) => !l.high)) {
      const plain = palette(look.theme, look.phase, false);
      const high = palette(look.theme, look.phase, true);
      expect(ratio(high["--ink-soft"], high["--paper"]), look.name).toBeGreaterThan(ratio(plain["--ink-soft"], plain["--paper"]));
      expect(ratio(high["--accent"], high["--paper"]), look.name).toBeGreaterThan(ratio(plain["--accent"], plain["--paper"]));
      expect(ratio(high["--accent"], high["--paper"]), look.name).toBeGreaterThanOrEqual(7);
      expect(ratio(high["--ink-soft"], high["--paper"]), look.name).toBeGreaterThanOrEqual(7);
    }
  });

  test("the theme is the paper's and the hour the sky's: night paper only in the dark theme", () => {
    const night = palette("light", "notte", false);
    const day = palette("dark", "giorno", false);
    expect(luminance(night["--paper"])).toBeGreaterThan(0.7);
    expect(luminance(day["--paper"])).toBeLessThan(0.05);
    expect(night["--sky-top"]).toEqual(parse("#0f1430"));
    expect(day["--sky-top"]).toEqual(parse("#7fb9d6"));
  });
});
