import { describe, expect, test } from "bun:test";
import { asking, COMMANDS, duration, forHow, handleOf, matching, meOf, pollOf, remindOf, SHRUG, shrugOf, statusOf, typed } from "./commands";
import { rich } from "./format";

describe("what is typed", () => {
  test("a command and what follows it", () => {
    expect(typed("/status 🌴 on holiday")).toEqual({ name: "status", rest: "🌴 on holiday" });
    expect(typed("/AWAY")).toEqual({ name: "away", rest: "" });
    expect(typed("  /topic  The plan\nfor Friday ")).toEqual({ name: "topic", rest: "The plan\nfor Friday" });
  });
  test("a slash that names nothing is words", () => {
    expect(typed("//etc/hosts")).toBeNull();
    expect(typed("/ alone")).toBeNull();
    expect(typed("/")).toBeNull();
    expect(typed("and/or")).toBeNull();
    expect(typed("/9lives")).toBeNull();
  });
  test("the menu opens on a slash and a name being typed, and closes at the first space", () => {
    expect(asking("/")).toBe("");
    expect(asking("/sta")).toBe("sta");
    expect(asking("/status ")).toBeNull();
    expect(asking("hello /sta")).toBeNull();
    expect(asking("//")).toBeNull();
  });
  test("the commands a name may be, those it begins first", () => {
    expect(matching(COMMANDS, "m").map((c) => c.name)).toEqual(["mute", "me", "unmute", "remind"]);
    expect(matching(COMMANDS, "").length).toBe(COMMANDS.length);
    expect(matching(COMMANDS, "zz")).toEqual([]);
  });
});

describe("what follows a command", () => {
  test("a stretch of time", () => {
    expect(duration("30m")).toBe(30 * 60_000);
    expect(duration("2h")).toBe(2 * 3_600_000);
    expect(duration("1 day")).toBe(86_400_000);
    expect(duration("2w")).toBe(14 * 86_400_000);
    expect(duration("45")).toBe(45 * 60_000);
    expect(duration("0h")).toBeNull();
    expect(duration("soon")).toBeNull();
  });
  test("a status: an emoji, words, and how long", () => {
    expect(statusOf("🌴 on holiday for 3d")).toEqual({ emoji: "🌴", text: "on holiday", ms: 3 * 86_400_000 });
    expect(statusOf("in a meeting")).toEqual({ emoji: "", text: "in a meeting", ms: null });
    expect(statusOf("🇮🇹")).toEqual({ emoji: "🇮🇹", text: "", ms: null });
    expect(statusOf("")).toEqual({ emoji: "", text: "", ms: null });
    // "for" that is not followed by a time is words
    expect(forHow("waiting for Ada")).toEqual({ words: "waiting for Ada", ms: null });
    expect(forHow("for 2 hours")).toEqual({ words: "", ms: 2 * 3_600_000 });
  });
  test("a question and its choices, quoted or split by bars", () => {
    expect(pollOf('"Lunch where?" "Pizza" "Sushi"')).toEqual({ question: "Lunch where?", options: ["Pizza", "Sushi"] });
    expect(pollOf("Lunch where? | Pizza | Sushi | Both")).toEqual({ question: "Lunch where?", options: ["Pizza", "Sushi", "Both"] });
    expect(pollOf("“Dove?” “Qui” “Lì”")).toEqual({ question: "Dove?", options: ["Qui", "Lì"] });
    expect(pollOf('"Only a question" "one"')).toBeNull();
    expect(pollOf("")).toBeNull();
  });
  test("a reminder: when, and what about", () => {
    const now = new Date(2026, 11, 8, 15, 30);
    expect(remindOf("in 30m call Ada", now)).toEqual({ at: new Date(2026, 11, 8, 16, 0), note: "call Ada" });
    expect(remindOf("2h", now)?.note).toBe("");
    expect(remindOf("tomorrow the invoices", now)).toEqual({ at: new Date(2026, 11, 9, 9, 0), note: "the invoices" });
    expect(remindOf("whenever", now)).toBeNull();
  });
  test("a person, with or without the @", () => {
    expect(handleOf("@Ada")).toBe("ada");
    expect(handleOf("marco please")).toBe("marco");
    expect(handleOf("")).toBe("");
  });
});

describe("what is said", () => {
  test("/me is in italics, whatever underscores it had", () => {
    expect(meOf("waves")).toBe("_waves_");
    expect(meOf("snake_case fan")).toBe("_snakecase fan_");
    expect(meOf("  ")).toBe("");
    const [p] = rich(meOf("waves"), new Set(), "");
    expect(p.inline).toEqual([{ kind: "italic", text: "waves" }]);
  });
  test("a shrug is drawn as it is typed, its arms not taken for italics", () => {
    expect(shrugOf("")).toBe(SHRUG);
    expect(shrugOf("no idea")).toBe(`no idea ${SHRUG}`);
    const [p] = rich(shrugOf("no idea"), new Set(), "");
    expect(p.inline.map((i) => i.kind)).toEqual(["text"]);
    expect(p.inline.map((i) => i.text).join("")).toBe(`no idea ${SHRUG}`);
  });
});
