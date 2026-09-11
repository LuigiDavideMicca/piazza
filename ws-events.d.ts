// Topics whose NAME is computed get no generated types: borgogen reads
// borgo.Push calls, and `"channel:" + id` is not a literal. Every realtime
// app has per-entity topics, so the headline "typed payloads end to end"
// degrades to `unknown` exactly where it is needed. Declared by hand here -
// the same file the docs offer for browser-published events - and kept in
// sync with api/messages.go by nothing at all. See FRICTION F7.
import type { Message } from "@/.borgo/api-types";

declare module "borgo-framework" {
  interface WsEvents {
    [key: `channel:${string}/message`]: Message;
  }
}
export {};
