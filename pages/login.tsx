import { ApiError, CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import { Plaza } from "@/components/Site";
import { safeNext } from "@/lib/format";
import { said } from "@/lib/server";

export const head = { title: "Log in · piazza" };

// what brought somebody here from another page of the app
const NOTES: Record<string, string> = {
  reset: "Password changed. Log in with the new one.",
  verified: "Address confirmed. Log in to carry on.",
  gone: "Your account and what was only yours are deleted. Arrivederci.",
};

export async function loader({ request, session }: LoaderContext) {
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get("next"));
  if (session) return redirect(next);
  return { next, note: NOTES[url.searchParams.get("note") ?? ""] ?? "" };
}

export async function action({ request, api }: ActionContext) {
  const form = await request.formData();
  const username = String(form.get("username") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const code = String(form.get("code") ?? "").trim();
  try {
    await api("POST /api/login", { body: { username, password, code } });
  } catch (error) {
    // the password was right and the account asks for a second step: the
    // form comes back with a place for the code
    if (error instanceof ApiError && error.status === 401 && said(error).field === "code") {
      return { error: code ? said(error).error : "", username, needsCode: true };
    }
    if (error instanceof ApiError && (error.status === 401 || error.status === 400)) {
      return { error: "wrong name or password", username };
    }
    if (error instanceof ApiError && error.status === 429) {
      return { error: said(error).error ?? "too many attempts. Try again in a minute", username };
    }
    if (error instanceof ApiError && error.status === 503) {
      return { error: "too many people are signing in at once. Try again in a moment", username };
    }
    throw error;
  }
  return redirect(safeNext(String(form.get("next") ?? "")));
}

export default function Login({ next, note, actionData }: { next: string; note: string; actionData?: { error?: string; username?: string; needsCode?: boolean } }) {
  const carry = next === "/app" ? "" : `?next=${encodeURIComponent(next)}`;
  return (
    <Plaza>
      <h1>Welcome back</h1>
      {note && !actionData && (
        <p className="notice" role="status">
          {note}
        </p>
      )}
      <form method="post" className="stack">
        <CsrfField />
        <input type="hidden" name="next" value={next} />
        <label className="field">
          <span>Username or email</span>
          <input name="username" defaultValue={actionData?.username} autoComplete="username" autoCapitalize="none" autoFocus required />
        </label>
        <label className="field">
          <span>Password</span>
          <input name="password" type="password" autoComplete="current-password" required autoFocus={actionData?.needsCode ? false : undefined} />
        </label>
        {actionData?.needsCode && (
          <label className="field">
            <span>The code your authenticator shows</span>
            <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={24} autoFocus required />
            <small className="quiet">Six digits, or one of the codes you kept for a lost phone. Type your password again with it.</small>
          </label>
        )}
        {actionData?.error && (
          <p className="error" role="alert">
            {actionData.error}
          </p>
        )}
        <button type="submit" className="button">
          Log in
        </button>
        <p className="fine-print">
          <a href="/forgot">Forgot your password?</a>
        </p>
      </form>
      <p className="quiet">
        New here? <a href={`/signup${carry}`}>Create an account</a>.
      </p>
    </Plaza>
  );
}
