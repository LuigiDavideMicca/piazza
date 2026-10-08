// the measure FRICTION.md quotes at every step: code lines of the app, no
// blanks, no comments, nothing generated, probes left out. bun probes/loc.ts
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
const root = process.argv[2] ?? process.cwd();
const skip = new Set(["node_modules", "dist", ".borgo", "uploads", "public", ".git", "probes"]);
const rows: [string, number][] = [];
function walk(d: string) {
  for (const n of readdirSync(d)) {
    if (skip.has(n)) continue;
    const p = join(d, n);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!/\.(go|ts|tsx|sql)$/.test(n) || /\.gen\.go$|\.d\.ts$/.test(n)) continue;
    let block = false, code = 0;
    for (const raw of readFileSync(p, "utf8").split("\n")) {
      const l = raw.trim();
      if (block) { if (l.includes("*/")) block = false; continue; }
      if (!l || l.startsWith("//") || l.startsWith("--")) continue;
      if (l.startsWith("/*")) { if (!l.includes("*/")) block = true; continue; }
      code++;
    }
    rows.push([p.slice(root.length + 1).replaceAll("\\", "/"), code]);
  }
}
walk(root);
rows.sort((a, b) => a[0].localeCompare(b[0]));
for (const [f, n] of rows) console.log(String(n).padStart(5), f);
console.log(String(rows.reduce((s, r) => s + r[1], 0)).padStart(5), "TOTAL (code lines: no blanks, no comments, no generated)");
