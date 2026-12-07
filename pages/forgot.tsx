import { CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import type { Instance } from "@/.borgo/api-types";
import { Plaza } from "@/components/Site";
import { titled } from "@/lib/head";
import { parts, refused, useT } from "@/lib/i18n";
import { instanceOf, refusal } from "@/lib/server";

export const head = titled(({ t }) => t("Forgot your password?"));

export async function loader(context: LoaderContext) {
  if (context.session) return redirect("/settings");
  return { instance: await instanceOf(context) };
}

export async function action({ request, api }: ActionContext) {
  const email = String((await request.formData()).get("email") ?? "").trim();
  try {
    await api("POST /api/password/forgot", { body: { email } });
  } catch (error) {
    return { ...refusal(error, "that did not work"), email };
  }
  return { sent: email };
}

type Data = { sent?: string; error?: string; email?: string };

export default function Forgot({ instance, actionData }: { instance: Instance; actionData?: Data }) {
  const t = useT();
  // SIGNIN=provider: there is no password to forget, but for the instance's
  // admins named for the day the provider is down. The letter goes only to
  // them, and the page says so; the answer to the form is the same for all
  if (instance.signin === "provider" && !actionData?.sent) {
    return (
      <Plaza>
        <h1>{t("Forgot your password?")}</h1>
        <p className="lead">{t("This server signs people in through {sso}, and only that way: there is no password here to forget.", { sso: instance.sso })}</p>
        <p>
          <a className="button" href="/api/sso/start">
            {t("Continue with {sso}", { sso: instance.sso })}
          </a>
        </p>
        {instance.mail && (
          <details className="fold" open={Boolean(actionData) || undefined}>
            <summary>{t("A reset link, for the instance's admins")}</summary>
            <p className="quiet">{t("It is sent only to the admins named for the day the sign-in service is down.")}</p>
            <ForgotForm actionData={actionData} />
          </details>
        )}
        <p className="quiet">
          <a href="/login">{t("Back to log in")}</a>
        </p>
      </Plaza>
    );
  }
  if (!instance.mail) {
    return (
      <Plaza>
        <h1>{t("Forgot your password?")}</h1>
        <p className="lead">
          {instance.operatorEmail
            ? parts(t("This server sends no mail, so a reset link has to be handed to you. Ask whoever runs it at {link}: they can write you one from the admin page."), {
                link: <a href={`mailto:${instance.operatorEmail}`}>{instance.operatorEmail}</a>,
              })
            : t("This server sends no mail, so a reset link has to be handed to you. Ask whoever runs it: they can write you one from the admin page.")}
        </p>
        <p className="quiet">
          <a href="/login">{t("Back to log in")}</a>
        </p>
      </Plaza>
    );
  }
  if (actionData?.sent) {
    return (
      <Plaza>
        <p className="eyebrow">{t("check your inbox")}</p>
        <h1>{t("A letter is on its way")}</h1>
        <p className="lead">
          {parts(t("If {email} has an account here, a link to choose a new password was just sent to it. It works once, for an hour."), {
            email: <strong>{actionData.sent}</strong>,
          })}
        </p>
        <p className="quiet">
          {parts(t("Nothing after a few minutes? Look in the spam folder, or {link}."), { link: <a href="/forgot">{t("try again")}</a> })}
        </p>
      </Plaza>
    );
  }
  return (
    <Plaza>
      <h1>{t("Forgot your password?")}</h1>
      <p className="lead">{t("Write the address your account was made with, and a link to choose a new password will go to it.")}</p>
      <ForgotForm actionData={actionData} autoFocus />
      <p className="quiet">
        {parts(t("Remembered it? {link}."), { link: <a href="/login">{t("Log in")}</a> })}
      </p>
    </Plaza>
  );
}

function ForgotForm({ actionData, autoFocus }: { actionData?: Data; autoFocus?: boolean }) {
  const t = useT();
  return (
    <form method="post" className="stack">
      <CsrfField />
      <label className={actionData?.error ? "field bad" : "field"}>
        <span>{t("Email")}</span>
        <input name="email" type="email" defaultValue={actionData?.email} autoComplete="email" autoFocus={autoFocus} required />
        {actionData?.error && <small role="alert">{refused(t, actionData.error)}</small>}
      </label>
      <button type="submit" className="button">
        {t("Send the link")}
      </button>
    </form>
  );
}
