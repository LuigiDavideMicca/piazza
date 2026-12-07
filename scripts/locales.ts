// Writes each language twice, before every build and before dev: as the one
// file a browser in that language loads, public/locales/<code>.js (a page in
// English loads none), and as the table the go binary embeds for the letters
// and notifications it writes, lang/tables/<code>.json. One set of words for
// both: a sentence is translated once.
import { mkdirSync, writeFileSync } from "node:fs";
import { tables } from "../locales";
import { forBrowser, forServer } from "./tables";

mkdirSync("public/locales", { recursive: true });
mkdirSync("lang/tables", { recursive: true });
for (const [code, table] of Object.entries(tables)) {
  writeFileSync(`public/locales/${code}.js`, forBrowser(code, table));
  writeFileSync(`lang/tables/${code}.json`, forServer(table));
}
console.log(`locales: ${Object.keys(tables).join(", ")}`);
