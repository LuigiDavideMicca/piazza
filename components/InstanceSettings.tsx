import { apiFetch, revalidate } from "borgo-framework";
import { useState } from "react";
import type { Setting } from "@/.borgo/api-types";
import { dateTime, useHydrated } from "@/lib/format";
import { parts, refused, useT, type Translate } from "@/lib/i18n";

// what each setting decides, in a sentence; the key is the variable's name
const SAYS: Record<string, string> = {
  SIGNUPS: "Who may create an account",
  WORKSPACE_CREATION: "Who may open a workspace",
  WORKSPACE_IMPORT: "Who may bring a workspace in from an archive",
  MAX_UPLOAD_MB: "The most one file may weigh",
  MAX_STORAGE_MB: "The most a workspace's files may weigh (0: no limit)",
  MAX_UPLOAD_DAY_MB: "The most files one person may upload in a day, in every workspace together (0: no limit)",
  MAX_WORKSPACES_PER_USER: "The most workspaces one person may open (0: no limit)",
  MAX_MEMBERS: "The most people in one workspace (0: no limit)",
  IMPORT_MAX_MB: "The most an archive to import may weigh",
  VOICE_MESSAGES: "Voice messages",
  VOICE_MESSAGE_SECONDS: "The longest a voice message may be",
  FILE_SEARCH: "Search inside files",
  PERSONAL_TOKENS: "Tokens of a member's own",
  MESSAGE_REPORTS: "Reporting a message to the admins",
  SECURITY_LOG_DAYS: "The security log is kept (0: for good)",
  DRAFT_DAYS: "A draft left untouched is kept",
  STATS_MIN_COUNT: "The smallest count the statistics show as it is",
  RETENTION_DEFAULT_DAYS: "A new workspace keeps its messages (0: for good)",
  REPORT_CONTACT: "Where to write about something against the law: an email address or an https page",
  ACCESSIBILITY_STATUS: "What the accessibility page says of this server",
  ACCESSIBILITY_NOTES: "What is known not to be accessible yet, in a few sentences",
};

const GROUPS: [string, string][] = [
  ["door", "Who comes in"],
  ["limits", "Limits"],
  ["features", "What is switched on"],
  ["keeping", "How long things are kept"],
  ["notices", "What the public pages say"],
];

// the choices, in words
const CHOICE: Record<string, string> = {
  open: "anybody",
  invite: "whoever holds an invite",
  closed: "nobody",
  anyone: "anybody signed in",
  admins: "instance admins only",
  creators: "whoever may open a workspace",
  on: "on",
  off: "off",
  unassessed: "nobody has checked it yet",
  partial: "partly conforms to WCAG 2.1 AA",
  full: "fully conforms to WCAG 2.1 AA",
};

const UNIT: Record<string, string> = { MB: "MB", days: "days", seconds: "seconds" };

const shown = (t: Translate, s: Setting, value: string) => (s.kind === "choice" ? t(CHOICE[value] ?? value) : value === "" ? t("nothing") : s.unit ? `${value} ${t(UNIT[s.unit] ?? s.unit)}` : value);

// What an instance admin may turn without a restart. What is decided here
// stands before .env; taken back, .env holds again.
export function InstanceSettings({ settings }: { settings: Setting[] }) {
  const t = useT();
  const local = useHydrated();
  const [said, setSaid] = useState<{ key: string; words: string; ok: boolean } | null>(null);

  const call = async (key: string, method: "PUT" | "DELETE", value?: string) => {
    try {
      const res = await apiFetch(`/api/admin/settings/${key}`, {
        method,
        headers: value === undefined ? undefined : { "content-type": "application/json" },
        body: value === undefined ? undefined : JSON.stringify({ value }),
      });
      const data = await res.json().catch(() => null);
      setSaid({ key, ok: res.ok, words: res.ok ? "Saved." : (data?.error ?? "that did not work") });
      if (res.ok) revalidate();
    } catch {
      setSaid({ key, ok: false, words: "the connection dropped" });
    }
  };

  return (
    <div className="instance-settings">
      <p className="quiet">
        {parts(
          t("What is decided here holds at once, with no restart, and stands before the same variable in {env}; taken back, {env} holds again. Secrets, the addresses of other services and what guards the door - how people sign in, the second step, how long a browser stays signed in, who the admins are - are not here on purpose: they stay in {env}. Every change is written in the security log."),
          { env: <code>.env</code> },
        )}
      </p>
      {GROUPS.map(([group, title]) => (
        <section className="panel" key={group}>
          <h2>{t(title)}</h2>
          {settings
            .filter((s) => s.group === group)
            .map((s) => (
              <form
                className="setting"
                key={s.key}
                onSubmit={(e) => {
                  e.preventDefault();
                  call(s.key, "PUT", String(new FormData(e.currentTarget).get("value") ?? ""));
                }}
              >
                <label className="field" htmlFor={`set-${s.key}`}>
                  <span>{t(SAYS[s.key] ?? s.key)}</span>
                  <code className="quiet">{s.key}</code>
                </label>
                <div className="setting-value">
                  {s.kind === "choice" ? (
                    <select id={`set-${s.key}`} name="value" defaultValue={s.value} key={s.value}>
                      {(s.choices ?? []).map((c) => (
                        <option key={c} value={c}>
                          {t(CHOICE[c] ?? c)}
                        </option>
                      ))}
                    </select>
                  ) : s.kind === "number" ? (
                    <span className="with-unit">
                      <input id={`set-${s.key}`} name="value" type="number" inputMode="decimal" min={s.min} max={s.max} step={s.unit === "MB" ? "any" : 1} defaultValue={s.value} key={s.value} required />
                      {s.unit && <span className="quiet">{t(UNIT[s.unit] ?? s.unit)}</span>}
                    </span>
                  ) : s.max > 300 ? (
                    <textarea id={`set-${s.key}`} name="value" maxLength={s.max} rows={3} defaultValue={s.value} key={s.value} />
                  ) : (
                    <input id={`set-${s.key}`} name="value" maxLength={s.max} defaultValue={s.value} key={s.value} />
                  )}
                  <button type="submit" className="button small">
                    {t("Save")}
                  </button>
                  {s.decided && (
                    <button type="button" className="ghost" onClick={() => call(s.key, "DELETE")}>
                      {t("back to .env")}
                    </button>
                  )}
                </div>
                <p className="quiet setting-from">
                  {s.decided
                    ? t("Decided here by {who} on {when}. In .env: {value}.", { who: s.by || t("somebody"), when: s.at ? dateTime(s.at, local) : "", value: shown(t, s, s.env) })
                    : t("As .env says.")}
                </p>
                {said?.key === s.key && (
                  <p className={said.ok ? undefined : "error"} role={said.ok ? "status" : "alert"}>
                    {said.ok ? t(said.words) : refused(t, said.words)}
                  </p>
                )}
              </form>
            ))}
        </section>
      ))}
    </div>
  );
}
