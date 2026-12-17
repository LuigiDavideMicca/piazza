import { describe, expect, test } from "bun:test";
import { WINDOW, fit } from "./window";

const ids = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ id: from + i }));
const span = (list: { id: number }[]) => [list[0]?.id, list[list.length - 1]?.id];

describe("the window a page holds", () => {
  test("a list that fits is left as it is", () => {
    const list = ids(1, WINDOW);
    const out = fit(list, "older");
    expect(out.list).toBe(list);
    expect(out).toMatchObject({ older: false, newer: false });
  });

  test("growing at its foot, it lets go of the oldest: there is more before it again", () => {
    const out = fit(ids(1, 10), "older", [], 6);
    expect(span(out.list)).toEqual([5, 10]);
    expect(out).toMatchObject({ older: true, newer: false });
  });

  test("an earlier page read in at its head lets go of the newest: it is a window into the past", () => {
    const out = fit(ids(1, 10), "newer", [], 6);
    expect(span(out.list)).toEqual([1, 6]);
    expect(out).toMatchObject({ older: false, newer: true });
  });

  test("what is kept stays: the window moves to hold it, still at its size", () => {
    // reading message 3 when the room grew past the window: it keeps the reader
    const out = fit(ids(1, 10), "older", [3], 6);
    expect(span(out.list)).toEqual([3, 8]);
    expect(out).toMatchObject({ older: true, newer: true });
    // editing message 9 while earlier pages come in
    const back = fit(ids(1, 10), "newer", [9], 6);
    expect(span(back.list)).toEqual([4, 9]);
    expect(back).toMatchObject({ older: true, newer: true });
  });

  test("a kept message already inside the window changes nothing", () => {
    expect(span(fit(ids(1, 10), "older", [8], 6).list)).toEqual([5, 10]);
    expect(span(fit(ids(1, 10), "newer", [2], 6).list)).toEqual([1, 6]);
  });

  test("what is kept spread wider than the window: the window grows to hold all of it", () => {
    const out = fit(ids(1, 10), "older", [2, 9], 6);
    expect(span(out.list)).toEqual([2, 9]);
    expect(out).toMatchObject({ older: true, newer: true });
  });

  test("ids that are not on the page are not kept", () => {
    const out = fit(ids(1, 10), "older", [0, 99], 6);
    expect(span(out.list)).toEqual([5, 10]);
  });

  test("ids with gaps, as a room's are", () => {
    const list = [2, 5, 9, 14, 20, 21, 30].map((id) => ({ id }));
    expect(fit(list, "older", [], 4).list.map((m) => m.id)).toEqual([14, 20, 21, 30]);
    expect(fit(list, "newer", [], 4).list.map((m) => m.id)).toEqual([2, 5, 9, 14]);
  });
});
