// How a language's table is written for each side that reads it, apart
// from the writing to disk so that a test can read what would be written.

// a classic script, run before the page's own: by the time the page is
// taken over by the browser, its words are there
export const forBrowser = (code: string, table: Record<string, string>) =>
  `window.__piazzaLocale=${JSON.stringify(code)};window.__piazzaWords=${JSON.stringify(table)};\n`;

// for the go binary: a plain object of strings, in the order of its keys so
// that the same words make the same file
export function forServer(table: Record<string, string>): string {
  const sorted: Record<string, string> = {};
  for (const key of Object.keys(table).sort()) {
    if (typeof table[key] === "string") sorted[key] = table[key];
  }
  return JSON.stringify(sorted);
}
