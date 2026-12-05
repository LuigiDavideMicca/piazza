// Writes each language as the one file a browser in that language loads:
// public/locales/<code>.js. Run before every build and before dev. A page
// in English loads none.
import { mkdirSync, writeFileSync } from "node:fs";
import { tables } from "../locales";

mkdirSync("public/locales", { recursive: true });
for (const [code, table] of Object.entries(tables)) {
  // a classic script, run before the page's own: by the time the page is
  // taken over by the browser, its words are there
  writeFileSync(`public/locales/${code}.js`, `window.__piazzaLocale=${JSON.stringify(code)};window.__piazzaWords=${JSON.stringify(table)};\n`);
}
console.log(`locales: ${Object.keys(tables).join(", ")}`);
