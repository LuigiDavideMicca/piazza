import { ApiError, type ActionContext, type LoaderContext, type Session } from "borgo-framework";

// what every page of a workspace loads for the frame around it.
// middleware.ts has already turned away whoever is not a member
export async function frame({ api, params, session }: LoaderContext) {
  const view = await api("GET /api/w/{workspace}", { params: { workspace: params.slug } });
  return { view, me: session as Session };
}

// what whoever runs this server decided: who may sign up, whether it sends
// mail, who to write to. Asked by the pages that say any of it
export function instanceOf({ api }: Pick<LoaderContext, "api">) {
  return api("GET /api/instance");
}

// an action's refusal, in the api's own words
export function refusal(error: unknown, fallback: string) {
  if (error instanceof ApiError && error.status < 500) {
    const detail = error.body as { error?: string; field?: string } | undefined;
    return { error: detail?.error ?? fallback, field: detail?.field };
  }
  // the api is busy hashing passwords and shed this one: a moment, not a fault
  if (error instanceof ApiError && error.status === 503) {
    const detail = error.body as { error?: string } | undefined;
    return { error: detail?.error ?? "too much is happening at once. Try again in a moment", field: undefined };
  }
  throw error;
}

export async function fields({ request }: ActionContext) {
  const form = await request.formData();
  return (name: string) => String(form.get(name) ?? "").trim();
}
