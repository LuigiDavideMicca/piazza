import { describe, expect, test } from "bun:test";
import { publicOrigin } from "./origin";

// the card's address is built from this, and from nothing a request says
describe("publicOrigin", () => {
  test("a scheme and a host are the origin, written as a browser writes it", () => {
    expect(publicOrigin("https://chat.example.com")).toBe("https://chat.example.com");
    expect(publicOrigin("https://chat.example.com/")).toBe("https://chat.example.com");
    expect(publicOrigin("https://Chat.Example.COM:443")).toBe("https://chat.example.com");
    expect(publicOrigin("http://127.0.0.1:3000")).toBe("http://127.0.0.1:3000");
  });
  test("unset, or anything more than an origin, is no origin: no card", () => {
    expect(publicOrigin(undefined)).toBeNull();
    expect(publicOrigin("")).toBeNull();
    expect(publicOrigin("https://example.com/piazza")).toBeNull();
    expect(publicOrigin("https://example.com/?a=1")).toBeNull();
    expect(publicOrigin("https://user:pass@example.com")).toBeNull();
    expect(publicOrigin("ftp://example.com")).toBeNull();
    expect(publicOrigin("javascript:alert(1)")).toBeNull();
    expect(publicOrigin("not a url")).toBeNull();
  });
});
