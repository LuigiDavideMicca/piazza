import { ApiError, apiFetch, CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import { useEffect, useRef, useState } from "react";
import type { PasskeyCredential$Request as PasskeyCredential, PasskeyOptions } from "@/.borgo/api-types";
import { Plaza } from "@/components/Site";
import { titled } from "@/lib/head";
import { parts, refused, useT } from "@/lib/i18n";
import { safeNext } from "@/lib/format";
import { autofillHere, passkeyFromAutofill, passkeyRefusal, passkeysHere, signWithPasskey, stopAutofill } from "@/lib/passkey";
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
  "sso-unconfirmed": "An account here has your address, but the address was never confirmed, so the sign-in service does not open it. If the account is yours, ask for a new password with that address: the link confirms it. Then sign in this way again.",
  "sso-domain": "Accounts on this server are for other addresses than the one you signed in with.",
  "sso-no-account": "There is no account here for that address. This server makes new ones from an invite link: follow yours and create the account there, then sign in this way.",
};

export async function loader(context: LoaderContext) {
  const { request, session } = context;
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get("next"));
  if (session) return redirect(next);
  const instance = await instanceOf(context);
  return {
    next,
    note: NOTES[url.searchParams.get("note") ?? ""] ?? "",
    sso: instance.sso,
    saml: instance.saml,
    ldap: instance.ldap,
    providerOnly: instance.signin === "provider",
    opens: instance.signups === "open" || instance.empty,
    // offered before the password only where a passkey signs somebody in
    // by itself: PASSKEYS=second-step keeps it to the step after
    passkeys: instance.passkeys && instance.passkeySignIn,
  };
}

export async function action({ request, api }: ActionContext) {
  const form = await request.formData();
  const username = String(form.get("username") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const code = String(form.get("code") ?? "").trim();
  if (form.get("door") === "ldap") return ldapAction(api, username, password, String(form.get("next") ?? ""));
  try {
    await api("POST /api/login", { body: { username, password, code } });
  } catch (error) {
    // the password was right and the account asks for a second step: the
    // form comes back with a place for the code
    if (error instanceof ApiError && error.status === 401 && said(error).field === "code") {
      return { error: code ? said(error).error : "", username, needsCode: true, passkey: code ? null : passkeyOf(error) };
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

// The name and password of the directory (LDAP): the api checks them with the
// directory, and keeps neither. Where piazza asks its own second step after
// it, the sign-in waits at /login/code, as after any provider
async function ldapAction(api: ActionContext["api"], username: string, password: string, next: string) {
  try {
    const out = await api("POST /api/login/ldap", { body: { username, password, next: safeNext(next) } });
    return redirect(out.held ? "/login/code" : safeNext(out.next));
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return { error: "wrong name or password", username, door: "ldap" };
    if (error instanceof ApiError && [403, 429, 503].includes(error.status)) {
      return { error: said(error).error ?? "that did not work", username, door: "ldap" };
    }
    throw error;
  }
}

// the challenge a right password earned for one of the account's passkeys
function passkeyOf(error: ApiError): PasskeyOptions | null {
  try {
    const body = JSON.parse(error.body) as { passkey?: PasskeyOptions };
    return body.passkey && typeof body.passkey.challenge === "string" ? body.passkey : null;
  } catch {
    return null;
  }
}

type Data = { error?: string; username?: string; needsCode?: boolean; passkey?: PasskeyOptions | null; door?: "ldap" };

export default function Login({
  next,
  note,
  sso,
  saml,
  ldap,
  providerOnly,
  opens,
  passkeys,
  actionData,
}: {
  next: string;
  note: string;
  sso: string;
  saml: string;
  ldap: string;
  providerOnly: boolean;
  opens: boolean;
  passkeys: boolean;
  actionData?: Data;
}) {
  const t = useT();
  const carry = next === "/app" ? "" : `?next=${encodeURIComponent(next)}`;
  // a full page load on purpose: the address answers with a redirect to another site
  const provider = (className: string, way: "sso" | "saml", name: string) => (
    <a className={className} href={`/api/${way}/start?next=${encodeURIComponent(next)}`}>
      {t("Continue with {sso}", { sso: name })}
    </a>
  );
  // the providers that send the browser away, one button each
  const buttons = (className: string) => (
    <>
      {sso && <p>{provider(className, "sso", sso)}</p>}
      {saml && <p>{provider(className, "saml", saml)}</p>}
    </>
  );
  const ldapData = actionData?.door === "ldap" ? actionData : undefined;
  const passwordData = actionData?.door === "ldap" ? undefined : actionData;
  const shown = note && !actionData && (
    <p className="notice" role="status">
      {t(note)}
    </p>
  );
  if (providerOnly) {
    // SIGNIN=provider: the providers are the door. The password is kept
    // folded away for the instance's admins on the day they are down
    const first = sso || saml;
    return (
      <Plaza>
        <h1>{t("Welcome back")}</h1>
        {shown}
        {ldap ? (
          <>
            <p className="lead">{t("This server signs people in with their {ldap} only: the directory checks the password, and piazza never keeps it.", { ldap })}</p>
            <LdapForm next={next} ldap={ldap} actionData={ldapData} autoFocus />
          </>
        ) : (
          <p className="lead">{t("This server signs people in through {sso}, and only that way: no password is asked here.", { sso: first })}</p>
        )}
        {buttons(ldap ? "button quiet" : "button")}
        {opens && first && !ldap && <p className="quiet">{t("New here? The first time you continue with {sso}, your account is made.", { sso: first })}</p>}
        <details className="fold" open={Boolean(passwordData) || undefined}>
          <summary>{t("Sign-in for the instance's admins, when the sign-in service is down")}</summary>
          <PasswordForm next={next} actionData={passwordData} />
        </details>
      </Plaza>
    );
  }
  if (ldap) {
    // the directory's name and password first: it is how most people here
    // sign in. A password of this server is folded under it
    return (
      <Plaza>
        <h1>{t("Welcome back")}</h1>
        {shown}
        <LdapForm next={next} ldap={ldap} actionData={ldapData} autoFocus />
        {buttons("button quiet")}
        <details className="fold" open={Boolean(passwordData) || undefined}>
          <summary>{t("Sign in with a password of this server")}</summary>
          <PasswordForm next={next} actionData={passwordData} />
          {passkeys && !passwordData?.needsCode && <PasskeyDoor next={next} />}
        </details>
        <p className="quiet">
          {parts(t("New here? {link}."), { link: <a href={`/signup${carry}`}>{t("Create an account")}</a> })}
        </p>
      </Plaza>
    );
  }
  return (
    <Plaza>
      <h1>{t("Welcome back")}</h1>
      {shown}
      <PasswordForm next={next} actionData={actionData} autoFocus />
      {passkeys && !actionData?.needsCode && <PasskeyDoor next={next} />}
      {buttons("button quiet")}
      <p className="quiet">
        {parts(t("New here? {link}."), { link: <a href={`/signup${carry}`}>{t("Create an account")}</a> })}
      </p>
    </Plaza>
  );
}

// the name and password of the organisation's directory (LDAP)
function LdapForm({ next, ldap, actionData, autoFocus }: { next: string; ldap: string; actionData?: Data; autoFocus?: boolean }) {
  const t = useT();
  return (
    <form method="post" className="stack" data-door="ldap">
      <CsrfField />
      <input type="hidden" name="next" value={next} />
      <input type="hidden" name="door" value="ldap" />
      <p>{t("Sign in with your {ldap}.", { ldap })}</p>
      <label className="field">
        <span>{t("Username")}</span>
        <input name="username" defaultValue={actionData?.username} autoComplete="username" autoCapitalize="none" autoFocus={autoFocus} required {...refusedBy(actionData, "ldap-error")} />
      </label>
      <label className="field">
        <span>{t("Password")}</span>
        <input name="password" type="password" autoComplete="current-password" required {...refusedBy(actionData, "ldap-error")} />
      </label>
      {actionData?.error && (
        <p className="error" role="alert" id="ldap-error">
          {refused(t, actionData.error)}
        </p>
      )}
      <button type="submit" className="button">
        {t("Log in")}
      </button>
    </form>
  );
}

// a field the refusal below the form is about: marked wrong, and the
// refusal read with it when the field is reached again (WCAG 3.3.1)
function refusedBy(actionData: Data | undefined, id: string) {
  return actionData?.error ? { "aria-invalid": true, "aria-describedby": id } : {};
}

function PasswordForm({ next, actionData, autoFocus }: { next: string; actionData?: Data; autoFocus?: boolean }) {
  const t = useT();
  return (
    <form method="post" className="stack">
      <CsrfField />
      <input type="hidden" name="next" value={next} />
      <label className="field">
        <span>{t("Username or email")}</span>
        <input name="username" defaultValue={actionData?.username} autoComplete="username" autoCapitalize="none" autoFocus={autoFocus} required {...refusedBy(actionData, "login-error")} />
      </label>
      <label className="field">
        <span>{t("Password")}</span>
        <input name="password" type="password" autoComplete="current-password" required autoFocus={actionData?.needsCode ? false : undefined} {...refusedBy(actionData, "login-error")} />
      </label>
      {actionData?.needsCode && actionData.passkey && <PasskeyStep options={actionData.passkey} next={next} />}
      {actionData?.needsCode && (
        <label className="field">
          <span>{t("The code your authenticator shows")}</span>
          <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={24} autoFocus required {...refusedBy(actionData, "login-error")} />
          <small className="quiet">{t("Six digits, or one of the codes you kept for a lost phone. Type your password again with it.")}</small>
        </label>
      )}
      {actionData?.error && (
        <p className="error" role="alert" id="login-error">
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

// a passkey's answer, sent from this page: the session it earns is set by
// the api's answer, and the page goes where it was going
// spent: the challenge went to the api, and is not good for another try
async function signInWith(options: PasskeyOptions, next: string): Promise<{ why: string; spent: boolean }> {
  let credential;
  try {
    credential = await signWithPasskey(options);
  } catch (error) {
    return { why: passkeyRefusal(error), spent: false };
  }
  return sendAnswer(credential, next);
}

// One answer goes to the api at a time, whichever way it came: the button
// and the name field's suggestions each hold a request, and a browser that
// answers both - or answers the field's while the button is pressed - would
// otherwise sign in twice, or send the second after the first was spent.
// The second is given the first's outcome; after one that signed in,
// nothing more is sent from this page
let answering: Promise<{ why: string; spent: boolean }> | null = null;

async function sendAnswer(credential: PasskeyCredential, next: string): Promise<{ why: string; spent: boolean }> {
  if (answering) return answering;
  const mine = (async () => {
    const res = await apiFetch("/api/login/passkey", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ credential }) }).catch(() => null);
    if (!res) return { why: "the connection dropped", spent: true };
    if (!res.ok) return { why: ((await res.json().catch(() => null))?.error as string) ?? "that passkey did not sign you in", spent: true };
    window.location.assign(safeNext(next));
    return { why: "", spent: true };
  })();
  answering = mine;
  const out = await mine;
  // refused: another answer may be tried
  if (out.why && answering === mine) answering = null;
  return out;
}

// A sign-in by passkey alone. The challenge is asked for when the page is
// shown, not when the button is pressed: a phone uses a passkey only for a
// page somebody has just touched, and a wait for the network in between
// is enough for Safari to say no. One that ran out is asked for again.
function PasskeyDoor({ next }: { next: string }) {
  const t = useT();
  const [can, setCan] = useState(false);
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const options = useRef<{ at: number; value: PasskeyOptions } | null>(null);
  const fetchOptions = async () => {
    const res = await apiFetch("/api/login/passkey/begin", { method: "POST" }).catch(() => null);
    if (res?.ok) options.current = { at: Date.now(), value: (await res.json()) as PasskeyOptions };
    return options.current;
  };
  useEffect(() => {
    if (!passkeysHere()) return;
    setCan(true);
    fetchOptions();
  }, []);
  const resume = usePasskeyAutofill(next, setSaid);
  if (!can) return null;
  const go = async () => {
    setBusy(true);
    setSaid("");
    const fresh = options.current && Date.now() - options.current.at < 4 * 60_000 ? options.current : await fetchOptions();
    options.current = null;
    if (!fresh) {
      setBusy(false);
      setSaid("could not begin");
      return;
    }
    const { why, spent } = await signInWith(fresh.value, next);
    setBusy(false);
    if (why) {
      setSaid(why);
      if (spent) fetchOptions();
      else options.current = fresh;
      // the button let the field's request go: it waits there again
      resume();
    }
  };
  return (
    <div className="passkey-door">
      <button type="button" className="button quiet" onClick={go} disabled={busy}>
        {t("Sign in with a passkey")}
      </button>
      {said && (
        <p className="error" role="alert">
          {refused(t, said)}
        </p>
      )}
    </div>
  );
}

// The passkey among the name field's suggestions, where the browser can
// list one there: the field is marked for it once that is known, so a
// browser that cannot keeps the plain "username" it was rendered with. A
// challenge of its own waits in the field, and is renewed before its five
// minutes run out. Returns what puts it back after the button took it.
function usePasskeyAutofill(next: string, setSaid: (why: string) => void): () => void {
  const round = useRef<() => void>(() => {});
  useEffect(() => {
    let live = true;
    let renew: ReturnType<typeof setTimeout> | undefined;
    const go = async () => {
      clearTimeout(renew);
      if (!live || !(await autofillHere())) return;
      // the password form's, never the directory's: a passkey is of this server
      const field = document.querySelector<HTMLInputElement>('form:not([data-door]) input[name="username"]');
      if (!field) return;
      field.setAttribute("autocomplete", "username webauthn");
      const res = await apiFetch("/api/login/passkey/begin", { method: "POST" }).catch(() => null);
      if (!live || !res?.ok) return;
      const options = (await res.json()) as PasskeyOptions;
      renew = setTimeout(go, 4 * 60_000);
      let answer;
      try {
        answer = await passkeyFromAutofill(options);
      } catch (error) {
        // a browser that lists passkeys and then will not ask for one: the
        // button is still there, and says why if pressed
        clearTimeout(renew);
        if (live) setSaid(passkeyRefusal(error));
        return;
      }
      if (!answer.credential) {
        // let go for the button, which puts it back; or renewed, by go itself
        if (answer.why === "button") clearTimeout(renew);
        return;
      }
      clearTimeout(renew);
      const { why } = await sendAnswer(answer.credential, next);
      if (why && live) {
        setSaid(why);
        go();
      }
    };
    round.current = () => {
      if (live) go();
    };
    go();
    return () => {
      live = false;
      clearTimeout(renew);
      stopAutofill("renew");
    };
  }, [next]);
  return () => round.current();
}

// the second step after a right password, by one of the account's passkeys
function PasskeyStep({ options, next }: { options: PasskeyOptions; next: string }) {
  const t = useT();
  const [can, setCan] = useState(false);
  const [said, setSaid] = useState("");
  const [used, setUsed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setCan(passkeysHere()), []);
  if (!can) return null;
  const go = async () => {
    setBusy(true);
    const { why, spent } = await signInWith(options, next);
    setBusy(false);
    setUsed(spent && why !== "");
    setSaid(why);
  };
  return (
    <div className="passkey-door">
      <button type="button" className="button" onClick={go} disabled={used || busy}>
        {t("Use your passkey")}
      </button>
      {said ? (
        <p className="error" role="alert">
          {refused(t, said)} {used && t("Log in again to try once more, or enter a code below.")}
        </p>
      ) : (
        <p className="quiet">{t("Or enter a code below.")}</p>
      )}
    </div>
  );
}
