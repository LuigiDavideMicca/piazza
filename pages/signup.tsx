import { ApiError, CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import type { Instance } from "@/.borgo/api-types";
import { Plaza } from "@/components/Site";
import { titled } from "@/lib/head";
import { parts, pickLocale, refused, useT } from "@/lib/i18n";
import { safeNext } from "@/lib/format";
import { instanceOf, said } from "@/lib/server";

export const head = titled(({ t }) => t("Create an account"));

// the invite link somebody followed here, if that is where they are headed
// back to: on an invite-only server it is what lets the account be created
const inviteIn = (next: string) => /^\/invite\/([a-f0-9]{16,128})$/.exec(next)?.[1] ?? "";

export async function loader(context: LoaderContext) {
  const { request, session } = context;
  const next = safeNext(new URL(request.url).searchParams.get("next"));
  if (session) return redirect(next);
  return { next, instance: await instanceOf(context) };
}

export async function action({ request, api }: ActionContext) {
  const form = await request.formData();
  const next = safeNext(String(form.get("next") ?? ""));
  const body = {
    email: String(form.get("email") ?? "").trim(),
    username: String(form.get("username") ?? "").trim(),
    displayName: String(form.get("displayName") ?? "").trim(),
    password: String(form.get("password") ?? ""),
    invite: inviteIn(next),
    // the language this page was asked in: what the account's letters are
    // written in until its person chooses one
    language: pickLocale(null, request.headers.get("accept-language")),
    // and the one they chose in the header of these pages, if they did: the
    // account's own setting from its first day
    chosen: /(?:^|;\s*)piazza_lang=([a-z]{2})(?:;|$)/.exec(request.headers.get("cookie") ?? "")?.[1] ?? "",
  };
  try {
    await api("POST /api/signup", { body });
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) {
      // the api answers {error, field}; the field is what the form needs to
      // point at the right input
      const detail = said(error);
      const { password: _, invite: __, language: ___, chosen: ____, ...values } = body;
      return { error: detail.error ?? "could not create the account", field: detail.field, values };
    }
    if (error instanceof ApiError && error.status === 503) {
      const { password: _, invite: __, language: ___, chosen: ____, ...values } = body;
      return { error: "too many people are signing up at once. Try again in a moment", values };
    }
    throw error;
  }
  return redirect(next);
}

type Data = { error?: string; field?: string; values?: Record<string, string> };

export default function SignUp({ next, instance, actionData }: { next: string; instance: Instance; actionData?: Data }) {
  const t = useT();
  const v = actionData?.values ?? {};
  const carry = next === "/app" ? "" : `?next=${encodeURIComponent(next)}`;
  const invited = inviteIn(next) !== "";
  const shut = !instance.empty && (instance.signups === "closed" || (instance.signups === "invite" && !invited));

  if (shut) {
    return (
      <Plaza>
        <h1>{instance.signups === "invite" ? t("By invitation") : t("The square is full")}</h1>
        <p className="lead">
          {instance.signups === "invite"
            ? t("Accounts on this server start from an invite link. Ask somebody who is already inside to write you one, and open it.")
            : t("This server is not taking new accounts.")}
        </p>
        {instance.operatorEmail && (
          <p>
            {parts(t("Whoever runs it answers at {link}."), { link: <a href={`mailto:${instance.operatorEmail}`}>{instance.operatorEmail}</a> })}
          </p>
        )}
        <p className="quiet">
          {parts(t("Already have an account? {link}."), { link: <a href={`/login${carry}`}>{t("Log in")}</a> })}
        </p>
      </Plaza>
    );
  }

  // SIGNIN=provider: an account is made by signing in through the provider
  // the first time, and a password makes none
  if (instance.signin === "provider") {
    return (
      <Plaza>
        <h1>{t("Take a house on the square")}</h1>
        <p className="lead">{t("Accounts on this server are made through {sso}, and only that way: continue with it, and yours is made the first time.", { sso: instance.sso })}</p>
        <p>
          <a className="button" href={`/api/sso/start?next=${encodeURIComponent(next)}`}>
            {t("Continue with {sso}", { sso: instance.sso })}
          </a>
        </p>
        {(instance.signupDomains ?? []).length > 0 && <p className="fine-print">{t("Accounts here are for addresses at {domains}.", { domains: (instance.signupDomains ?? []).join(", ") })}</p>}
        <p className="fine-print">
          {parts(t("By creating an account you agree to the {terms} of this server and to how it handles what you write, which the {privacy} page sets out."), {
            terms: <a href="/terms">{t("terms")}</a>,
            privacy: <a href="/privacy">{t("privacy")}</a>,
          })}
        </p>
        <p className="quiet">
          {parts(t("Already have one? {link}."), { link: <a href={`/login${carry}`}>{t("Log in")}</a> })}
        </p>
      </Plaza>
    );
  }

  const field = (name: string, label: string, props: Record<string, unknown>, hint?: string) => {
    const bad = actionData?.field === name;
    return (
      <label className={bad ? "field bad" : "field"}>
        <span>{label}</span>
        <input name={name} aria-invalid={bad || undefined} required {...props} />
        {bad ? <small role="alert">{refused(t, actionData?.error ?? "")}</small> : hint ? <small>{hint}</small> : null}
      </label>
    );
  };
  return (
    <Plaza>
      <h1>{t("Take a house on the square")}</h1>
      {instance.empty && (
        <p className="notice" role="status">
          {t("This is the first account of this server: it will be its admin.")}
        </p>
      )}
      <form method="post" className="stack">
        <CsrfField />
        <input type="hidden" name="next" value={next} />
        {field("displayName", t("Your name"), { defaultValue: v.displayName, autoComplete: "name", autoFocus: true, maxLength: 60 })}
        {field(
          "email",
          t("Email"),
          { defaultValue: v.email, type: "email", autoComplete: "email", maxLength: 254 },
          instance.mail ? t("a letter goes there to confirm it is yours") : t("how you get back in if the password is lost"),
        )}
        {field(
          "username",
          t("Username"),
          { defaultValue: v.username, autoComplete: "username", autoCapitalize: "none", maxLength: 31, pattern: "[a-zA-Z0-9][a-zA-Z0-9._\\-]{1,30}" },
          t("what people type after @ to call you"),
        )}
        {field(
          "password",
          t("Password"),
          { type: "password", autoComplete: "new-password", minLength: instance.passwordMin },
          t("at least {n} characters, not one of the most common, and without your name in it", { n: instance.passwordMin }),
        )}
        {actionData?.error && !actionData.field && (
          <p className="error" role="alert">
            {refused(t, actionData.error)}
          </p>
        )}
        <button type="submit" className="button">
          {t("Create the account")}
        </button>
        {instance.sso && (
          <p>
            <a className="button quiet" href={`/api/sso/start?next=${encodeURIComponent(next)}`}>
              {t("Continue with {sso}", { sso: instance.sso })}
            </a>
          </p>
        )}
        {(instance.signupDomains ?? []).length > 0 && <p className="fine-print">{t("Accounts here are for addresses at {domains}.", { domains: (instance.signupDomains ?? []).join(", ") })}</p>}
        <p className="fine-print">
          {parts(t("By creating an account you agree to the {terms} of this server and to how it handles what you write, which the {privacy} page sets out."), {
            terms: <a href="/terms">{t("terms")}</a>,
            privacy: <a href="/privacy">{t("privacy")}</a>,
          })}
        </p>
      </form>
      <p className="quiet">
        {parts(t("Already have one? {link}."), { link: <a href={`/login${carry}`}>{t("Log in")}</a> })}
      </p>
    </Plaza>
  );
}
