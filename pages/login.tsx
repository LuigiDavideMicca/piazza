import { ApiError, CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import { Plaza } from "@/components/Site";
import { titled } from "@/lib/head";
import { parts, refused, useT } from "@/lib/i18n";
import { safeNext } from "@/lib/format";
import { instanceOf, said } from "@/lib/server";

export const head = titled(({ t }) => t("Log in"));

// what brought somebody here from another page of the app
const NOTES: Record<string, string> = {
  reset: "Password changed. Log in with the new one.",
  verified: "Address confirmed. Log in to carry on.",
  gone: "Your account and what was only yours are deleted. Arrivederci.",
  "sso-failed": "That sign-in did not complete. Try it again.",
  "sso-expired": "That sign-in ran out of time. Begin it again.",
  "sso-down": "The sign-in service could not be reached. Try again in a moment, or use your password.",
  "sso-unverified": "The sign-in service has not confirmed your email address, so it names no account here.",
  "sso-domain": "Accounts on this server are for other addresses than the one you signed in with.",
  "sso-no-account": "There is no account here for that address. This server makes new ones from an invite link: follow yours and create the account there, then sign in this way.",
};

export async function loader(context: LoaderContext) {
  const { request, session } = context;
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get("next"));
  if (session) return redirect(next);
  const instance = await instanceOf(context);
  return { next, note: NOTES[url.searchParams.get("note") ?? ""] ?? "", sso: instance.sso, providerOnly: instance.signin === "provider", opens: instance.signups === "open" || instance.empty };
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
    // SIGNIN=provider: a password opens nothing but the way in kept for the
    // instance's admins, and a wrong one is answered in the same words
    if (error instanceof ApiError && error.status === 403) {
      return { error: "a password signs in only the instance's admins named for the day the sign-in service is down", username };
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

type Data = { error?: string; username?: string; needsCode?: boolean };

export default function Login({ next, note, sso, providerOnly, opens, actionData }: { next: string; note: string; sso: string; providerOnly: boolean; opens: boolean; actionData?: Data }) {
  const t = useT();
  const carry = next === "/app" ? "" : `?next=${encodeURIComponent(next)}`;
  // a full page load on purpose: the address answers with a redirect to another site
  const provider = (className: string) => (
    <a className={className} href={`/api/sso/start?next=${encodeURIComponent(next)}`}>
      {t("Continue with {sso}", { sso })}
    </a>
  );
  if (providerOnly) {
    // SIGNIN=provider: the provider is the door. The password is kept folded
    // away for the instance's admins on the day the provider is down
    return (
      <Plaza>
        <h1>{t("Welcome back")}</h1>
        {note && !actionData && (
          <p className="notice" role="status">
            {t(note)}
          </p>
        )}
        <p className="lead">{t("This server signs people in through {sso}, and only that way: no password is asked here.", { sso })}</p>
        <p>{provider("button")}</p>
        {opens && <p className="quiet">{t("New here? The first time you continue with {sso}, your account is made.", { sso })}</p>}
        <details className="fold" open={Boolean(actionData) || undefined}>
          <summary>{t("Sign-in for the instance's admins, when the sign-in service is down")}</summary>
          <PasswordForm next={next} actionData={actionData} />
        </details>
      </Plaza>
    );
  }
  return (
    <Plaza>
      <h1>{t("Welcome back")}</h1>
      {note && !actionData && (
        <p className="notice" role="status">
          {t(note)}
        </p>
      )}
      <PasswordForm next={next} actionData={actionData} autoFocus />
      {sso && <p>{provider("button quiet")}</p>}
      <p className="quiet">
        {parts(t("New here? {link}."), { link: <a href={`/signup${carry}`}>{t("Create an account")}</a> })}
      </p>
    </Plaza>
  );
}

function PasswordForm({ next, actionData, autoFocus }: { next: string; actionData?: Data; autoFocus?: boolean }) {
  const t = useT();
  return (
    <form method="post" className="stack">
      <CsrfField />
      <input type="hidden" name="next" value={next} />
      <label className="field">
        <span>{t("Username or email")}</span>
        <input name="username" defaultValue={actionData?.username} autoComplete="username" autoCapitalize="none" autoFocus={autoFocus} required />
      </label>
      <label className="field">
        <span>{t("Password")}</span>
        <input name="password" type="password" autoComplete="current-password" required autoFocus={actionData?.needsCode ? false : undefined} />
      </label>
      {actionData?.needsCode && (
        <label className="field">
          <span>{t("The code your authenticator shows")}</span>
          <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={24} autoFocus required />
          <small className="quiet">{t("Six digits, or one of the codes you kept for a lost phone. Type your password again with it.")}</small>
        </label>
      )}
      {actionData?.error && (
        <p className="error" role="alert">
          {refused(t, actionData.error)}
        </p>
      )}
      <button type="submit" className="button">
        {t("Log in")}
      </button>
      <p className="fine-print">
        <a href="/forgot">{t("Forgot your password?")}</a>
      </p>
    </form>
  );
}
