import { ApiError, type ActionContext, type LoaderContext, type Session } from "borgo-framework";

// what every page of a workspace loads for the frame around it.
// middleware.ts has already turned away whoever is not a member
export async function frame({ api, params, session }: LoaderContext) {
  const view = await api("GET /api/w/{workspace}", { params: { workspace: params.slug } });
  return { view, me: session as Session };
}

// an action's refusal, in the api's own words
export function refusal(error: unknown, fallback: string) {
  if (error instanceof ApiError && error.status < 500) {
    const detail = error.body as { error?: string; field?: string } | undefined;
    return { error: detail?.error ?? fallback, field: detail?.field };
  }
  throw error;
}

export async function fields({ request }: ActionContext) {
  const form = await request.formData();
  return (name: string) => String(form.get(name) ?? "").trim();
}
