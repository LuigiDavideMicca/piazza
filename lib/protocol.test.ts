import { describe, expect, test } from "bun:test";
import { lastWorkspace, opening, place } from "./protocol";

const HERE = ["chat.example.com"];

describe("a web+piazza link", () => {
  test("names a place on whichever server opens it", () => {
    expect(opening("web+piazza:/w/acme/c/12#m-345", HERE)).toEqual({ to: "/w/acme/c/12#m-345" });
    expect(opening("web+piazza:/w/acme", HERE)).toEqual({ to: "/w/acme" });
    expect(opening("web+piazza:/w/acme/search", HERE)).toEqual({ to: "/w/acme/search" });
    expect(opening("web+piazza:w/acme/inbox", HERE)).toEqual({ to: "/w/acme/inbox" });
    expect(opening("WEB+PIAZZA:/app", HERE)).toEqual({ to: "/app" });
    expect(opening("web+piazza:/invite/abcdefgh1234", HERE)).toEqual({ to: "/invite/abcdefgh1234" });
  });

  test("names this server by its host, or another one", () => {
    expect(opening("web+piazza://chat.example.com/w/acme/c/1", HERE)).toEqual({ to: "/w/acme/c/1" });
    expect(opening("web+piazza://CHAT.example.com/w/acme", HERE)).toEqual({ to: "/w/acme" });
    expect(opening("web+piazza://other.example.org/w/acme/c/1#m-2", HERE)).toEqual({ elsewhere: "https://other.example.org/w/acme/c/1#m-2" });
    expect(opening("web+piazza://other.example.org", HERE)).toEqual({ elsewhere: "https://other.example.org/app" });
  });

  test("opens nothing piazza does not have, and never another site by itself", () => {
    for (const link of [
      "web+piazza://evil.example/../../etc",
      "web+piazza:/login?next=//evil.example",
      "web+piazza:/api/logout",
      "web+piazza:/w/acme/c/12#javascript:alert(1)",
      "web+piazza:/\\evil.example",
      "web+piazza:javascript:alert(1)",
      "web+piazza://user@evil.example/w/a",
      "web+piazza://evil.example:99999999/w/a",
      "",
      null,
    ]) {
      const out = opening(link, HERE);
      if ("to" in out) expect(out.to.startsWith("/") && !out.to.startsWith("//"), String(link)).toBe(true);
      if ("elsewhere" in out) expect(out.elsewhere, String(link)).toMatch(/^https:\/\/[a-z0-9.-]+(:\d+)?\/(app|w\/)/);
    }
    expect(opening("web+piazza:/api/logout", HERE)).toEqual({ to: "/app" });
    expect(opening("web+piazza:/w/acme/c/12#javascript:alert(1)", HERE)).toEqual({ to: "/w/acme/c/12" });
    expect(opening("web+piazza://user@evil.example/w/a", HERE)).toEqual({ to: "/app" });
    expect(opening("web+piazza:/w/acme/c/12?x=1", HERE)).toEqual({ to: "/w/acme/c/12" });
  });

  test("a message only in a room's address", () => {
    expect(place("/w/acme/c/1", "#m-9")).toBe("/w/acme/c/1#m-9");
    expect(place("/w/acme", "#m-9")).toBe("/w/acme");
    expect(place("/w/acme/c/1/", "")).toBe("/w/acme/c/1");
    expect(place("/w/ACME", "")).toBe("");
  });
});

describe("the workspace a shortcut opens", () => {
  test("the last one opened here, while it is still theirs", () => {
    expect(lastWorkspace("acme", ["acme", "beta"])).toBe("acme");
    expect(lastWorkspace("gone", ["acme", "beta"])).toBe("");
    expect(lastWorkspace("gone", ["acme"])).toBe("acme");
    expect(lastWorkspace(null, ["acme", "beta"])).toBe("");
    expect(lastWorkspace("ACME", ["acme", "beta"])).toBe("");
  });
});
