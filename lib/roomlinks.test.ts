import { describe, expect, test } from "bun:test";
import { hostOf, linkable, linksToSend, messageIdFromAddress, moveLink, titleFromWords } from "./roomlinks";

const ORIGIN = "https://chat.example";

describe("the links at the top of a room, as the page writes them", () => {
  test("a message's address of this room is that message, and of any other room nothing", () => {
    expect(messageIdFromAddress(`${ORIGIN}/w/acme/c/7#m-42`, ORIGIN, "acme", 7)).toBe(42);
    expect(messageIdFromAddress(` ${ORIGIN}/w/acme/c/7#m-42 `, ORIGIN, "acme", 7)).toBe(42);
    expect(messageIdFromAddress(`${ORIGIN}/w/acme/c/8#m-42`, ORIGIN, "acme", 7)).toBe(0);
    expect(messageIdFromAddress(`${ORIGIN}/w/other/c/7#m-42`, ORIGIN, "acme", 7)).toBe(0);
    expect(messageIdFromAddress(`https://evil.example/w/acme/c/7#m-42`, ORIGIN, "acme", 7)).toBe(0);
    expect(messageIdFromAddress(`${ORIGIN}/w/acme/c/7#m-42x`, ORIGIN, "acme", 7)).toBe(0);
    expect(messageIdFromAddress(`${ORIGIN}/w/acme/c/7#m-0`, ORIGIN, "acme", 7)).toBe(0);
  });

  test("only http and https, with nothing that hides where they go", () => {
    expect(linkable("https://board.example/plan")).toBe(true);
    expect(linkable("http://intranet.local:8080/x?y=1#z")).toBe(true);
    for (const bad of ["javascript:alert(1)", "data:text/html,hi", "ftp://files.example", "https://bank.example@evil.example/", "https://user:pw@evil.example", "board.example", "", "vbscript:x"]) {
      expect(linkable(bad), bad).toBe(false);
    }
  });

  test("the domain is the one the browser goes to", () => {
    expect(hostOf("https://Board.Example/plan")).toBe("board.example");
    expect(hostOf("https://münchen.example/")).toBe("xn--mnchen-3ya.example");
    // a name that pretends to be another: its real letters show
    expect(hostOf("https://аpple.com/")).toBe("xn--pple-43d.com");
    expect(hostOf("not an address")).toBe("");
  });

  test("a row moves up and down, and stays where there is no room to move", () => {
    expect(moveLink(["a", "b", "c"], 1, -1)).toEqual(["b", "a", "c"]);
    expect(moveLink(["a", "b", "c"], 1, 1)).toEqual(["a", "c", "b"]);
    expect(moveLink(["a", "b", "c"], 0, -1)).toEqual(["a", "b", "c"]);
    expect(moveLink(["a", "b", "c"], 2, 1)).toEqual(["a", "b", "c"]);
  });

  test("a message is named by its first words until somebody names it", () => {
    expect(titleFromWords("  the   plan\nfor monday ", "A message")).toBe("the plan for monday");
    expect(titleFromWords("", "A message")).toBe("A message");
    expect([...titleFromWords("x".repeat(100), "A message")].length).toBe(40);
  });

  test("what is sent: a message's address pasted as a link is the message", () => {
    expect(
      linksToSend(
        [
          { key: "1", title: " Board ", url: " https://board.example ", messageId: 0 },
          { key: "2", title: "That answer", url: `${ORIGIN}/w/acme/c/7#m-9`, messageId: 0 },
          { key: "3", title: "Kept", url: "", messageId: 4 },
        ],
        ORIGIN,
        "acme",
        7,
      ),
    ).toEqual([
      { title: "Board", url: "https://board.example", messageId: 0 },
      { title: "That answer", url: "", messageId: 9 },
      { title: "Kept", url: "", messageId: 4 },
    ]);
  });
});
