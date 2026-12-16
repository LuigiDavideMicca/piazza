import { ApiError, CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import { useEffect, useRef, useState } from "react";
import type { PasskeyCredential$Request as PasskeyCredential, PasskeyOptions } from "@/.borgo/api-types";
import { Plaza } from "@/components/Site";
import { safeNext } from "@/lib/format";
import { titled } from "@/lib/head";
import { refused, useT } from "@/lib/i18n";
import { passkeyRefusal, passkeysHere, signWithPasskey } from "@/lib/passkey";
import { said } from "@/lib/server";

export const head = titled(({ t }) => t("A second step at sign-in"));

// The second half of a sign-in through the identity provider, where
// SSO_SECOND_STEP is "piazza" and the account has a second step: the
// provider said who this is, and the api is holding the sign-in for five
// minutes, under a cookie this page's action hands back with the code.
// An account with passkeys is given the challenge for one of them with the
// page: the cookie that names the waiting sign-in goes to pages under
// /login, and not to the api from the browser.
export async function loader({ session, api }: LoaderContext) {
  if (session) return redirect("/app");
  const passkey: PasskeyOptions | null = await api("GET /api/sso/second-step/passkey").catch(() => null);
  return { passkey };
}

export async function action({ request, api }: ActionContext) {
  const form = await request.formData();
  const code = String(form.get("code") ?? "").trim();
  // a passkey's answer, written into the form by the page
  let passkey: PasskeyCredential | undefined;
  try {
    const raw = String(form.get("passkey") ?? "");
    if (raw) passkey = JSON.parse(raw) as PasskeyCredential;
  } catch {
    return { error: "that passkey could not be read: try again" };
  }
  try {
    const { next } = await api("POST /api/sso/second-step", { body: { code, passkey } });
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

export default function LoginCode({ passkey, actionData }: { passkey: PasskeyOptions | null; actionData?: { error?: string } }) {
  const t = useT();
  return (
    <Plaza>
      <h1>{t("A second step at sign-in")}</h1>
      <p className="lead">{t("The sign-in service has confirmed who you are. This server asks for your second step as well.")}</p>
      {passkey && !actionData && <PasskeyAnswer options={passkey} />}
      <form method="post" className="stack">
        <CsrfField />
        <label className="field">
          <span>{t("The code your authenticator shows")}</span>
          <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={24} autoFocus={!passkey} required />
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

// the passkey in place of the code: its answer is sent with this page's own
// form, which carries the cookie of the waiting sign-in
function PasskeyAnswer({ options }: { options: PasskeyOptions }) {
  const t = useT();
  const [can, setCan] = useState(false);
  const [said, setSaid] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const answer = useRef<HTMLInputElement>(null);
  useEffect(() => setCan(passkeysHere()), []);
  if (!can) return null;
  const go = async () => {
    try {
      const credential = await signWithPasskey(options);
      answer.current!.value = JSON.stringify(credential);
      form.current!.requestSubmit();
    } catch (error) {
      setSaid(passkeyRefusal(error));
    }
  };
  return (
    <form method="post" ref={form} className="passkey-door">
      <CsrfField />
      <input type="hidden" name="passkey" ref={answer} />
      <button type="button" className="button" onClick={go}>
        {t("Use your passkey")}
      </button>
      {said ? (
        <p className="error" role="alert">
          {refused(t, said)}
        </p>
      ) : (
        <p className="quiet">{t("Or enter a code below.")}</p>
      )}
    </form>
  );
}
