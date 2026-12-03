import { ApiError, CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import { Plaza } from "@/components/Site";
import { safeNext } from "@/lib/format";

export const head = { title: "Create an account · piazza" };

export async function loader({ request, session }: LoaderContext) {
  const next = safeNext(new URL(request.url).searchParams.get("next"));
  if (session) return redirect(next);
  return { next };
}

export async function action({ request, api }: ActionContext) {
  const form = await request.formData();
  const body = {
    email: String(form.get("email") ?? "").trim(),
    username: String(form.get("username") ?? "").trim(),
    displayName: String(form.get("displayName") ?? "").trim(),
    password: String(form.get("password") ?? ""),
  };
  try {
    await api("POST /api/signup", { body });
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) {
      // the api answers {error, field}; the field is what the form needs to
      // point at the right input
      const detail = error.body as { error?: string; field?: string } | undefined;
      const { password: _, ...values } = body;
      return { error: detail?.error ?? "could not create the account", field: detail?.field, values };
    }
    throw error;
  }
  return redirect(safeNext(String(form.get("next") ?? "")));
}

type Data = { error?: string; field?: string; values?: Record<string, string> };

export default function SignUp({ next, actionData }: { next: string; actionData?: Data }) {
  const v = actionData?.values ?? {};
  const carry = next === "/app" ? "" : `?next=${encodeURIComponent(next)}`;
  const field = (name: string, label: string, props: Record<string, unknown>, hint?: string) => {
    const bad = actionData?.field === name;
    return (
      <label className={bad ? "field bad" : "field"}>
        <span>{label}</span>
        <input name={name} aria-invalid={bad || undefined} required {...props} />
        {bad ? <small role="alert">{actionData?.error}</small> : hint ? <small>{hint}</small> : null}
      </label>
    );
  };
  return (
    <Plaza>
      <h1>Take a house on the square</h1>
      <form method="post" className="stack">
        <CsrfField />
        <input type="hidden" name="next" value={next} />
        {field("displayName", "Your name", { defaultValue: v.displayName, autoComplete: "name", autoFocus: true, maxLength: 60 })}
        {field("email", "Email", { defaultValue: v.email, type: "email", autoComplete: "email" })}
        {field("username", "Username", { defaultValue: v.username, autoComplete: "username", maxLength: 31 }, "what people type after @ to call you")}
        {field("password", "Password", { type: "password", autoComplete: "new-password", minLength: 10 }, "at least 10 characters")}
        {actionData?.error && !actionData.field && (
          <p className="error" role="alert">
            {actionData.error}
          </p>
        )}
        <button type="submit" className="button">
          Create the account
        </button>
      </form>
      <p className="quiet">
        Already have one? <a href={`/login${carry}`}>Log in</a>.
      </p>
    </Plaza>
  );
}
