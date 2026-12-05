import { ApiError, type ActionContext, type LoaderContext, type Session } from "borgo-framework";
import type { WorkspaceView } from "@/.borgo/api-types";

// The workspace as this person sees it. The layout around every page of a
// workspace loads it for the frame, and a page that decides something by it -
// a role - asks too. The loaders of a route run side by side on the same
// request, and once() is what they share: asked twice, fetched once.
// middleware.ts has already turned away whoever is not a member
export async function frame({ api, params, session, once }: LoaderContext) {
  const view: WorkspaceView = await once("frame", () => api("GET /api/w/{workspace}", { params: { workspace: params.slug } }));
  return { view, me: session as Session };
}

// what whoever runs this server decided: who may sign up, whether it sends
// mail, who to write to. Asked by the pages that say any of it
export function instanceOf({ api }: Pick<LoaderContext, "api">) {
  return api("GET /api/instance");
}

// What the api said when it refused: {error, field}. ApiError.body is the
// response's text, not its json - read as an object, it has no fields at all,
// and every form fell back to its own vague sentence. Anything that is not
// the api's json (a proxy's html, a cut-off body) says nothing
export function said(error: ApiError): { error?: string; field?: string } {
  try {
    const body: unknown = JSON.parse(error.body);
    if (typeof body !== "object" || body === null) return {};
    const { error: words, field } = body as Record<string, unknown>;
    return { error: typeof words === "string" ? words : undefined, field: typeof field === "string" ? field : undefined };
  } catch {
    return {};
  }
}

// an action's refusal, in the api's own words
export function refusal(error: unknown, fallback: string) {
  if (error instanceof ApiError && error.status < 500) {
    const detail = said(error);
    return { error: detail.error ?? fallback, field: detail.field };
  }
  // the api is busy hashing passwords and shed this one: a moment, not a fault
  if (error instanceof ApiError && error.status === 503) {
    return { error: said(error).error ?? "too much is happening at once. Try again in a moment", field: undefined };
  }
  throw error;
}

export async function fields({ request }: ActionContext) {
  const form = await request.formData();
  const one = (name: string) => String(form.get(name) ?? "").trim();
  // every value under a name: a list of ticked boxes
  return Object.assign(one, { all: (name: string) => form.getAll(name).map((v) => String(v).trim()) });
}
