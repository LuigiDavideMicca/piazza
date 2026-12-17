import { describe, expect, test } from "bun:test";
import { excerpt, fold, marks, sorted } from "./search";

const marked = (text: string, terms: string[]) => marks(text, terms).map(([a, b]) => text.slice(a, b));
const shown = (text: string, terms: string[], lead?: number, length?: number) => {
  const e = excerpt(text, terms, lead, length);
  return (e.cutBefore ? "…" : "") + e.pieces.map((p) => (p.marked ? `[${p.text}]` : p.text)).join("") + (e.cutAfter ? "…" : "");
};

describe("fold", () => {
  test("is the text as the server compares it", () => {
    expect(fold("ＡＢＣ Straße\n\tｶﾞｷ　東京 ΟΔΟΣ").text).toBe("abc strasse  ガキ 東京 οδοσ");
    expect(fold("").text).toBe("");
  });
  test("takes the accents off a Latin letter and off nothing else", () => {
    expect(fold("Perché così? Año, AÇÃO, Müller").text).toBe("perche cosi? ano, acao, muller");
    expect(fold("йёж ガイド 회의 øæ").text).toBe("йёж ガイド 회의 øæ");
  });
  test("takes the tonos and the dialytika off a Greek letter", () => {
    expect(fold("Καλημέρα, Ευρωπαϊκή ΐ ἄνθρωπος").text).toBe("καλημερα, ευρωπαικη ι ανθρωποσ");
  });
  test("takes a Vietnamese word's tones off and keeps its letters", () => {
    // the same cases as TestSearchFoldsGreekAndVietnamese, which asks the database
    expect(fold("Phở đường Tiếng Việt ăn ở").text).toBe("phơ đương tiêng viêt ăn ơ");
    // a word with nothing only Vietnamese writes is folded as French or Portuguese is
    expect(fold("cà phê tôi você").text).toBe("ca phe toi voce");
  });
});

describe("marks, without accents", () => {
  test("a word typed bare is marked where it was written with its accents, whole", () => {
    expect(marked("Perché no? Però sì.", ["perche", "pero"])).toEqual(["Perché", "Però"]);
    expect(marked("la acción de mañana", ["accion", "manana"])).toEqual(["acción", "mañana"]);
    expect(marked("NÃO É ASSIM", ["nao e"])).toEqual(["NÃO É"]);
  });
});

describe("marks", () => {
  test("every place of every term, whatever its case", () => {
    expect(marked("The budget, the Budget and BUDGETS", ["budget"])).toEqual(["budget", "Budget", "BUDGET"]);
    expect(marked("the budget for march", ["march", "the"])).toEqual(["the", "march"]);
    expect(marked("nothing here", ["budget"])).toEqual([]);
    expect(marked("anything", [""])).toEqual([]);
  });
  test("a phrase is marked as one, and only where it stands in a row", () => {
    expect(marked("the budget for march, for the march budget", ["for march"])).toEqual(["for march"]);
    expect(marked("for\nmarch", ["for march"])).toEqual(["for\nmarch"]);
  });
  test("terms that overlap or touch are one mark", () => {
    expect(marked("abcdef", ["abc", "bcd"])).toEqual(["abcd"]);
    expect(marked("abcdef", ["abc", "def"])).toEqual(["abcdef"]);
    expect(marked("aaaa", ["aa"])).toEqual(["aaaa"]);
  });
  test("in scripts that put no space between words", () => {
    expect(marked("明天的预算会议改到三点", ["预算"])).toEqual(["预算"]);
    expect(marked("明天的预算会议改到三点", ["算"])).toEqual(["算"]);
    expect(marked("今日の会議は予算の話です", ["の"])).toEqual(["の", "の"]);
    expect(marked("내일 회의 예산 보고서", ["회의"])).toEqual(["회의"]);
    expect(marked("release リリース は明日", ["リリース", "release"])).toEqual(["release", "リリース"]);
  });
  test("what was written wide, narrow or with a ligature is marked where it is", () => {
    expect(marked("the ＢＵＤＧＥＴ is late", ["budget"])).toEqual(["ＢＵＤＧＥＴ"]);
    expect(marked("ｶﾞｷの使い", ["ガキ"])).toEqual(["ｶﾞｷ"]);
    expect(marked("die Straße", ["strasse"])).toEqual(["Straße"]);
    expect(marked("die Straße", ["ss"])).toEqual(["ß"]);
    expect(marked("the ﬁle", ["file"])).toEqual(["ﬁle"]);
    // an accent written after its letter is the letter with its accent, and
    // the term it is found by is the letter bare
    expect(marked("perché no", ["perche"])).toEqual(["perché"]);
    expect(marked("😀 budget 😀", ["budget"])).toEqual(["budget"]);
  });
});

describe("excerpt", () => {
  test("a message that fits is shown whole", () => {
    expect(shown("the budget for march", ["budget"])).toBe("the [budget] for march");
    expect(shown("no term in it", [])).toBe("no term in it");
  });
  test("a long one is cut around the first term, not at its start", () => {
    const long = `${"word ".repeat(100)}the budget is late ${"more ".repeat(100)}`;
    const cut = shown(long, ["budget"]);
    expect(cut.startsWith("…")).toBe(true);
    expect(cut.endsWith("…")).toBe(true);
    expect(cut).toContain("the [budget] is late");
    expect(cut.length).toBeLessThan(260);
    // a term near the start leaves the start in
    expect(shown(`budget ${"more ".repeat(100)}`, ["budget"]).startsWith("[budget] more")).toBe(true);
    // no term: the start, as before
    expect(shown("x".repeat(500), [], 60, 240)).toBe(`${"x".repeat(240)}…`);
  });
  test("marks past the cut are left out, and one across it is cut with it", () => {
    expect(shown("budget 0123456789 budget", ["budget"], 2, 10)).toBe("[budget] 012…");
    expect(shown("0123456789 budget", ["budget"], 2, 5)).toBe("…9 [bud]…");
  });
  test("never cuts inside a letter", () => {
    const faces = "😀".repeat(100) + "预算" + "😀".repeat(200);
    const e = excerpt(faces, ["预算"], 5, 20);
    const text = e.pieces.map((p) => p.text).join("");
    expect(text.isWellFormed()).toBe(true);
    expect(e.pieces.some((p) => p.marked && p.text === "预算")).toBe(true);
    const accents = "é".repeat(200);
    expect(excerpt(accents, [], 0, 7).pieces[0].text).toBe("é".repeat(4));
  });
  test("a long message without spaces is cut around its term too", () => {
    const long = "前".repeat(300) + "预算会议" + "后".repeat(300);
    const cut = shown(long, ["预算"]);
    expect(cut).toContain("前[预算]会议后");
    expect(cut.startsWith("…前")).toBe(true);
  });
});

describe("sorted", () => {
  test("puts the order at the end, or takes it out", () => {
    expect(sorted("budget", "new")).toBe("budget sort:new");
    expect(sorted("budget sort:new", "new")).toBe("budget sort:new");
    expect(sorted("sort:NEWEST the budget  from:ada", "relevance")).toBe("the budget from:ada");
    expect(sorted("budget sort:relevance", "new")).toBe("budget sort:new");
    expect(sorted("", "relevance")).toBe("");
  });
  test("leaves alone what is between quotes", () => {
    expect(sorted('"use sort:new here" budget sort:new', "relevance")).toBe('"use sort:new here" budget');
    expect(sorted('"sort:new" budget', "new")).toBe('"sort:new" budget sort:new');
    expect(sorted("“a b” sort:new", "relevance")).toBe("“a b”");
    // a quote that is never closed opens nothing
    expect(sorted('"the budget sort:new', "relevance")).toBe('"the budget');
    expect(sorted('a 12" screen sort:new', "relevance")).toBe('a 12" screen');
  });
});
