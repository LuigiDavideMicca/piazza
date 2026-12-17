// Writes the api's reference: api/openapi.json, which the binary embeds and
// serves at /api/openapi.json, and docs/api-reference.md, the same in words.
// Run after borgogen (bun run build, or go tool borgogen), which writes what
// it reads:
//
//   bun scripts/openapi.ts           write both
//   bun scripts/openapi.ts --check   say whether both are as the code is
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build, markdown, type Sources } from "../lib/openapi";

export function sources(root: string): Sources {
  const read = (p: string) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
  return {
    dts: read(".borgo/api-types.d.ts"),
    routes: read(".borgo/api-routes.json"),
    tokenRoutes: read("api/tokenroutes.go"),
    events: read("api/events.go"),
    version: JSON.parse(read("package.json")).version,
  };
}

export function written(root: string) {
  const doc = build(sources(root));
  return { json: JSON.stringify(doc, null, 2) + "\n", md: markdown(doc) };
}

if (import.meta.main) {
  const root = join(import.meta.dir, "..");
  const { json, md } = written(root);
  const targets = [
    ["api/openapi.json", json],
    ["docs/api-reference.md", md],
  ] as const;
  if (process.argv.includes("--check")) {
    const stale = targets.filter(([p, text]) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n") !== text).map(([p]) => p);
    if (stale.length) {
      console.error(`${stale.join(" and ")} ${stale.length > 1 ? "are" : "is"} older than the code: run bun scripts/openapi.ts`);
      process.exit(1);
    }
    console.log("the api reference is as the code is");
  } else {
    for (const [p, text] of targets) writeFileSync(join(root, p), text);
    console.log(`wrote ${targets.map(([p]) => p).join(" and ")}`);
  }
}
