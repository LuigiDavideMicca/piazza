import { apiFetch } from "borgo-framework";
import { useEffect, useState } from "react";
import type { PasskeyAdded, PasskeyEntry, PasskeyOptions } from "@/.borgo/api-types";
import { dateTime, useHydrated } from "@/lib/format";
import { refused, useT } from "@/lib/i18n";
import { makePasskey, passkeyRefusal, passkeysHere } from "@/lib/passkey";

const send = async (path: string, body?: unknown, method = "POST") => {
  const res = await apiFetch(path, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  return { ok: res.ok, data, error: res.ok ? "" : (data?.error ?? "that did not work"), field: res.ok ? "" : (data?.field ?? "") };
};

// what a device is likely called, for the name a new passkey is offered
function deviceName(): string {
  const agent = typeof navigator === "undefined" ? "" : navigator.userAgent;
  if (/iPhone/.test(agent)) return "iPhone";
  if (/iPad/.test(agent)) return "iPad";
  if (/Android/.test(agent)) return "Android";
  if (/Mac OS X/.test(agent)) return "Mac";
  if (/Windows/.test(agent)) return "Windows";
  if (/CrOS/.test(agent)) return "Chromebook";
  if (/Linux/.test(agent)) return "Linux";
  return "Passkey";
}

// The passkeys of whoever is signed in: each named, when it was made and
// last used, renamed and taken away here; and a new one made on this
// device. Making one and taking one away ask for the password, as turning
// the app's code off does. password: the account has one to ask; without
// it, a sign-in of the last ten minutes is asked instead, by the api.
// others: the app's code is on too. kept: where "I have kept them" leads,
// on the page somebody is held at until they have a second step.
// alone: a passkey signs its person in by itself on this server. Where
// PASSKEYS=second-step it is only the step after the password, and the words
// here do not promise more
export function Passkeys({
  initial,
  password,
  on,
  others = false,
  kept,
  alone = true,
}: {
  initial: PasskeyEntry[];
  password: boolean;
  on: boolean;
  others?: boolean;
  kept?: string;
  alone?: boolean;
}) {
  const t = useT();
  const local = useHydrated();
  const [list, setList] = useState(initial);
  const [can, setCan] = useState<boolean | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [secret, setSecret] = useState("");
  const [ready, setReady] = useState<PasskeyOptions | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setCan(passkeysHere()), []);

  const begin = async () => {
    setBusy(true);
    const r = await send("/api/profile/passkeys/begin", { password: secret }).catch(() => null);
    setBusy(false);
    if (r?.ok) {
      setReady(r.data as PasskeyOptions);
      setSecret("");
    }
    setSaid(r ? r.error : "the connection dropped");
  };
  // asked straight from the press of the button: a phone makes a passkey
  // only for a page somebody just touched
  const make = async () => {
    if (!ready) return;
    setBusy(true);
    let credential;
    try {
      credential = await makePasskey(ready);
    } catch (error) {
      setBusy(false);
      setSaid(passkeyRefusal(error));
      return;
    }
    const r = await send("/api/profile/passkeys", { name: name.trim() || deviceName(), credential }).catch(() => null);
    setBusy(false);
    setReady(null);
    if (r?.ok) {
      const added = r.data as PasskeyAdded;
      setList((now) => [...now, added.passkey]);
      if (added.codes?.length) setCodes(added.codes);
      setAdding(false);
      setName("");
    }
    setSaid(r ? r.error : "the connection dropped");
  };
  const cancel = () => {
    setAdding(false);
    setReady(null);
    setSecret("");
    setSaid("");
  };

  return (
    <div className="passkeys">
      <strong>{t("Passkeys")}</strong>
      <p className="quiet">
        {!alone
          ? list.length
            ? t("A passkey is your second step, after your password: this server's name and your fingerprint, face or the PIN of the device that keeps it, and nothing a look-alike site can ask for. On this server it does not sign you in by itself.")
            : others
              ? t("A passkey is a second step too, after your password: your fingerprint, face or the PIN of the device that keeps it, and nothing a look-alike site can ask for.")
              : t("None yet. A passkey is kept by your phone, your computer or a security key, and asked for with your fingerprint, face or PIN: on this server, a second step after your password. Nothing to type, and nothing a look-alike site can ask for.")
          : list.length
            ? t("A passkey signs you in with this server's name and your fingerprint, face or the PIN of the device that keeps it: nothing to type, and nothing a look-alike site can ask for. After your password it is your second step; on the sign-in page it signs you in by itself.")
            : others
              ? t("A passkey is a second step too, and signs you in by itself: your fingerprint, face or the PIN of the device that keeps it, and nothing a look-alike site can ask for.")
              : t("None yet. A passkey is kept by your phone, your computer or a security key, and asked for with your fingerprint, face or PIN: a second step after your password, and a sign-in by itself. Nothing to type, and nothing a look-alike site can ask for.")}
      </p>
      {codes ? (
        <>
          <p>
            {t(
              "Your second step is on. These ten codes are for the day the device with the passkey is not with you: each signs you in once, after your password. Keep them somewhere that is not this computer. They are shown now and never again.",
            )}
          </p>
          <pre className="recovery" aria-label={t("Recovery codes")}>
            {codes.join("\n")}
          </pre>
          {kept ? (
            <p>
              <a className="button small" href={kept}>
                {t("I have kept them")}
              </a>
            </p>
          ) : (
            <button type="button" className="ghost" onClick={() => setCodes(null)}>
              {t("I have kept them")}
            </button>
          )}
        </>
      ) : null}
      {list.length > 0 && (
        <ul>
          {list.map((p) => (
            <Row
              key={p.id}
              entry={p}
              local={local}
              password={password}
              renamed={(name) => setList((now) => now.map((q) => (q.id === p.id ? { ...q, name } : q)))}
              removed={() => setList((now) => now.filter((q) => q.id !== p.id))}
            />
          ))}
        </ul>
      )}
      {!on ? (
        <p className="quiet">{t("This server makes no passkeys: whoever runs it has not given it a public address with a name.")}</p>
      ) : can === false ? (
        <p className="quiet">{t("This browser does not make passkeys. Another on this device may, or your phone can.")}</p>
      ) : ready ? (
        <div className="stack">
          <p>{t("Your device will ask for your fingerprint, face or PIN, or to choose where to keep the passkey.")}</p>
          <div className="passkey-actions">
            <button type="button" className="button small" onClick={make} disabled={busy}>
              {t("Make the passkey")}
            </button>
            <button type="button" className="ghost" onClick={cancel}>
              {t("Cancel")}
            </button>
          </div>
        </div>
      ) : adding ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            begin();
          }}
        >
          <label className="field">
            <span>{t("A name for it")}</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={deviceName()} autoComplete="off" />
            <small className="quiet">{t("So that you know which one it is: the phone, the work laptop, the blue key.")}</small>
          </label>
          {password && (
            <label className="field">
              <span>{t("Your password")}</span>
              <input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="current-password" required />
            </label>
          )}
          <div className="passkey-actions">
            <button type="submit" className="button small" disabled={busy || (password && !secret)}>
              {t("Go on")}
            </button>
            <button type="button" className="ghost" onClick={cancel}>
              {t("Cancel")}
            </button>
          </div>
        </form>
      ) : (
        can && (
          <p>
            <button type="button" className="button small" onClick={() => setAdding(true)}>
              {t("Add a passkey")}
            </button>
          </p>
        )
      )}
      {said && (
        <p className="error" role="alert">
          {refused(t, said)}
        </p>
      )}
    </div>
  );
}

function Row({ entry, local, password, renamed, removed }: { entry: PasskeyEntry; local: boolean; password: boolean; renamed: (name: string) => void; removed: () => void }) {
  const t = useT();
  const [mode, setMode] = useState<"" | "rename" | "remove">("");
  const [name, setName] = useState(entry.name);
  const [secret, setSecret] = useState("");
  const [said, setSaid] = useState("");
  const rename = async () => {
    const r = await send(`/api/profile/passkeys/${entry.id}`, { name }, "PATCH").catch(() => null);
    if (r?.ok) {
      renamed(name.trim());
      setMode("");
    }
    setSaid(r ? r.error : "the connection dropped");
  };
  const remove = async () => {
    const r = await send(`/api/profile/passkeys/${entry.id}/remove`, { password: secret }).catch(() => null);
    if (r?.ok) {
      removed();
      return;
    }
    setSaid(r ? r.error : "the connection dropped");
  };
  return (
    <li>
      <div className="passkey-line">
        <div>
          {entry.name}
          {entry.synced && <span className="role role-member">{t("synced")}</span>}
          <p className="quiet">
            {t("made {when}", { when: dateTime(entry.createdAt, local) })} ·{" "}
            {entry.lastUsed ? t("last used {when}", { when: dateTime(entry.lastUsed, local) }) : t("not used yet")}
          </p>
        </div>
        {mode === "" && (
          <div className="passkey-actions">
            <button type="button" className="ghost" onClick={() => setMode("rename")} aria-label={t("Rename {name}", { name: entry.name })}>
              {t("rename")}
            </button>
            <button type="button" className="ghost danger" onClick={() => setMode("remove")} aria-label={t("Take {name} away", { name: entry.name })}>
              {t("take it away")}
            </button>
          </div>
        )}
      </div>
      {mode === "rename" && (
        <form
          className="passkey-actions"
          onSubmit={(e) => {
            e.preventDefault();
            rename();
          }}
        >
          <label className="field">
            <span>{t("A name for it")}</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required autoFocus />
          </label>
          <button type="submit" className="button small">
            {t("Save")}
          </button>
          <button type="button" className="ghost" onClick={() => setMode("")}>
            {t("Cancel")}
          </button>
        </form>
      )}
      {mode === "remove" && (
        <form
          className="passkey-actions"
          onSubmit={(e) => {
            e.preventDefault();
            remove();
          }}
        >
          {password ? (
            <label className="field">
              <span>{t("Your password")}</span>
              <input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="current-password" required autoFocus />
            </label>
          ) : null}
          <button type="submit" className="button small danger-button" disabled={password && !secret}>
            {t("yes, take it away")}
          </button>
          <button type="button" className="ghost" onClick={() => setMode("")}>
            {t("Cancel")}
          </button>
        </form>
      )}
      {said && (
        <p className="error" role="alert">
          {refused(t, said)}
        </p>
      )}
    </li>
  );
}
