import { describe, expect, test } from "bun:test";
import { plain, rich } from "./format";
import { highlight } from "./highlight";

const nobody = new Set<string>();
const kinds = (body: string) => rich(body, nobody, "").map((b) => b.kind);

describe("rich", () => {
  test("lines that start with - or * are one list, and a numbered run is an ordered one", () => {
    const blocks = rich("to bring:\n- stands\n- **scores**\n\n1. tune\n2) play", nobody, "");
    expect(blocks.map((b) => b.kind)).toEqual(["p", "list", "list"]);
    expect(blocks[1].ordered).toBe(false);
    expect(blocks[1].items).toEqual([[{ kind: "text", text: "stands" }], [{ kind: "bold", text: "scores" }]]);
    expect(blocks[2].ordered).toBe(true);
    expect(blocks[2].items?.length).toBe(2);
  });
  test("a dash that is not a list mark stays in its sentence", () => {
    expect(kinds("-no space")).toEqual(["p"]);
    expect(kinds("5 - 3 = 2")).toEqual(["p"]);
    expect(kinds("*emphasis* first")).toEqual(["p"]);
    expect(kinds("2024. a year")).toEqual(["p"]);
  });
  test("# to ### are headings, and a #room or four # are not", () => {
    const blocks = rich("# Plan\n## Friday\n### after lunch\n#### too deep\n#general", nobody, "");
    expect(blocks.map((b) => [b.kind, b.level])).toEqual([["heading", 1], ["heading", 2], ["heading", 3], ["p", undefined]]);
  });
  test("a fence names its language only with code under it", () => {
    const [named] = rich("```go\nfunc main() {}\n```", nobody, "");
    expect([named.kind, named.lang, named.text]).toEqual(["code", "go", "func main() {}"]);
    const [one] = rich("```hello\n```", nobody, "");
    expect([one.lang, one.text]).toEqual(["", "hello"]);
    const [words] = rich("```two words\nmore\n```", nobody, "");
    expect([words.lang, words.text]).toEqual(["", "two words\nmore"]);
  });
  test("what is inside a fence is not read as a list or a heading", () => {
    expect(kinds("```\n- not a list\n# not a heading\n```")).toEqual(["code"]);
  });
  test(":name: becomes the glyph, and a name nobody gave one stays as typed", () => {
    const [p] = rich("done :tada: and :thumbs_up: but :nosuchthing: and 12:30:45", nobody, "");
    expect(p.inline.map((s) => s.text).join("")).toBe("done 🎉 and 👍 but :nosuchthing: and 12:30:45");
  });
  test("a workspace's own picture is an emoji with its name for a label", () => {
    const ours = new Map([["ourlogo", "/api/emoji/abc"], ["tada", "/api/emoji/party"]]);
    const [p] = rich("built on :ourlogo:", nobody, "", ours);
    expect(p.inline[1]).toEqual({ kind: "emoji", text: "/api/emoji/abc", label: ":ourlogo:" });
    expect(plain("built on :ourlogo:")).toBe("built on :ourlogo:");
    expect(rich(":ourlogo:", nobody, "")[0].inline).toEqual([{ kind: "text", text: ":ourlogo:" }]);
    // a name the workspace took is the workspace's
    expect(rich(":tada:", nobody, "", ours)[0].inline[0].kind).toBe("emoji");
  });
  test("a table is a row of cells, the dashes under it, and a row per line", () => {
    const [before, table, after] = rich("the plan:\n| who | when | € |\n| :-- | :-: | --: |\n| **Ada** | Monday | 12 |\n| Piero | | 7 | extra |\nthat is all", nobody, "");
    expect([before.kind, table.kind, after.kind]).toEqual(["p", "table", "p"]);
    expect(table.align).toEqual(["left", "center", "right"]);
    expect(table.head?.map((c) => c.map((s) => s.text).join(""))).toEqual(["who", "when", "€"]);
    expect(table.rows?.length).toBe(2);
    expect(table.rows?.[0][0]).toEqual([{ kind: "bold", text: "Ada" }]);
    // one cell too many is cut, one too few is an empty one
    expect(table.rows?.[1].map((c) => c.map((s) => s.text).join(""))).toEqual(["Piero", "", "7"]);
  });
  test("a table needs pipes on both of its first rows, the same number of cells, and dashes under them", () => {
    expect(kinds("a | b\n--- | ---\n1 | 2")).toEqual(["table"]);
    expect(kinds("a | b\nnot dashes\n1 | 2")).toEqual(["p"]);
    expect(kinds("a | b | c\n--- | ---")).toEqual(["p"]);
    expect(kinds("a line\n---")).toEqual(["p"]);
    expect(kinds("5 | 3 is a pipe in a sentence")).toEqual(["p"]);
    expect(kinds("```\n| a | b |\n| - | - |\n```")).toEqual(["code"]);
  });
  test("a pipe inside a cell is written \\|", () => {
    const [table] = rich("| cmd | what |\n| --- | --- |\n| a \\| b | pipes |", nobody, "");
    expect(table.rows?.[0][0]).toEqual([{ kind: "text", text: "a | b" }]);
  });
  test("plain says a table as its words", () => {
    expect(plain("| who | when |\n| --- | --- |\n| Ada | Monday |")).toBe("who when Ada Monday");
    expect(plain("a || b")).toBe("a || b");
  });
  test("plain takes the marks off, list and heading marks too", () => {
    expect(plain("# Plan\n- one\n- two :tada:")).toBe("Plan one two 🎉");
  });
});

describe("highlight", () => {
  const shape = (code: string, lang: string) => highlight(code, lang).map((p) => `${p.kind}:${p.text}`);
  test("says nothing about a language nobody named", () => {
    expect(highlight("if x { return }", "")).toEqual([{ kind: "plain", text: "if x { return }" }]);
  });
  test("never changes what the code says", () => {
    for (const [code, lang] of [
      ['const a = "x // not a comment"; // one\n/* two */ let n = 0x1f;', "ts"],
      ["# a comment\nname = 'it''s' # another\nif x: pass", "python"],
      ["select * from t -- why\nwhere a = 'b'", "sql"],
      ['"never closed\nnext line', "go"],
      ["`template\nover lines` + 1", "js"],
      ["", "go"],
    ]) {
      expect(highlight(code, lang).map((p) => p.text).join("")).toBe(code);
    }
  });
  test("tells comments, strings, numbers and reserved words apart", () => {
    expect(shape('return "a" + 12 // sum', "go")).toEqual(["keyword:return", "plain: ", "string:\"a\"", "plain: + ", "number:12", "plain: ", "comment:// sum"]);
    expect(shape("x = 1 # one", "python")).toEqual(["plain:x = ", "number:1", "plain: ", "comment:# one"]);
    expect(shape("a // b", "python")).toEqual(["plain:a // b"]);
    expect(shape("v2 = id3", "go")).toEqual(["plain:v2 = id3"]);
  });
});
