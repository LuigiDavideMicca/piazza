import { ApiError, CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";

export const head = { title: "Open a workspace · piazza" };

export async function loader({ api }: LoaderContext) {
  try {
    await api("GET /api/me");
    return redirect("/app");
  } catch {
    return {};
  }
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
      return { error: detail?.error ?? "could not create the account", field: detail?.field, values: body };
    }
    throw error;
  }
  return redirect("/app");
}

export default function SignUp({
  actionData,
}: {
  actionData?: { error?: string; field?: string; values?: Record<string, string> };
}) {
  const v = actionData?.values ?? {};
  const bad = (name: string) => (actionData?.field === name ? "field bad" : "field");
  return (
    <main className="narrow">
      <h1>Open a workspace</h1>
      <form method="post" className="stack">
        <CsrfField />
        <label className={bad("displayName")}>
          <span>Your name</span>
          <input name="displayName" defaultValue={v.displayName} autoComplete="name" />
        </label>
        <label className={bad("email")}>
          <span>Email</span>
          <input name="email" type="email" defaultValue={v.email} autoComplete="email" />
        </label>
        <label className={bad("username")}>
          <span>Username</span>
          <input name="username" defaultValue={v.username} autoComplete="username" />
        </label>
        <label className={bad("password")}>
          <span>Password</span>
          <input name="password" type="password" autoComplete="new-password" />
        </label>
        {actionData?.error && <p className="error">{actionData.error}</p>}
        <button type="submit">Create the account</button>
      </form>
      <p className="quiet">
        Already have one? <a href="/login">Log in</a>.
      </p>
    </main>
  );
}
