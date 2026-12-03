import { ApiError, CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import { Plaza } from "@/components/Site";
import { safeNext } from "@/lib/format";

export const head = { title: "Log in · piazza" };

export async function loader({ request, session }: LoaderContext) {
  const next = safeNext(new URL(request.url).searchParams.get("next"));
  if (session) return redirect(next);
  return { next };
}

export async function action({ request, api }: ActionContext) {
  const form = await request.formData();
  const username = String(form.get("username") ?? "").trim();
  const password = String(form.get("password") ?? "");
  try {
    await api("POST /api/login", { body: { username, password } });
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 400)) {
      return { error: "wrong username or password", username };
    }
    if (error instanceof ApiError && error.status === 503) {
      return { error: "too many people are signing in at once. Try again in a moment", username };
    }
    throw error;
  }
  return redirect(safeNext(String(form.get("next") ?? "")));
}

export default function Login({ next, actionData }: { next: string; actionData?: { error?: string; username?: string } }) {
  const carry = next === "/app" ? "" : `?next=${encodeURIComponent(next)}`;
  return (
    <Plaza>
      <h1>Welcome back</h1>
      <form method="post" className="stack">
        <CsrfField />
        <input type="hidden" name="next" value={next} />
        <label className="field">
          <span>Username</span>
          <input name="username" defaultValue={actionData?.username} autoComplete="username" autoFocus required />
        </label>
        <label className="field">
          <span>Password</span>
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        {actionData?.error && (
          <p className="error" role="alert">
            {actionData.error}
          </p>
        )}
        <button type="submit" className="button">
          Log in
        </button>
      </form>
      <p className="quiet">
        New here? <a href={`/signup${carry}`}>Create an account</a>.
      </p>
    </Plaza>
  );
}
