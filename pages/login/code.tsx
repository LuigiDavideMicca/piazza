import { ApiError, CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import { Plaza } from "@/components/Site";
import { safeNext } from "@/lib/format";
import { titled } from "@/lib/head";
import { refused, useT } from "@/lib/i18n";
import { said } from "@/lib/server";

export const head = titled(({ t }) => t("A second step at sign-in"));

// The second half of a sign-in through the identity provider, where
// SSO_SECOND_STEP is "piazza" and the account has a second step: the
// provider said who this is, and the api is holding the sign-in for five
// minutes, under a cookie this page's action hands back with the code.
export async function loader({ session }: LoaderContext) {
  if (session) return redirect("/app");
  return {};
}

export async function action({ request, api }: ActionContext) {
  const code = String((await request.formData()).get("code") ?? "").trim();
  try {
    const { next } = await api("POST /api/sso/second-step", { body: { code } });
    return redirect(safeNext(next));
  } catch (error) {
    if (error instanceof ApiError && error.status === 401 && said(error).field === "code") {
      return { error: said(error).error ?? "that did not work" };
    }
    if (error instanceof ApiError && error.status === 429) {
      return { error: said(error).error ?? "too many attempts. Try again in a minute" };
    }
    // nobody is waiting under this browser's cookie any more: back to the start
    if (error instanceof ApiError && (error.status === 401 || error.status === 404)) return redirect("/login?note=sso-expired");
    throw error;
  }
}

export default function LoginCode({ actionData }: { actionData?: { error?: string } }) {
  const t = useT();
  return (
    <Plaza>
      <h1>{t("A second step at sign-in")}</h1>
      <p className="lead">{t("The sign-in service has confirmed who you are. This server asks for your second step as well.")}</p>
      <form method="post" className="stack">
        <CsrfField />
        <label className="field">
          <span>{t("The code your authenticator shows")}</span>
          <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={24} autoFocus required />
          <small className="quiet">{t("Six digits, or one of the codes you kept for a lost phone.")}</small>
        </label>
        {actionData?.error && (
          <p className="error" role="alert">
            {refused(t, actionData.error)}
          </p>
        )}
        <button type="submit" className="button">
          {t("Log in")}
        </button>
      </form>
      <p className="quiet">
        <a href="/login">{t("Back to log in")}</a>
      </p>
    </Plaza>
  );
}
