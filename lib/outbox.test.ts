import { expect, test } from "bun:test";
import { newKey, outcomeOf } from "./outbox";

test("a key is what the server takes for one: long, plain, and never twice the same", () => {
  const keys = new Set(Array.from({ length: 500 }, newKey));
  expect(keys.size).toBe(500);
  // api/outbox.go: ^[A-Za-z0-9_-]{16,64}$
  for (const key of keys) expect(key).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
});

test("what an answer means for a message that waited", () => {
  // said now, or said before under the same key: gone from the queue either way
  expect(outcomeOf(201)).toBe("sent");
  expect(outcomeOf(200)).toBe("sent");
  // being said by another try, a server asking to slow down or restarting,
  // a sign-in that ended: nothing is lost, it is tried again
  for (const status of [409, 429, 401, 500, 502, 503]) expect(outcomeOf(status)).toBe("later");
  // the room is gone or closed, or the words are refused: its writer is told
  for (const status of [400, 403, 404, 413, 422]) expect(outcomeOf(status)).toBe("refused");
});
