// The api's reference, written from what is already true of it: the routes
// borgogen recorded of the handlers (.borgo/api-routes.json: each one's
// query, statuses, session and the words above it), the shapes it wrote
// (.borgo/api-types.d.ts), what a token may call (api/tokenroutes.go) and
// what a stream of events carries (api/events.go). borgo has no OpenAPI of
// its own, so this reads its output; nothing here is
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

export type Sources = {
  dts: string; // .borgo/api-types.d.ts
  routes: string; // .borgo/api-routes.json
  tokenRoutes: string; // api/tokenroutes.go
  events: string; // api/events.go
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
  const wsEvents = new Map<string, string>();
  for (const line of lines) {
    const e = /^    \[k: `(\w+):\$\{string\}\/([\w-]+)`\]: ([\w$]+);$/.exec(line);
    if (e) wsEvents.set(`${e[1]}/${e[2]}`, aliases.get(e[3]) ?? e[3]);
  }
  return { types, aliases, wsEvents };
}

// --- the Go side -----------------------------------------------------------------------

export function parseTokenRoutes(go: string): Map<string, Need> {
  const out = new Map<string, Need>();
  for (const m of go.matchAll(/^\t"([A-Z]+ \/\S+)":\s+(tokenNever|tokenReads|tokenWrites),$/gm)) {
    out.set(m[1], m[2] === "tokenReads" ? "read" : m[2] === "tokenWrites" ? "write" : "never");
  }
  return out;
}

// --- what borgogen records of each route ----------------------------------------------
//
// .borgo/api-routes.json, borgo 1.5.0's answer to FRICTION.md F40: for each
// route the handler that serves it, the words above it, the query it reads,
// the statuses it answers with on success, and whether it needs a session.
// What borgo cannot know is said here and nowhere else: that a route reading
// the Authorization header itself is the directory's SCIM door, and the
// status of a route whose handler hands the answer to one of borgo's own
// (F43).

export type Session = "session" | "none" | "scim";

export type RouteRecord = {
  method: string;
  path: string;
  pattern: string;
  handler: string;
  doc?: string;
  response: string;
  request?: string;
  multipart?: boolean;
  query: string[];
  status: number[];
  session: "required" | "optional" | "none";
  auth: ("session" | "authorization")[];
};

export function parseRoutes(json: string): RouteRecord[] {
  const doc = JSON.parse(json) as { version: number; routes: RouteRecord[] };
  if (doc.version !== 1) throw new Error(`.borgo/api-routes.json is version ${doc.version}, and this reader knows version 1`);
  return doc.routes;
}

// a route whose handler ends in one of borgo's, which borgogen follows only
// when it is mounted itself (FRICTION.md F43): piazza's logout sets the
// language cookie first, and the provider's doors are oidc.Flow's behind
// piazza's limit and its 404 for a server without a provider. What borgo's
// handler reads and answers is said here
const OWN_HANDLERS: Record<string, { status: number[]; query?: string[] }> = {
  "POST /api/logout": { status: [204] },
  "GET /api/sso/start": { status: [303], query: ["next"] },
  "GET /api/sso/callback": { status: [303], query: ["code", "error", "error_description", "state"] },
  "POST /api/sso/backchannel": { status: [200] },
};

export function sessionOf(r: RouteRecord): Session {
  // the only routes that read Authorization themselves are SCIM's: a token
  // of the app's (pz_…) is turned into a session by api/middleware.go
  if (r.auth.includes("authorization")) return "scim";
  return r.session === "required" ? "session" : "none";
}

export function statusOf(r: RouteRecord): number[] {
  const codes = OWN_HANDLERS[r.pattern]?.status ?? r.status;
  // a handler that names no status answers 200, as Go answers a body
  // written without one
  return codes.length ? [...codes].sort((a, b) => a - b) : [200];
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
  const { types, aliases, wsEvents } = parseDeclarations(src.dts);
  const named = (s: string) => aliases.get(s) ?? s;
  const routes = parseRoutes(src.routes);
  const needs = parseTokenRoutes(src.tokenRoutes);
  const stream = parseStreamable(src.events);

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
    const key = r.pattern;
    const need: Need = needs.get(key) ?? "never";
    const session = sessionOf(r);
    const words = r.doc ?? "";
    const params = [
      ...[...r.path.matchAll(/\{(\w+)\}/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "string" } })),
      ...[...new Set([...r.query, ...(OWN_HANDLERS[key]?.query ?? [])])].sort().map((name) => ({ name, in: "query", required: false, schema: { type: "string" } })),
    ];
    const codes = statusOf(r);
    const odd = NOT_JSON[key];
    const answer =
      odd !== undefined
        ? { description: odd.words, content: { [odd.type]: { schema: { $ref: "#/components/schemas/StreamEvent" } } } }
        : r.response === "unknown"
          ? { description: "Not JSON: a file, a page to go to, or a download." }
          : { description: "What it answers.", content: { "application/json": { schema: schemaOf(parseType(named(r.response))) } } };
    const op: Record<string, unknown> = {
      operationId: r.handler || `${r.method.toLowerCase()}${r.path.replace(/\W+/g, "_")}`,
      summary: summaryOf(words) || undefined,
      description: [unwrap(words), TOKEN_WORDS[need]].filter(Boolean).join("\n\n"),
      tags: [tagOf(r.path)],
      "x-piazza-token": need,
      "x-piazza-session": session,
      security: SECURITY[session](need),
      ...(params.length ? { parameters: params } : {}),
      ...(r.request
        ? {
            requestBody: {
              required: true,
              content: { [r.multipart ? "multipart/form-data" : "application/json"]: { schema: schemaOf(parseType(named(r.request))) } },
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
        "The query a route reads, each answer it gives on success with its own status, and whether it needs a session are what borgogen recorded of the handlers' Go. A query parameter's meaning is in the route's description.",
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
