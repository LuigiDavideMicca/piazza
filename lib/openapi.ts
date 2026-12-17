// The api's reference, written from what is already true of it: the routes
// and shapes borgogen read of the handlers (.borgo/api-types.d.ts and
// api/borgo.gen.go), the words above each handler, what a token may call
// (api/tokenroutes.go) and what a stream of events carries (api/events.go).
// borgo has no OpenAPI of its own, so this reads its output; nothing here is
// written by hand that the code could contradict. scripts/openapi.ts writes
// api/openapi.json and docs/api-reference.md with it, and lib/openapi.test.ts
// fails when either is older than the code.

export type Need = "read" | "write" | "never";

export type Type =
  | { kind: "prim"; name: "string" | "number" | "boolean" | "null" | "unknown" | "binary" }
  | { kind: "lit"; value: string | number | boolean }
  | { kind: "ref"; name: string }
  | { kind: "array"; of: Type }
  | { kind: "union"; of: Type[] }
  | { kind: "object"; fields: Field[] };

export type Field = { name: string; optional: boolean; type: Type };

export type Route = { method: string; path: string; response: string; request?: string; multipart: boolean };

export type Sources = {
  dts: string; // .borgo/api-types.d.ts
  gen: string; // api/borgo.gen.go
  tokenRoutes: string; // api/tokenroutes.go
  events: string; // api/events.go
  handlers: Record<string, string>; // api/*.go by file name
  version: string;
};

// --- the declarations ------------------------------------------------------------------

// a small reader of the TypeScript borgogen writes: unions, arrays, names,
// literals and object literals, which is all it writes
export function parseType(src: string): Type {
  let i = 0;
  const space = () => {
    while (i < src.length && /\s/.test(src[i])) i++;
  };
  const word = () => {
    space();
    const m = /^[A-Za-z_$][\w$.]*/.exec(src.slice(i));
    if (!m) throw new Error(`a type was expected at ${i} in ${src}`);
    i += m[0].length;
    return m[0];
  };
  const eat = (c: string) => {
    space();
    if (src[i] !== c) throw new Error(`${c} was expected at ${i} in ${src}`);
    i++;
  };
  const union = (): Type => {
    const of: Type[] = [term()];
    space();
    while (src[i] === "|") {
      i++;
      of.push(term());
      space();
    }
    return of.length === 1 ? of[0] : { kind: "union", of: of.flatMap((t) => (t.kind === "union" ? t.of : [t])) };
  };
  const term = (): Type => {
    space();
    const c = src[i];
    if (c === "(") {
      i++;
      const t = union();
      eat(")");
      return t;
    }
    if (c === '"') {
      const end = src.indexOf('"', i + 1);
      const value = JSON.parse(src.slice(i, end + 1));
      i = end + 1;
      return { kind: "lit", value };
    }
    if (c === "{") {
      i++;
      const fields: Field[] = [];
      space();
      while (src[i] !== "}") {
        const name = word();
        space();
        const optional = src[i] === "?";
        if (optional) i++;
        eat(":");
        fields.push({ name, optional, type: union() });
        space();
        if (src[i] === ";" || src[i] === ",") i++;
        space();
      }
      i++;
      return { kind: "object", fields };
    }
    const name = word();
    space();
    if (src[i] === "<") {
      i++;
      const inner = union();
      eat(">");
      if (name !== "Array") throw new Error(`${name}<…> is not a type this reader knows`);
      return { kind: "array", of: inner };
    }
    switch (name) {
      case "string":
      case "number":
      case "boolean":
      case "null":
      case "unknown":
        return { kind: "prim", name };
      case "true":
      case "false":
        return { kind: "lit", value: name === "true" };
      case "globalThis.Blob":
        return { kind: "prim", name: "binary" };
    }
    return { kind: "ref", name };
  };
  const t = union();
  space();
  if (i !== src.length) throw new Error(`${src.slice(i)} is left over in ${src}`);
  return t;
}

export function parseDeclarations(dts: string) {
  const types = new Map<string, Type>();
  const aliases = new Map<string, string>();
  const lines = dts.split("\n");
  for (let n = 0; n < lines.length; n++) {
    const head = /^export interface (\w[\w$]*) \{\s*$/.exec(lines[n]);
    if (head) {
      const fields: Field[] = [];
      for (n++; n < lines.length && lines[n] !== "}"; n++) {
        const f = /^  ("[^"]+"|[\w$]+)(\??): (.*);$/.exec(lines[n]);
        if (!f) continue;
        fields.push({ name: f[1].replace(/^"|"$/g, ""), optional: f[2] === "?", type: parseType(f[3]) });
      }
      types.set(head[1], { kind: "object", fields });
      continue;
    }
    const alias = /^(?:export )?type (\w[\w$]*) = (.*);$/.exec(lines[n]);
    if (alias) {
      const t = parseType(alias[2]);
      if (t.kind === "ref") aliases.set(alias[1], t.name);
      else types.set(alias[1], t);
    }
  }
  const routes: Route[] = [];
  const wsEvents = new Map<string, string>();
  for (const line of lines) {
    const r = /^    "([A-Z]+) (\/\S+)": \{ response: ([\w$]+)(?:; request: ([\w$]+))?(; multipart: true)? \};$/.exec(line);
    if (r) {
      const named = (s: string | undefined) => (s === undefined ? undefined : (aliases.get(s) ?? s));
      routes.push({ method: r[1], path: r[2], response: named(r[3])!, request: named(r[4]), multipart: !!r[5] });
      continue;
    }
    const e = /^    \[k: `(\w+):\$\{string\}\/([\w-]+)`\]: ([\w$]+);$/.exec(line);
    if (e) wsEvents.set(`${e[1]}/${e[2]}`, aliases.get(e[3]) ?? e[3]);
  }
  return { types, routes, wsEvents };
}

// --- the Go side -----------------------------------------------------------------------

export function parseTokenRoutes(go: string): Map<string, Need> {
  const out = new Map<string, Need>();
  for (const m of go.matchAll(/^\t"([A-Z]+ \/\S+)":\s+(tokenNever|tokenReads|tokenWrites),$/gm)) {
    out.set(m[1], m[2] === "tokenReads" ? "read" : m[2] === "tokenWrites" ? "write" : "never");
  }
  return out;
}

export function parseHandlers(gen: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of gen.matchAll(/borgo\.Handle\("([A-Z]+ \/\S+)", (\w+)\)/g)) out.set(m[1], m[2]);
  return out;
}

// the words written above each handler, the //borgo:route line left out
export function parseRouteWords(files: Record<string, string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const src of Object.values(files)) {
    const lines = src.replace(/\r\n/g, "\n").split("\n");
    lines.forEach((line, n) => {
      const m = /^\/\/borgo:route ([A-Z]+ \/\S+)\s*$/.exec(line);
      if (!m) return;
      const words: string[] = [];
      for (let k = n - 1; k >= 0 && lines[k].startsWith("//"); k--) {
        if (/^\/\/(borgo|go):/.test(lines[k])) continue;
        words.unshift(lines[k].replace(/^\/\/ ?/, ""));
      }
      const text = words.join("\n").trim();
      if (text) out.set(m[1], text);
    });
  }
  return out;
}

// --- what each handler does, read from its Go -----------------------------------------
//
// borgogen records what a route binds and answers, not the query it reads,
// the status it answers with, or whether it asks for a session (FRICTION.md
// F39). Those are read here from the handlers' own source, the way borgogen
// reads a body: from the handler and every function of the package it calls
// that takes the request or the writer, so that a helper reading ?before=
// for three routes is read once for each. gofmt's layout is what makes a
// reader this small enough: a function begins at "func name(" at the start
// of a line and ends at the first "}" alone on one.

export type Session = "session" | "none" | "scim";
export type RouteFacts = { query: string[]; success: number[]; session: Session };

type GoFunc = { params: string[]; body: string; http: boolean };

const STATUS: Record<string, number> = {
  OK: 200,
  Created: 201,
  Accepted: 202,
  NoContent: 204,
  PartialContent: 206,
  MovedPermanently: 301,
  Found: 302,
  SeeOther: 303,
  NotModified: 304,
  TemporaryRedirect: 307,
  PermanentRedirect: 308,
};

// what borgo's own handlers answer, for a route mounted on one of them
const BORGO_HANDLERS: Record<string, number> = { "borgo.Signup": 201 };

// the text inside the parenthesis that opens at `from`, which is just past it
function inside(src: string, from: number): string {
  let depth = 1;
  let quote = "";
  for (let i = from; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === "\\" && quote !== "`") i++;
      else if (c === quote) quote = "";
      continue;
    }
    if (c === '"' || c === "`" || c === "'") quote = c;
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return src.slice(from, i);
  }
  return src.slice(from);
}

// a list split at its top-level commas
function topLevel(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (quote) {
      if (c === "\\" && quote !== "`") i++;
      else if (c === quote) quote = "";
      continue;
    }
    if (c === '"' || c === "`" || c === "'") quote = c;
    else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if (c === "," && depth === 0) {
      out.push(list.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (list.slice(start).trim()) out.push(list.slice(start).trim());
  return out;
}

export function parseGoFuncs(files: Record<string, string>): Map<string, GoFunc> {
  const out = new Map<string, GoFunc>();
  for (const src of Object.values(files)) {
    const lines = src.replace(/\r\n/g, "\n").split("\n");
    for (let n = 0; n < lines.length; n++) {
      // a method is kept under ".name", and a call of x.name( finds it
      const head = /^func (?:\(\w+ \*?(\w+)\) )?(\w+)\(/.exec(lines[n]);
      if (!head) continue;
      const name = head[1] ? `.${head[2]}` : head[2];
      const header = lines[n];
      const params = topLevel(inside(header, head[0].length)).map((p) => p.split(/\s+/)[0]);
      const body: string[] = [];
      // a function of one line ends on it
      if (!header.endsWith("}")) for (n++; n < lines.length && lines[n] !== "}"; n++) body.push(lines[n]);
      else body.push(header);
      out.set(name, { params, body: body.join("\n"), http: /http\.ResponseWriter|\*http\.Request/.test(header) });
    }
  }
  return out;
}

// the handler each route is served by: borgo.gen.go's, and the few a file
// mounts itself; a route on one of borgo's own handlers is named by it
export function parseMounts(gen: string, files: Record<string, string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const src of [gen, ...Object.values(files)]) {
    for (const m of src.matchAll(/borgo\.Handle\("([A-Z]+ \/\S+)", (.+)\)\s*$/gm)) out.set(m[1], m[2].trim());
  }
  return out;
}

export function routeFacts(funcs: Map<string, GoFunc>, mounted: string): RouteFacts {
  const query = new Set<string>();
  const success = new Set<number>();
  let session: Session = "none";
  const own = /^(borgo\.\w+)\(.*?(\w+)\)$/.exec(mounted);
  if (own && BORGO_HANDLERS[own[1]]) success.add(BORGO_HANDLERS[own[1]]);
  const start = own ? own[2] : mounted;
  const seen = new Set<string>();
  const todo = [start];
  while (todo.length) {
    const name = todo.pop()!;
    if (seen.has(name)) continue;
    seen.add(name);
    const f = funcs.get(name);
    if (!f) continue;
    const body = f.body;
    for (const m of body.matchAll(/\.Query\(\)\.(?:Get|Has)\("([^"]+)"\)/g)) query.add(m[1]);
    for (const v of body.matchAll(/(\w+) := r\.URL\.Query\(\)/g)) {
      for (const m of body.matchAll(new RegExp(`\\b${v[1]}\\.(?:Get|Has)\\("([^"]+)"\\)|\\b${v[1]}\\["([^"]+)"\\]`, "g"))) query.add(m[1] ?? m[2]);
    }
    for (const m of body.matchAll(/\(w, http\.Status(\w+)|WriteHeader\(http\.Status(\w+)\)|http\.Redirect\(w, r, .*http\.Status(\w+)\)/g)) {
      const code = STATUS[m[1] ?? m[2] ?? m[3]];
      if (code) success.add(code);
    }
    // a file, a stream or a page: 200 as Go answers one written without a status
    if (/\bServeContent\(|\.Serve(?:Preview)?\(w, r|borgo\.SSE\(w, r|\.(?:Login|Logout)Handler\(w, r/.test(body)) success.add(200);
    // the session read, and refused when there is none: "sign in to
    // continue", or the 404 the instance's admin pages answer a stranger
    if (/GetSession\[Me\]\(r\)(?:\n\s*if !ok(?: \|\|[^\n]*)?|; !ok) \{\n\s*(?:fail|borgo\.JSON)\(w, http\.Status(?:Unauthorized|NotFound)/.test(body)) session = "session";
    else if (body.includes('Bearer realm="piazza SCIM"') && session === "none") session = "scim";
    // the functions of the package it calls with the request or the writer
    for (const m of body.matchAll(/(\.)?\b([A-Za-z_]\w*)\(/g)) {
      const called = (m[1] ?? "") + m[2];
      const callee = funcs.get(called);
      if (!callee?.http) continue;
      todo.push(called);
      // a helper that reads the query by a name it is given: the name is
      // what this call gives it
      const at = callee.params.findIndex((p) => new RegExp(`\\.(?:Get|Has)\\(${p}\\)`).test(callee.body));
      if (at >= 0) {
        const arg = topLevel(inside(body, m.index! + m[0].length))[at];
        const lit = arg && /^"([^"]+)"$/.exec(arg);
        if (lit) query.add(lit[1]);
      }
    }
  }
  return { query: [...query].sort(), success: [...success].sort((a, b) => a - b), session };
}

// the events a stream may carry, by kind of topic, and the ones sent only when asked
export function parseStreamable(go: string): { byKind: Map<string, string[]>; askedOnly: string[] } {
  const block = /var streamable = map\[string\]map\[string\]bool\{([\s\S]*?)\n\}/.exec(go);
  if (!block) throw new Error("api/events.go has no streamable map");
  const byKind = new Map<string, string[]>();
  for (const m of block[1].matchAll(/"(\w+)":\s*\{([^}]*)\}/g)) {
    byKind.set(m[1], [...m[2].matchAll(/"([\w-]+)": true/g)].map((e) => e[1]));
  }
  const asked = /var askedOnly = map\[string\]bool\{([^}]*)\}/.exec(go);
  return { byKind, askedOnly: asked ? [...asked[1].matchAll(/"([\w-]+)": true/g)].map((e) => e[1]) : [] };
}

// --- the document ----------------------------------------------------------------------

type Schema = Record<string, unknown>;

export function schemaOf(t: Type): Schema {
  switch (t.kind) {
    case "prim":
      if (t.name === "unknown") return {};
      if (t.name === "binary") return { type: "string", format: "binary" };
      return { type: t.name };
    case "lit":
      return { const: t.value };
    case "ref":
      return { $ref: `#/components/schemas/${t.name}` };
    case "array":
      return { type: "array", items: schemaOf(t.of) };
    case "object": {
      const properties: Record<string, Schema> = {};
      const required: string[] = [];
      for (const f of t.fields) {
        properties[f.name] = schemaOf(f.type);
        if (!f.optional) required.push(f.name);
      }
      return { type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false };
    }
    case "union": {
      const lits = t.of.filter((x) => x.kind === "lit");
      const nulls = t.of.some((x) => x.kind === "prim" && x.name === "null");
      const rest = t.of.filter((x) => x.kind !== "lit" && !(x.kind === "prim" && x.name === "null"));
      if (lits.length === t.of.length - (nulls ? 1 : 0)) {
        const values = lits.map((x) => (x as { value: unknown }).value);
        return { enum: nulls ? [...values, null] : values };
      }
      if (rest.length === 1 && lits.length === 0 && rest[0].kind === "prim" && rest[0].name !== "unknown" && rest[0].name !== "binary") {
        return { type: nulls ? [rest[0].name, "null"] : rest[0].name };
      }
      const of = [...lits.map(schemaOf), ...rest.map(schemaOf), ...(nulls ? [{ type: "null" }] : [])];
      return { anyOf: of };
    }
  }
}

// who a route opens to: a person signed in (and a token, where
// api/tokenroutes.go lets one in), anybody, or the directory's SCIM token
const SECURITY: Record<Session, (need: Need) => Record<string, string[]>[]> = {
  session: (need): Record<string, string[]>[] => (need === "never" ? [{ session: [] }] : [{ session: [] }, { token: [need] }]),
  none: () => [],
  scim: () => [{ scim: [] }],
};

// what one status answers: the shape for a 2xx that has one, nothing for a
// 204, a place to go for a redirect
function answerFor(code: number, answer: Record<string, unknown>): Record<string, unknown> {
  if (code === 204) return { description: "Nothing: it is done." };
  if (code >= 300) return { description: "A page to go to, in `Location`." };
  return answer;
}

const TOKEN_WORDS: Record<Need, string> = {
  read: "A token with `read` reaches it.",
  write: "A token with `write` reaches it.",
  never: "No token reaches it: it is for a person, in a browser.",
};

// what each route answers that is not JSON
const NOT_JSON: Record<string, { type: string; words: string }> = {
  "GET /api/w/{workspace}/events": { type: "text/event-stream", words: "Server-sent events: see `x-piazza-events` and docs/integrations.md." },
};

export function build(src: Sources) {
  const { types, routes, wsEvents } = parseDeclarations(src.dts);
  const needs = parseTokenRoutes(src.tokenRoutes);
  const handlers = parseHandlers(src.gen);
  const words = parseRouteWords(src.handlers);
  const stream = parseStreamable(src.events);
  const funcs = parseGoFuncs(src.handlers);
  const mounts = parseMounts(src.gen, src.handlers);

  const schemas: Record<string, Schema> = {};
  for (const name of [...types.keys()].sort()) schemas[name] = schemaOf(types.get(name)!);
  schemas.ErrorBody = {
    type: "object",
    description: "What a refusal says: a sentence in the language of whoever asked, and the field it is about where there is one.",
    properties: { error: { type: "string" }, field: { type: "string" } },
    required: ["error"],
  };
  schemas.StreamEvent = {
    type: "object",
    description: "The data of each event of a stream: the topic it was said on, and what a page would have been given.",
    properties: { topic: { type: "string", examples: ["channel:42", "thread:4711", "workspace:3", "user:9"] }, data: {} },
    required: ["topic", "data"],
  };

  const events: Record<string, Schema> = {};
  for (const [kind, names] of [...stream.byKind].sort()) {
    for (const event of [...names].sort()) {
      const type = wsEvents.get(`${kind}/${event}`);
      events[`${kind}/${event}`] = {
        topic: `${kind}:{id}`,
        event,
        ...(stream.askedOnly.includes(event) ? { askedOnly: true } : {}),
        data: type ? { $ref: `#/components/schemas/${type}` } : {},
      };
    }
  }

  const paths: Record<string, Record<string, unknown>> = {};
  for (const r of [...routes].sort((a, b) => (a.path === b.path ? a.method.localeCompare(b.method) : a.path.localeCompare(b.path)))) {
    const key = `${r.method} ${r.path}`;
    const need: Need = needs.get(key) ?? "never";
    const facts = routeFacts(funcs, mounts.get(key) ?? "");
    const params = [
      ...[...r.path.matchAll(/\{(\w+)\}/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "string" } })),
      ...facts.query.map((name) => ({ name, in: "query", required: false, schema: { type: "string" } })),
    ];
    // a handler that names no status answers 200, as Go answers a body
    // written without one
    const codes = facts.success.length ? facts.success : [200];
    const odd = NOT_JSON[key];
    const answer =
      odd !== undefined
        ? { description: odd.words, content: { [odd.type]: { schema: { $ref: "#/components/schemas/StreamEvent" } } } }
        : r.response === "unknown"
          ? { description: "Not JSON: a file, a page to go to, or a download." }
          : { description: "What it answers.", content: { "application/json": { schema: { $ref: `#/components/schemas/${r.response}` } } } };
    const op: Record<string, unknown> = {
      operationId: handlers.get(key) ?? `${r.method.toLowerCase()}${r.path.replace(/\W+/g, "_")}`,
      summary: summaryOf(words.get(key) ?? "") || undefined,
      description: [unwrap(words.get(key) ?? ""), TOKEN_WORDS[need]].filter(Boolean).join("\n\n"),
      tags: [tagOf(r.path)],
      "x-piazza-token": need,
      "x-piazza-session": facts.session,
      security: SECURITY[facts.session](need),
      ...(params.length ? { parameters: params } : {}),
      ...(r.request
        ? {
            requestBody: {
              required: true,
              content: { [r.multipart ? "multipart/form-data" : "application/json"]: { schema: { $ref: `#/components/schemas/${r.request}` } } },
            },
          }
        : {}),
      responses: {
        ...Object.fromEntries(codes.map((code) => [String(code), answerFor(code, answer)])),
        default: { description: "A refusal.", content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorBody" } } } },
      },
      ...(key in NOT_JSON && key.endsWith("/events") ? { "x-piazza-events": events } : {}),
    };
    if (op.summary === undefined) delete op.summary;
    paths[r.path] ??= {};
    paths[r.path][r.method.toLowerCase()] = op;
  }

  return {
    openapi: "3.1.0",
    info: {
      title: "piazza",
      version: src.version,
      license: { name: "AGPL-3.0-only", identifier: "AGPL-3.0-only" },
      description: [
        "The api piazza's own pages call, as borgogen read it from the handlers. A page signs in with a cookie and sends the `X-CSRF-Token` it is given with every request that changes something; a script sends `Authorization: Bearer pz_…` - a bot's token or a person's own - and neither cookie nor CSRF token.",
        "`x-piazza-token` on each route says what a token needs to reach it: `read`, `write`, or `never`. A route a token does not reach answers it `403`. A token is of one workspace: any other answers `404`.",
        "`x-piazza-session` says who a route opens to: `session` (a person signed in, and a token where `x-piazza-token` lets one in), `none` (anybody: signing in, an invitation, a webhook's own address, the instance's description, this document), or `scim` (the directory's SCIM token, and nothing else). Its `security` says the same.",
        "The query a route reads, each answer it gives on success with its own status, and whether it needs a session are read from the handlers' Go, as borgogen reads their bodies. A query parameter's meaning is in the route's description.",
      ].join("\n\n"),
    },
    servers: [{ url: "/", description: "the instance that serves this document" }],
    tags: [...new Set(routes.map((r) => tagOf(r.path)))].sort().map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: {
        session: { type: "apiKey", in: "cookie", name: "borgo_session", description: "A person signed in, in a browser. Every request that changes something carries `X-CSRF-Token`." },
        token: { type: "http", scheme: "bearer", description: "A bot's token (`pz_…`) or a person's own (`pz_p…`), of one workspace. Its scopes are `read` and `write`." },
        scim: { type: "http", scheme: "bearer", description: "A workspace's SCIM token, cut on its directory page, for the identity provider. It opens /api/scim/v2 and nothing else." },
      },
      schemas,
    },
  };
}

// a comment's lines are broken where Go's were; a paragraph is one line here
export function unwrap(words: string): string {
  return words
    .split("\n\n")
    .map((p) => p.replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");
}

// the first sentence of the first paragraph, short enough for a line
export function summaryOf(words: string): string {
  let text = words.split("\n\n")[0].replace(/\s+/g, " ").trim();
  const stop = /[.:;](\s|$)/.exec(text);
  if (stop && stop.index < 160) text = text.slice(0, stop.index + (text[stop.index] === "." ? 1 : 0));
  if (text.length > 160) text = text.slice(0, text.lastIndexOf(" ", 158)) + "…";
  return text;
}

function tagOf(path: string): string {
  const parts = path.split("/").filter(Boolean); // api, w, {workspace}, channels, ...
  if (parts[1] === "w") return parts[3] ? `workspace: ${parts[3]}` : "workspace";
  return parts[1] ?? "api";
}

// --- the same, in words ----------------------------------------------------------------

export function markdown(doc: ReturnType<typeof build>): string {
  const out: string[] = [
    "# The api, route by route",
    "",
    "<!-- written by `bun scripts/openapi.ts` from the code: do not edit by hand -->",
    "",
    "Every route of piazza's api, what it takes, what it gives back, and whether a token reaches it. The same as an OpenAPI 3.1 document is [`api/openapi.json`](../api/openapi.json), and every instance serves it at `/api/openapi.json`. Who a token is and what it may do is in [Bots and webhooks](integrations.md).",
    "",
    "**Signed in**: `yes` is a route for a person signed in, `no` one anybody may call, `SCIM` one only the directory's SCIM token opens. **Token**: `read` or `write` is the scope a token needs; `-` is a route no token reaches. **Query**: the parameters it reads after `?`. **Answers**: each status it answers with when it does what was asked, and what it gives back with it. The names under *Takes* and *Answers* are the shapes in `components.schemas` of the document.",
    "",
  ];
  const byTag = new Map<string, string[]>();
  for (const [path, ops] of Object.entries(doc.paths)) {
    for (const [method, raw] of Object.entries(ops)) {
      const op = raw as Record<string, any>;
      const tag = op.tags[0] as string;
      const takes = op.requestBody ? refName(Object.values(op.requestBody.content as Record<string, any>)[0].schema) : "";
      const answers = Object.entries(op.responses as Record<string, any>)
        .filter(([code]) => code !== "default")
        .map(([code, answer]) => {
          const status = Number(code);
          const shape = answer.content
            ? refName(Object.values(answer.content as Record<string, any>)[0].schema) || "not JSON"
            : status < 300 && status !== 204
              ? "not JSON"
              : "";
          return `\`${code}\`${shape ? ` ${shape}` : ""}`;
        })
        .join(", ");
      const need = op["x-piazza-token"] === "never" ? "-" : `\`${op["x-piazza-token"]}\``;
      const signed = { session: "yes", none: "no", scim: "SCIM" }[op["x-piazza-session"] as Session];
      const query = ((op.parameters ?? []) as { name: string; in: string }[])
        .filter((p) => p.in === "query")
        .map((p) => `\`${p.name}\``)
        .join(" ");
      const summary = ((op.summary as string | undefined) ?? "").replace(/\|/g, "\\|");
      if (!byTag.has(tag)) byTag.set(tag, []);
      byTag.get(tag)!.push(`| \`${method.toUpperCase()}\` | \`${path}\` | ${signed} | ${need} | ${query} | ${takes} | ${answers} | ${summary} |`);
    }
  }
  for (const tag of [...byTag.keys()].sort()) {
    out.push(`## ${tag}`, "", "| | Route | Signed in | Token | Query | Takes | Answers | |", "| --- | --- | --- | --- | --- | --- | --- | --- |", ...byTag.get(tag)!, "");
  }
  const events = (doc.paths["/api/w/{workspace}/events"]?.get as Record<string, any> | undefined)?.["x-piazza-events"] as Record<string, any> | undefined;
  if (events) {
    out.push(
      "## The stream of events",
      "",
      "What `GET /api/w/{workspace}/events` writes, besides `ready`, `missed` and `closed`: each event's data is `{topic, data}`, and `data` is the shape below. The ones marked *asked* are sent only to a stream that names them in `?events=`.",
      "",
      "| Topic | Event | Data | |",
      "| --- | --- | --- | --- |",
    );
    for (const e of Object.values(events)) out.push(`| \`${e.topic}\` | \`${e.event}\` | ${refName(e.data)} | ${e.askedOnly ? "asked" : ""} |`);
    out.push("");
  }
  out.push(
    "## The shapes",
    "",
    "What each name above holds: a field and its type, `?` where it may be left out. A `$Request` is a body as the server reads it, where every field may be left out or null.",
    "",
  );
  for (const [name, schema] of Object.entries(doc.components.schemas as Record<string, any>)) {
    const props = schema.properties as Record<string, any> | undefined;
    if (!props) {
      out.push(`- \`${name}\`: ${typeText(schema)}`);
      continue;
    }
    const required = new Set<string>(schema.required ?? []);
    const fields = Object.entries(props).map(([f, t]) => `\`${f}${required.has(f) ? "" : "?"}\` ${typeText(t)}`);
    out.push(`- \`${name}\`: ${fields.join(", ") || "nothing"}`);
  }
  out.push("");
  return out.join("\n");
}

// a schema in a few words, as a field's type is written in the list of shapes
function typeText(schema: any): string {
  if (schema === undefined || Object.keys(schema).length === 0) return "anything";
  if (schema.$ref) return refName(schema).replace(/`/g, "");
  if (schema.enum) return schema.enum.map((v: unknown) => JSON.stringify(v)).join(" | ");
  if ("const" in schema) return JSON.stringify(schema.const);
  if (schema.anyOf) return schema.anyOf.map(typeText).join(" | ");
  if (Array.isArray(schema.type)) return schema.type.join(" | ");
  if (schema.type === "array") return `${typeText(schema.items)}[]`;
  if (schema.type === "string" && schema.format === "binary") return "file";
  if (schema.type === "object" && schema.properties) {
    return `{ ${Object.entries(schema.properties as Record<string, any>).map(([f, t]) => `${f}: ${typeText(t)}`).join(", ")} }`;
  }
  return String(schema.type ?? "anything");
}

function refName(schema: any): string {
  const ref = schema?.$ref as string | undefined;
  return ref ? `\`${ref.split("/").pop()}\`` : "";
}
