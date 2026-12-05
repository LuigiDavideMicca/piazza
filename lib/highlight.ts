// Colour for a block of code, without a grammar per language: comments,
// strings, numbers and the words most languages reserve are told apart by
// their shape, which is right often enough to help the eye and never
// changes what the code says. A language nobody named gets none.

export type Piece = { kind: "plain" | "comment" | "string" | "number" | "keyword"; text: string };

const WORDS = new Set(
  (
    "abstract and as async await break case catch class const continue def default defer delete do elif else enum except export extends " +
    "false final finally fn for from func function go if implements import in interface is lambda let loop match mod new nil none not null " +
    "of or package pass private protected pub public raise return select self static struct super switch then this throw true try type " +
    "typeof undefined use var void when where while with yield"
  ).split(" "),
);

// languages whose comments start with # and not with //
const HASH = new Set(["py", "python", "sh", "bash", "shell", "zsh", "yaml", "yml", "toml", "ruby", "rb", "r", "perl", "dockerfile", "makefile", "conf", "ini"]);
// and with --
const DASH = new Set(["sql", "lua", "haskell", "hs", "elm"]);

export function highlight(code: string, lang: string): Piece[] {
  const language = lang.toLowerCase();
  if (!language || language === "text" || language === "plain") return [{ kind: "plain", text: code }];
  const hash = HASH.has(language);
  const dash = DASH.has(language);
  const out: Piece[] = [];
  let held = "";
  const push = (kind: Piece["kind"], text: string) => {
    if (kind === "plain") {
      held += text;
      return;
    }
    if (held) out.push({ kind: "plain", text: held });
    held = "";
    out.push({ kind, text });
  };
  let i = 0;
  while (i < code.length) {
    const c = code[i];
    const two = code.slice(i, i + 2);
    if ((!hash && !dash && two === "//") || (hash && c === "#") || (dash && two === "--")) {
      let end = code.indexOf("\n", i);
      if (end < 0) end = code.length;
      push("comment", code.slice(i, end));
      i = end;
    } else if (!hash && two === "/*") {
      let end = code.indexOf("*/", i + 2);
      end = end < 0 ? code.length : end + 2;
      push("comment", code.slice(i, end));
      i = end;
    } else if (c === '"' || c === "'" || c === "`") {
      let end = i + 1;
      while (end < code.length && code[end] !== c && (c === "`" || code[end] !== "\n")) end += code[end] === "\\" ? 2 : 1;
      end = Math.min(end + 1, code.length);
      push("string", code.slice(i, end));
      i = end;
    } else if (/[0-9]/.test(c) && !/[A-Za-z_$]/.test(code[i - 1] ?? "")) {
      let end = i + 1;
      while (end < code.length && /[0-9a-fA-FxXoObB._]/.test(code[end])) end++;
      push("number", code.slice(i, end));
      i = end;
    } else if (/[A-Za-z_$]/.test(c)) {
      let end = i + 1;
      while (end < code.length && /[A-Za-z0-9_$]/.test(code[end])) end++;
      const word = code.slice(i, end);
      push(WORDS.has(language === "sql" ? word.toLowerCase() : word) ? "keyword" : "plain", word);
      i = end;
    } else {
      push("plain", c);
      i++;
    }
  }
  if (held) out.push({ kind: "plain", text: held });
  return out;
}
