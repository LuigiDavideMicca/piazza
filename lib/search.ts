// What the search page does with a hit: finds in it the terms the server
// matched, and cuts the piece of the message that is shown around the first.
//
// The server compares folded text - search_plain, in the migration that made
// the index: compatibility forms brought to the plain ones, case folded, a
// line break made a space, the accents of Latin and Greek letters taken off
// and the tones of a Vietnamese word - and
// sends the terms folded that way. Here the
// message is folded the same, a letter at a time so that every piece of the
// folded text knows which piece of the message it came from: "ＢＵＤＧＥＴ" is
// marked for "budget", and "Straße" for "strasse", whole.

export type Piece = { text: string; marked: boolean };
export type Excerpt = { pieces: Piece[]; cutBefore: boolean; cutAfter: boolean };

type Folded = {
  text: string;
  // for each unit of the folded text, where the letter it came from starts and ends in the message
  from: number[];
  to: number[];
  // where each letter of the message starts: the only places it may be cut at
  starts: number[];
};

const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;

// a letter as a person counts them: a base and its accents, a pair of
// surrogates, a syllable written as its jamo. Normalizing never joins two
function letters(text: string): string[] {
  if (segmenter) return Array.from(segmenter.segment(text), (s) => s.segment);
  return Array.from(text);
}

// what postgres's casefold does and toLowerCase does not, where it is met
const caseFold = (letter: string) =>
  letter
    .normalize("NFKC")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/ς/g, "σ")
    .replace(/[\t\n\r]/g, " ");

// then, as search_strip does (0134), the marks on a Latin or a Greek letter
// go: "é" is "e", "ñ" is "n", "ά" is "α", while "й" and "ガ" keep theirs. In
// a Vietnamese word - one with a letter only Vietnamese writes - only the
// five tones go, and "ơ", "ư", "ă", "â", "ê", "ô" stay the letters they are
const marked = /[\u00c0-\u024f\u0300-\u036f\u0370-\u03ff\u1e00-\u1fff]/;
export const vietnamese = /[\u0103\u0111\u01a1\u01b0\u031b\u1ea0-\u1ef9]/;
const strip = (folded: string, inVietnamese: boolean) => {
  if (!marked.test(folded)) return folded;
  const apart = folded.normalize("NFD");
  return (inVietnamese ? apart.replace(/[\u0300\u0301\u0303\u0309\u0323]/g, "") : apart.replace(/([a-z\u03b1-\u03c9])[\u0300-\u036f]+/g, "$1")).normalize("NFC");
};

export function fold(text: string): Folded {
  const out: Folded = { text: "", from: [], to: [], starts: [] };
  const all = letters(text);
  const cased = all.map(caseFold);
  // which word each letter is in is Vietnamese: the database asks it of the
  // folded text cut at its spaces, and so does this
  const inVietnamese: boolean[] = [];
  for (let i = 0; i < cased.length; ) {
    let end = i;
    while (end < cased.length && !cased[end].includes(" ")) end++;
    const viet = vietnamese.test(cased.slice(i, end).join(""));
    for (let k = i; k < end; k++) inVietnamese.push(viet);
    if (end < cased.length) inVietnamese.push(false);
    i = end + 1;
  }
  let at = 0;
  all.forEach((letter, i) => {
    const folded = strip(cased[i], inVietnamese[i]);
    out.starts.push(at);
    for (let k = 0; k < folded.length; k++) {
      out.from.push(at);
      out.to.push(at + letter.length);
    }
    out.text += folded;
    at += letter.length;
  });
  return out;
}

// where the terms stand in the message, in its own positions: every place of
// every term, joined where two overlap or touch
export function marks(text: string, terms: string[], folded: Folded = fold(text)): Array<[number, number]> {
  const found: Array<[number, number]> = [];
  for (const term of terms) {
    if (!term) continue;
    for (let at = folded.text.indexOf(term); at >= 0; at = folded.text.indexOf(term, at + 1)) {
      found.push([folded.from[at], folded.to[at + term.length - 1]]);
    }
  }
  found.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const joined: Array<[number, number]> = [];
  for (const [start, end] of found) {
    const last = joined[joined.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else joined.push([start, end]);
  }
  return joined;
}

// The piece of a message a hit shows: from a little before the first term to
// `length` after, cut between two letters and never inside one. A message
// that holds no term - found by a filter alone - is shown from its start.
export function excerpt(text: string, terms: string[], lead = 60, length = 240): Excerpt {
  const folded = fold(text);
  const all = marks(text, terms, folded);
  // the first letter that starts at or after a position
  const snap = (position: number) => {
    if (position <= 0) return 0;
    if (position >= text.length) return text.length;
    let low = 0;
    let high = folded.starts.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (folded.starts[mid] < position) low = mid + 1;
      else high = mid;
    }
    return low < folded.starts.length ? folded.starts[low] : text.length;
  };
  const first = all.length > 0 ? all[0][0] : 0;
  // a message that fits is not cut to show its middle
  const start = text.length <= length || first <= lead ? 0 : snap(first - lead);
  const end = snap(start + length);
  const pieces: Piece[] = [];
  let at = start;
  for (const [from, to] of all) {
    if (to <= start) continue;
    if (from >= end) break;
    const a = Math.max(from, start);
    const b = Math.min(to, end);
    if (a > at) pieces.push({ text: text.slice(at, a), marked: false });
    pieces.push({ text: text.slice(a, b), marked: true });
    at = b;
  }
  if (at < end) pieces.push({ text: text.slice(at, end), marked: false });
  return { pieces, cutBefore: start > 0, cutAfter: end < text.length };
}

// What was typed, asked in the other order: `sort:new` taken out or put at
// the end. Between quotes it is words, and is left where it is; a quote that
// is never closed opens nothing, as the server reads it.
export function sorted(q: string, order: "relevance" | "new"): string {
  const parts = q.trim().split(/\s+/).filter(Boolean);
  const strip = (quotes: boolean) => {
    const kept: string[] = [];
    let quoted = false;
    for (const part of parts) {
      const opens = quotes && /^["“„]/.test(part);
      const closes = quotes && /["”“]$/.test(part);
      if (!quoted && !opens && /^sort:(new|newest|relevance)$/i.test(part)) continue;
      kept.push(part);
      if (!quoted) quoted = opens && !(closes && part.length > 1);
      else if (closes) quoted = false;
    }
    return { kept, open: quoted };
  };
  let { kept, open } = strip(true);
  if (open) ({ kept } = strip(false));
  if (order === "new") kept.push("sort:new");
  return kept.join(" ");
}
