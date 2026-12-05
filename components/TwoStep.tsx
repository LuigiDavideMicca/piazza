import { apiFetch } from "borgo-framework";
import { useState } from "react";
import type { RecoveryCodes, SessionEntry, TwoStepBegin } from "@/.borgo/api-types";
import { ConfirmButton } from "@/components/bits";
import { dateTime, useHydrated } from "@/lib/format";
import { parts, useT, type Translate } from "@/lib/i18n";

const post = async (path: string, body?: unknown, method = "POST") => {
  const res = await apiFetch(path, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  return { ok: res.ok, data, error: res.ok ? "" : (data?.error ?? "that did not work") };
};

// A code from an authenticator app, asked after the password: turned on by
// showing the app's digits once, turned off with the password.
export function TwoStep({ on }: { on: boolean }) {
  const t = useT();
  const [enabled, setEnabled] = useState(on);
  const [setup, setSetup] = useState<TwoStepBegin | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [said, setSaid] = useState("");
  const begin = async () => {
    const r = await post("/api/profile/two-step/begin").catch(() => null);
    if (r?.ok) setSetup(r.data as TwoStepBegin);
    setSaid(r ? r.error : "the connection dropped");
  };
  const confirm = async () => {
    const r = await post("/api/profile/two-step/confirm", { code }).catch(() => null);
    if (r?.ok) {
      setCodes((r.data as RecoveryCodes).codes ?? []);
      setEnabled(true);
      setSetup(null);
      setCode("");
    }
    setSaid(r ? r.error : "the connection dropped");
  };
  const off = async () => {
    const r = await post("/api/profile/two-step/off", { password }).catch(() => null);
    if (r?.ok) {
      setEnabled(false);
      setCodes(null);
      setPassword("");
    }
    setSaid(r ? r.error : "the connection dropped");
  };
  return (
    <div className="two-step">
      <strong>{t("A second step at sign-in")}</strong>
      {codes ? (
        <>
          <p>
            {t(
              "It is on. These ten codes are for the day the phone is not with you: each signs you in once, in place of the app's digits. Keep them somewhere that is not this computer. They are shown now and never again.",
            )}
          </p>
          <pre className="recovery" aria-label={t("Recovery codes")}>
            {codes.join("\n")}
          </pre>
          <button type="button" className="ghost" onClick={() => setCodes(null)}>
            {t("I have kept them")}
          </button>
        </>
      ) : enabled ? (
        <>
          <p className="quiet">{t("On: after your password, the six digits your authenticator app shows are asked. Turning it off takes your password.")}</p>
          <div className="stack inline">
            <label className="field">
              <span>{t("Your password")}</span>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            </label>
            <button type="button" className="button small quiet-button" onClick={off} disabled={!password}>
              {t("Turn it off")}
            </button>
          </div>
        </>
      ) : setup ? (
        <>
          <p>
            {parts(t("In your authenticator app, add an account by {link}, or by typing this key:"), { link: <a href={setup.uri}>{t("this link")}</a> })}
          </p>
          <p>
            <code className="secret">{setup.secret.match(/.{1,4}/g)?.join(" ")}</code>
          </p>
          <div className="stack inline">
            <label className="field">
              <span>{t("The six digits it shows now")}</span>
              <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={7} />
            </label>
            <button type="button" className="button small" onClick={confirm} disabled={code.trim().length < 6}>
              {t("Turn it on")}
            </button>
          </div>
          <p className="quiet">{t("Other browsers you are signed in with will be signed out.")}</p>
        </>
      ) : (
        <>
          <p className="quiet">
            {t("Off: your password alone signs you in. With a second step, whoever learns the password still needs your phone. It works with any authenticator app.")}
          </p>
          <button type="button" className="button small" onClick={begin}>
            {t("Set it up")}
          </button>
        </>
      )}
      {said && (
        <p className="error" role="alert">
          {t(said)}
        </p>
      )}
    </div>
  );
}

// what a browser says it is, in fewer words
function browserOf(agent: string, t: Translate) {
  const name = /Edg\//.test(agent) ? "Edge" : /Firefox\//.test(agent) ? "Firefox" : /Chrome\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : "";
  const on = /Windows/.test(agent) ? "Windows" : /Android/.test(agent) ? "Android" : /iPhone|iPad/.test(agent) ? "iOS" : /Mac OS X/.test(agent) ? "macOS" : /Linux/.test(agent) ? "Linux" : "";
  return name && on ? t("{browser} on {system}", { browser: name, system: on }) : name || on || agent.slice(0, 60) || t("a browser that does not say");
}

// each browser this person is signed in with, and a way to close one
export function Browsers({ initial }: { initial: SessionEntry[] }) {
  const t = useT();
  const local = useHydrated();
  const [list, setList] = useState(initial);
  const [said, setSaid] = useState("");
  const close = async (id: string) => {
    const r = await post(`/api/profile/sessions/${id}`, undefined, "DELETE").catch(() => null);
    if (r?.ok) setList((now) => now.filter((s) => s.id !== id));
    setSaid(r ? r.error : "the connection dropped");
  };
  return (
    <div className="browsers">
      <strong>{t("Where you are signed in")}</strong>
      <ul>
        {list.map((s) => (
          <li key={s.id}>
            <div>
              {browserOf(s.userAgent, t)}
              {s.current && <span className="role role-member">{t("this one")}</span>}
              <p className="quiet">
                {s.ip} · {t("signed in {when}", { when: dateTime(s.createdAt, local) })} · {t("last here {when}", { when: dateTime(s.lastSeen, local) })}
              </p>
            </div>
            {!s.current && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  close(s.id);
                }}
              >
                <ConfirmButton sure={t("yes, sign it out")}>{t("sign it out")}</ConfirmButton>
              </form>
            )}
          </li>
        ))}
      </ul>
      {said && (
        <p className="error" role="alert">
          {t(said)}
        </p>
      )}
    </div>
  );
}
