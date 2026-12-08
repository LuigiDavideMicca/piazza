import { describe, expect, test } from "bun:test";
import { TYPING_MS, adopt, draftKey, forgetLocalDrafts, restore } from "./drafts";

describe("which draft a field opens with", () => {
  const at = Date.parse("2026-12-08T10:00:00Z");
  test("the server's, when this browser holds nothing", () => {
    expect(restore({ text: "", at: 0 }, { body: "from the phone", updatedAt: "2026-12-08T09:00:00Z" })).toEqual({ text: "from the phone", push: false });
  });
  test("this browser's, when the server holds nothing: and it goes up", () => {
    expect(restore({ text: "written offline", at }, { body: "", updatedAt: null })).toEqual({ text: "written offline", push: true });
  });
  test("the newer of the two", () => {
    expect(restore({ text: "older here", at }, { body: "newer there", updatedAt: "2026-12-08T10:05:00Z" })).toEqual({ text: "newer there", push: false });
    expect(restore({ text: "newer here", at }, { body: "older there", updatedAt: "2026-12-08T09:55:00Z" })).toEqual({ text: "newer here", push: true });
  });
  test("a draft kept before 0.7 has no time, and the server's is newer", () => {
    expect(restore({ text: "old", at: 0 }, { body: "new", updatedAt: "2026-12-08T09:55:00Z" }).text).toBe("new");
  });
  test("the same words on both: nothing to send", () => {
    expect(restore({ text: "same", at }, { body: "same", updatedAt: "2026-12-08T09:55:00Z" })).toEqual({ text: "same", push: false });
  });
  test("no answer from the server: this browser's, kept here", () => {
    expect(restore({ text: "mine", at }, null)).toEqual({ text: "mine", push: false });
  });
});

describe("words from another device", () => {
  const now = 1_000_000;
  test("are taken by a field nobody is typing in", () => {
    expect(adopt({ draft: "a", synced: "a", typedAt: now - TYPING_MS * 3, focused: true, now })).toBe(true);
    expect(adopt({ draft: "a", synced: "a", typedAt: now - 100, focused: false, now })).toBe(true);
  });
  test("never take the place of what is being typed right now", () => {
    expect(adopt({ draft: "a", synced: "a", typedAt: now - 100, focused: true, now })).toBe(false);
  });
  test("nor of words this field has not sent up yet", () => {
    expect(adopt({ draft: "ab", synced: "a", typedAt: now - TYPING_MS * 3, focused: false, now })).toBe(false);
  });
});

test("a browser keeps each person's drafts apart, and forgets them all at signing out", () => {
  expect(draftKey(7, "12")).not.toBe(draftKey(8, "12"));
  // a storage as a browser's: its items are its own keys
  const store: Record<string, string> = {
    [draftKey(7, "12")]: "mine",
    [`${draftKey(7, "12")}:at`]: "1",
    "piazza-draft-12": "from before 0.7",
    "piazza-phase": "dusk",
  };
  Object.defineProperty(store, "removeItem", { enumerable: false, value: (key: string) => delete store[key] });
  const was = (globalThis as any).localStorage;
  (globalThis as any).localStorage = store;
  try {
    forgetLocalDrafts();
  } finally {
    (globalThis as any).localStorage = was;
  }
  expect(Object.keys(store)).toEqual(["piazza-phase"]);
});
