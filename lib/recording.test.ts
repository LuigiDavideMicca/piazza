import { describe, expect, test } from "bun:test";
import { BARS, clock, heights, loudness, recordingName, recordingType, shape } from "./recording";

describe("the container a recording is made in", () => {
  test("Opus in WebM where the browser has it, as Chrome and Firefox do", () => {
    expect(recordingType((t) => t.startsWith("audio/webm") || t.startsWith("audio/ogg"))).toBe("audio/webm;codecs=opus");
  });
  test("MP4 where WebM is not, as on an iPhone", () => {
    expect(recordingType((t) => t === "audio/mp4")).toBe("audio/mp4");
  });
  test("Ogg after both", () => {
    expect(recordingType((t) => t.startsWith("audio/ogg"))).toBe("audio/ogg;codecs=opus");
  });
  test("the browser's own choice when it names none of them, or throws", () => {
    expect(recordingType(() => false)).toBe("");
    expect(
      recordingType(() => {
        throw new Error("no");
      }),
    ).toBe("");
  });
  test("its name ends as its container does", () => {
    const at = new Date(2026, 11, 8, 9, 5);
    expect(recordingName("audio/webm;codecs=opus", at)).toBe("voice-2026-12-08-0905.webm");
    expect(recordingName("audio/mp4", at)).toBe("voice-2026-12-08-0905.m4a");
    expect(recordingName("audio/ogg", at)).toBe("voice-2026-12-08-0905.ogg");
  });
});

describe("the shape of a recording", () => {
  test("is at most BARS letters of base64url, as the api takes it", () => {
    const levels = Array.from({ length: 3000 }, (_, i) => Math.abs(Math.sin(i / 30)));
    const wave = shape(levels);
    expect(wave.length).toBe(BARS);
    expect(wave).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  });
  test("a short recording has a bar for each reading", () => {
    expect(shape([0.1, 0.2, 0.4]).length).toBe(3);
  });
  test("the loudest bar fills the height, and silence is the lowest bar, not none", () => {
    const wave = shape([0, 0.5, 1]);
    expect(wave[2]).toBe("_");
    expect(wave[0]).toBe("B");
    expect(shape([0, 0, 0])).toBe("BBB");
  });
  test("readings that are not numbers count as silence", () => {
    expect(shape([Number.NaN, Infinity, -1, 0.5])).toMatch(/^[A-Za-z0-9_-]{4}$/);
  });
  test("nothing heard is no shape", () => {
    expect(shape([])).toBe("");
  });
  test("read back as heights between 0 and 1", () => {
    const back = heights(shape([0.25, 0.5, 1]));
    expect(back.length).toBe(3);
    expect(back[2]).toBe(1);
    expect(back.every((h) => h > 0 && h <= 1)).toBe(true);
  });
  test("a shape that is not one is drawn as even bars", () => {
    expect(new Set(heights("")).size).toBe(1);
    expect(heights("<script>").length).toBe(BARS);
  });
});

describe("the rest", () => {
  test("loudness is the root mean square", () => {
    expect(loudness([1, -1, 1, -1])).toBe(1);
    expect(loudness([])).toBe(0);
    expect(loudness(new Float32Array([0, 0]))).toBe(0);
  });
  test("a length as a player writes it", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(7_400)).toBe("0:07");
    expect(clock(102_000)).toBe("1:42");
    expect(clock(725_000)).toBe("12:05");
    expect(clock(-5)).toBe("0:00");
  });
});
