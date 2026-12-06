import { ApiError, CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import type { ResetInfo } from "@/.borgo/api-types";
import { Plaza } from "@/components/Site";
import { titled } from "@/lib/head";
import { useT } from "@/lib/i18n";
import { refusal } from "@/lib/server";

export const head = titled(({ t }) => t("Choose a new password"));

export async function loader({ params, api }: LoaderContext) {
  try {
    return { who: await api("GET /api/password/reset/{token}", { params: { token: params.token } }) };
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) return { who: null };
    throw error;
  }
}

export async function action({ request, params, api }: ActionContext) {
  const form = await request.formData();
  const password = String(form.get("password") ?? "");
  if (password !== String(form.get("again") ?? "")) return { field: "again", error: "the two passwords are not the same" };
  try {
    await api("POST /api/password/reset/{token}", { params: { token: params.token }, body: { password } });
  } catch (error) {
    return refusal(error, "that did not work");
  }
  return redirect("/login?note=reset");
}

type Data = { error?: string; field?: string };

export default function Reset({ who, actionData }: { who: ResetInfo | null; actionData?: Data }) {
  const t = useT();
  if (!who) {
    return (
      <Plaza>
        <h1>{t("This link is spent")}</h1>
        <p className="lead">{t("A reset link works once, and for a limited time. This one was used already, or has expired.")}</p>
        <p>
          <a className="button quiet-button" href="/forgot">
            {t("Ask for a new one")}
          </a>
        </p>
      </Plaza>
    );
  }
  const bad = (name: string) => actionData?.field === name;
  return (
    <Plaza>
      <p className="eyebrow">@{who.username}</p>
      <h1>{t("Choose a new password")}</h1>
      <p className="lead">{t("Ciao {name}. Every browser signed in with the old one will be signed out.", { name: who.displayName })}</p>
      <form method="post" className="stack">
        <CsrfField />
        {/* a password manager files the new password under the right name */}
        <input type="text" name="username" value={who.username} autoComplete="username" readOnly hidden />
        <label className={bad("password") ? "field bad" : "field"}>
          <span>{t("New password")}</span>
          <input name="password" type="password" autoComplete="new-password" minLength={10} autoFocus required />
          <small>{bad("password") ? t(actionData?.error ?? "") : t("at least 10 characters")}</small>
        </label>
        <label className={bad("again") ? "field bad" : "field"}>
          <span>{t("And again")}</span>
          <input name="again" type="password" autoComplete="new-password" minLength={10} required />
          {bad("again") && <small role="alert">{t(actionData?.error ?? "")}</small>}
        </label>
        {actionData?.error && !actionData.field && (
          <p className="error" role="alert">
            {t(actionData.error)}
          </p>
        )}
        <button type="submit" className="button">
          {t("Change the password")}
        </button>
      </form>
    </Plaza>
  );
}
