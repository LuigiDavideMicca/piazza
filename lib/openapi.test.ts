import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { build, parseDeclarations, parseGoFuncs, parseMounts, parseStreamable, parseTokenRoutes, parseType, routeFacts, schemaOf, summaryOf } from "./openapi";
import { sources, written } from "../scripts/openapi";

const root = join(import.meta.dir, "..");

describe("reading what borgogen writes", () => {
  test("the types it writes", () => {
    expect(parseType("string")).toEqual({ kind: "prim", name: "string" });
    expect(parseType("Array<Message> | null")).toEqual({ kind: "union", of: [{ kind: "array", of: { kind: "ref", name: "Message" } }, { kind: "prim", name: "null" }] });
    expect(parseType('("owner" | "admin") | null')).toEqual({
      kind: "union",
      of: [
        { kind: "lit", value: "owner" },
        { kind: "lit", value: "admin" },
        { kind: "prim", name: "null" },
      ],
    });
    expect(parseType("{ p256dh?: string | null; auth?: string | null } | null").kind).toBe("union");
    expect(parseType("globalThis.Blob | null")).toEqual({ kind: "union", of: [{ kind: "prim", name: "binary" }, { kind: "prim", name: "null" }] });
    expect(() => parseType("Map<string, number>")).toThrow();
    expect(() => parseType("string string")).toThrow();
  });

  test("and the schemas they become", () => {
    expect(schemaOf(parseType("string | null"))).toEqual({ type: ["string", "null"] });
    expect(schemaOf(parseType('"owner" | "guest"'))).toEqual({ enum: ["owner", "guest"] });
    expect(schemaOf(parseType("Message | null"))).toEqual({ anyOf: [{ $ref: "#/components/schemas/Message" }, { type: "null" }] });
    expect(schemaOf(parseType("Array<number>"))).toEqual({ type: "array", items: { type: "number" } });
    expect(schemaOf(parseType("unknown"))).toEqual({});
  });

  test("interfaces, routes and events", () => {
    const dts = [
      "export interface Done {",
      "  ok: boolean;",
      "  why?: string | null;",
      "}",
      "type __app_Channel = Channel;",
      'declare module "borgo-framework" {',
      "  interface ApiRoutes {",
      '    "POST /api/w/{workspace}/channels": { response: __app_Channel; request: NewChannel$Request };',
      '    "POST /api/profile/avatar": { response: Profile; request: AvatarForm$Request; multipart: true };',
      "  }",
      "  interface WsEvents {",
      "    [k: `channel:${string}/message`]: Message;",
      "  }",
      "}",
    ].join("\n");
    const { types, routes, wsEvents } = parseDeclarations(dts);
    expect(types.get("Done")).toEqual({
      kind: "object",
      fields: [
        { name: "ok", optional: false, type: { kind: "prim", name: "boolean" } },
        { name: "why", optional: true, type: { kind: "union", of: [{ kind: "prim", name: "string" }, { kind: "prim", name: "null" }] } },
      ],
    });
    expect(routes).toEqual([
      { method: "POST", path: "/api/w/{workspace}/channels", response: "Channel", request: "NewChannel$Request", multipart: false },
      { method: "POST", path: "/api/profile/avatar", response: "Profile", request: "AvatarForm$Request", multipart: true },
    ]);
    expect(wsEvents.get("channel/message")).toBe("Message");
  });

  test("a summary is a sentence, and short", () => {
    expect(summaryOf("Mine, or with ?all=1 and as an owner, everybody's.")).toBe("Mine, or with ?all=1 and as an owner, everybody's.");
    expect(summaryOf("one thing: and another")).toBe("one thing");
    expect(summaryOf("a ".repeat(200)).length).toBeLessThanOrEqual(161);
  });
});

describe("reading what a handler does from its Go", () => {
  const go = [
    "func short(w http.ResponseWriter) { w.WriteHeader(http.StatusNoContent) }",
    "",
    "func idQuery(r *http.Request, name string) (int64, bool) {",
    "\traw := r.URL.Query().Get(name)",
    "\treturn 0, raw != \"\"",
    "}",
    "",
    "func mine(w http.ResponseWriter, r *http.Request) (Me, bool) {",
    "\tme, ok := borgo.GetSession[Me](r)",
    "\tif !ok {",
    '\t\tfail(w, http.StatusUnauthorized, "sign in to continue")',
    "\t\treturn Me{}, false",
    "\t}",
    "\treturn me, true",
    "}",
    "",
    "func listThings(w http.ResponseWriter, r *http.Request) {",
    "\tif _, ok := mine(w, r); !ok {",
    "\t\treturn",
    "\t}",
    '\tbefore, _ := idQuery(r, "before")',
    "\tq := r.URL.Query()",
    '\tif q.Get("q") == "" || r.URL.Query().Has("all") {',
    '\t\tfail(w, http.StatusBadRequest, "no")',
    "\t}",
    "\tborgo.JSON(w, http.StatusOK, before)",
    "}",
    "",
    "func (s *store) answer(w http.ResponseWriter, r *http.Request) {",
    "\tborgo.JSON(w, http.StatusCreated, s)",
    "}",
    "",
    "func open(w http.ResponseWriter, r *http.Request) {",
    "\tthe.answer(w, r)",
    "\tshort(w)",
    "}",
  ].join("\n");
  const funcs = parseGoFuncs({ "x.go": go });

  test("the query it reads, by name or through a helper given the name", () => {
    expect(routeFacts(funcs, "listThings").query).toEqual(["all", "before", "q"]);
  });

  test("the statuses it answers with when it does what was asked, a refusal's left out", () => {
    expect(routeFacts(funcs, "listThings").success).toEqual([200]);
    // through a method, and a function of one line
    expect(routeFacts(funcs, "open").success).toEqual([201, 204]);
    expect(routeFacts(funcs, "borgo.Signup(&auth, register)").success).toEqual([201]);
  });

  test("whether it asks for a session", () => {
    expect(routeFacts(funcs, "listThings").session).toBe("session");
    expect(routeFacts(funcs, "open").session).toBe("none");
  });

  test("the handler of each route, the ones a file mounts itself among them", () => {
    const mounts = parseMounts('\tborgo.Handle("GET /api/things", listThings)\n', { "u.go": '\tborgo.Handle("POST /api/signup", borgo.Signup(&auth, register))\n' });
    expect(mounts.get("GET /api/things")).toBe("listThings");
    expect(mounts.get("POST /api/signup")).toBe("borgo.Signup(&auth, register)");
  });
});

describe("the reference of this api", () => {
  const built = existsSync(join(root, ".borgo/api-types.d.ts"));

  test.skipIf(!built)("is as the code is: run bun scripts/openapi.ts when this fails", () => {
    const { json, md } = written(root);
    expect(readFileSync(join(root, "api/openapi.json"), "utf8").replace(/\r\n/g, "\n")).toBe(json);
    expect(readFileSync(join(root, "docs/api-reference.md"), "utf8").replace(/\r\n/g, "\n")).toBe(md);
  });

  test.skipIf(!built)("marks every route with what api/tokenroutes.go says a token needs", () => {
    const src = sources(root);
    const doc = build(src);
    const needs = parseTokenRoutes(src.tokenRoutes);
    expect(needs.size).toBeGreaterThan(150);
    let seen = 0;
    for (const [path, ops] of Object.entries(doc.paths)) {
      for (const [method, op] of Object.entries(ops)) {
        const key = `${method.toUpperCase()} ${path}`;
        const need = (op as Record<string, unknown>)["x-piazza-token"];
        expect([key, need]).toEqual([key, needs.get(key) ?? "never"]);
        seen++;
      }
    }
    expect(seen).toBeGreaterThan(150);
    expect((doc.paths["/api/w/{workspace}/events"] as any).get["x-piazza-token"]).toBe("read");
    expect((doc.paths["/api/w/{workspace}/tokens"] as any).post["x-piazza-token"]).toBe("never");
    expect((doc.paths["/api/admin/users"] as any).get.security).toEqual([{ session: [] }]);
  });

  test.skipIf(!built)("gives each route its query, its own statuses, and who it opens to", () => {
    const doc = build(sources(root)) as any;
    const op = (path: string, method: string) => doc.paths[path][method];
    const query = (o: any) => (o.parameters ?? []).filter((p: any) => p.in === "query").map((p: any) => p.name);
    expect(query(op("/api/w/{workspace}/channels/{channel}/messages", "get"))).toEqual(["after", "around", "before", "limit"]);
    expect(query(op("/api/w/{workspace}/search", "get"))).toContain("q");
    expect(query(op("/api/w/{workspace}/events", "get"))).toEqual(["events"]);
    expect(Object.keys(op("/api/w/{workspace}/channels", "post").responses)).toEqual(["201", "default"]);
    expect(Object.keys(op("/api/scim/v2/Users/{id}", "delete").responses)).toEqual(["204", "default"]);
    expect(Object.keys(op("/api/sso/start", "get").responses)).toEqual(["303", "default"]);
    // no route is left with a range where its status should be
    expect(JSON.stringify(doc.paths)).not.toContain('"2XX"');
    for (const [path, method] of [["/api/instance", "get"], ["/api/login", "post"], ["/api/hooks/{token}", "post"], ["/api/openapi.json", "get"]]) {
      expect([path, op(path, method)["x-piazza-session"], op(path, method).security]).toEqual([path, "none", []]);
    }
    expect(op("/api/admin/users", "get")["x-piazza-session"]).toBe("session");
    expect(op("/api/w/{workspace}/channels", "get")["x-piazza-session"]).toBe("session");
    expect(op("/api/scim/v2/Users", "get").security).toEqual([{ scim: [] }]);
  });

  test.skipIf(!built)("names a shape for every event a stream carries, and none of a call or a draft", () => {
    const src = sources(root);
    const stream = parseStreamable(src.events);
    const events = (build(src).paths["/api/w/{workspace}/events"] as any).get["x-piazza-events"] as Record<string, any>;
    for (const [kind, names] of stream.byKind) {
      for (const e of names) expect([`${kind}/${e}`, events[`${kind}/${e}`]?.data?.$ref]).toEqual([`${kind}/${e}`, expect.stringMatching(/^#\/components\/schemas\//)]);
    }
    expect(Object.keys(events).some((k) => /voice|draft/.test(k))).toBe(false);
  });

  test.skipIf(!built)("refers to no shape it does not hold", () => {
    const doc = build(sources(root));
    const refs = [...JSON.stringify(doc).matchAll(/"#\/components\/schemas\/([^"]+)"/g)].map((m) => m[1]);
    for (const name of new Set(refs)) expect([name, name in doc.components.schemas]).toEqual([name, true]);
  });
});
