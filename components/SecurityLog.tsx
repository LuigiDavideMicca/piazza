import type { SecurityEvent } from "@/.borgo/api-types";
import { Icon } from "@/components/bits";
import { dateTime, useHydrated } from "@/lib/format";
import { refused, useT, type Translate } from "@/lib/i18n";

// The security log as the pages show it: each line in words, the network it
// came from (cut to its /24 or /48 by the server, never whole) and the
// browser's family. The api's words for each kind are api/audit.go's.

// what happened, in words that follow who did it
const DID: Record<string, string> = {
  "signin.password": "signed in with the password",
  "signin.provider": "signed in through the sign-in service",
  "signin.second-step": "signed in with the second step",
  "signin.passkey": "signed in with a passkey",
  "signin.linked": "was linked to the sign-in service, and every browser signed in before was signed out",
  signout: "signed out",
  "session.closed": "signed a browser out",
  "session.revoked-all": "signed every other browser out",
  "password.changed": "changed the password",
  "password.reset": "set a new password from a reset link",
  "email.changed": "changed the email address",
  "email.change-asked": "asked to move the account to another address",
  "twostep.on": "turned the second step on",
  "twostep.off": "turned the second step off",
  "recovery.used": "used a recovery code",
  "passkey.added": "added a passkey:",
  "passkey.removed": "took a passkey away:",
  "account.deleted": "deleted the account",
  "export.account": "downloaded a copy of the account",
  "export.workspace": "asked for the export of the workspace",
  "import.workspace": "brought the workspace in from an archive",
  "export.log": "downloaded the security log",
  "export.statistics": "downloaded the statistics",
  "message.deleted": "deleted a message of",
  "poll.closed": "closed a question of",
  "room.changed": "changed the room",
  "room.deleted": "deleted the room",
  "room.member-added": "let into a private room",
  "room.member-removed": "took out of a room",
  "hold.set": "set a legal hold on",
  "hold.released": "released the legal hold on",
  "report.made": "reported",
  "report.resolved": "resolved a report about",
  "report.dismissed": "dismissed a report about",
  "instance.setting": "changed a setting of the server:",
  "token.personal-created": "made a token of their own:",
  "token.personal-revoked": "withdrew a token of",
  "token.personal-used": "used a token of their own for the first time today:",
  "token.created": "made a token for the bot",
  "token.rotated": "gave a new token to the bot",
  "token.revoked": "took the token away from the bot",
  "token.used": "used its token for the first time today",
  "webhook.created": "made the incoming webhook",
  "webhook.removed": "removed the incoming webhook",
  "webhook.rotated": "gave a new secret to the webhook",
  "outgoing.created": "made the outgoing webhook",
  "outgoing.removed": "removed the outgoing webhook",
  "outgoing.stopped": "stopped an outgoing webhook whose maker can no longer read its room:",
  "webhook.stopped": "stopped an incoming webhook whose maker can no longer read its room:",
  "role.changed": "changed the role of",
  "role.defined": "named a role of the workspace's own:",
  "role.redefined": "changed a role of the workspace's own:",
  "role.removed": "removed the role of the workspace's own",
  "role.granted": "gave a role of the workspace's own to",
  "role.revoked": "took a role of the workspace's own from",
  "room.moderator-named": "named a moderator of a room:",
  "room.moderator-removed": "took the name of moderator from",
  "member.removed": "showed the door to",
  "member.deactivated": "turned off the membership of",
  "member.reactivated": "brought back the membership of",
  "member.until": "set the last day as a guest of",
  "member.expired": "reached the last day as a guest",
  "member.claimed": "claimed what an import kept for",
  "invite.created": "wrote an invite:",
  "invite.bulk": "invited by email:",
  "invite.revoked": "took an invite back",
  "settings.changed": "changed a setting:",
  "workspace.renamed": "renamed the workspace:",
  "workspace.closed": "closed the workspace",
  "admin.suspended": "suspended the account of",
  "admin.let-back-in": "let back in the account of",
  "admin.granted": "made an instance admin of",
  "admin.revoked": "took the admin flag from",
  "admin.reset-link": "wrote a password reset link for",
  "admin.confirmed": "showed again it is them, to act on other accounts",
  "admin.account-deleted": "deleted the account of",
  "admin.job-retried": "put back in the queue:",
  "admin.job-discarded": "threw away:",
  // what the identity provider did, said of whom it was done to
  "directory.in": "was let in by the identity provider",
  "directory.back": "was brought back by the identity provider",
  "directory.out": "was put away by the identity provider",
  "directory.role": "was given another role by the identity provider:",
  "directory.lapsed": "was signed out: the identity provider has not vouched for them lately",
  "directory.signed-out": "was signed out by the identity provider",
  "directory.account": "was given an account by the identity provider",
  "directory.linked": "was found by the identity provider",
  "directory.deleted": "was deleted by the identity provider",
  "directory.group-made": "The identity provider made the group",
  "directory.group-removed": "The identity provider removed the group",
  "directory.rule-saved": "wrote a rule of the identity provider:",
  "directory.rule-removed": "took away the rule for the group",
  "directory.decides": "decided whether the identity provider decides who is in:",
  "directory.token-created": "made a SCIM token",
  "directory.token-revoked": "withdrew a SCIM token",
  // what the server did to the files it keeps, said of no account
  "files.sealing-on": "Files are sealed where they are kept from now on, with key",
  "files.key-changed": "The key that seals files changed:",
  "files.sealed": "Every file kept before is sealed now:",
  "files.sealing-off": "Files are kept as they come from now on: the server started without DATA_KEY",
  "files.unsealed": "Every sealed file was written back as it came:",
};

// what was tried and did not happen, said with nobody in front of it
const TRIED: Record<string, string> = {
  "signin.password": "A sign-in with the password failed",
  "signin.provider": "A sign-in through the sign-in service failed",
  "signin.second-step": "A second step at sign-in failed",
  "signin.passkey": "A sign-in with a passkey failed",
  "passkey.added": "Adding a passkey was refused",
  "passkey.removed": "Taking a passkey away was refused",
  "password.changed": "A change of password was refused",
  "email.changed": "A change of email address was refused",
  "twostep.off": "Turning the second step off was refused",
};

// why, in the api's fixed words
const WHY: Record<string, string> = {
  "wrong password": "wrong password",
  "no such account": "no such account",
  suspended: "the account is suspended",
  "wrong code": "wrong code",
  "too many codes": "too many codes tried",
  "provider unreachable": "the sign-in service did not answer",
  "provider refused": "the sign-in service said no",
  "address not verified": "the address is not verified there",
  "address not allowed": "an address this server does not take",
  "provider only": "only the sign-in service opens this server",
  "ran out of time": "it ran out of time",
  "unknown passkey": "a passkey this server does not keep",
  "another account's passkey": "a passkey of another account",
  "wrong signature": "the passkey's signature was not right",
  "counter went back": "a copy of the passkey, by its counter",
  "too many tries": "too many tries",
  "passkey alone refused": "a passkey alone does not sign in here",
  unreadable: "what the browser sent could not be read",
  "inactive in the directory": "inactive in the directory",
  "in a group of a rule": "in a group of a rule",
  "in the directory": "in the directory",
  "in no group of a rule": "in no group of a rule",
};

// the kinds, by their first word, as the filter offers them
export const GROUPS: Record<string, string> = {
  signin: "Sign-ins",
  signout: "Sign-outs",
  session: "Browsers signed out",
  password: "Passwords",
  email: "Email addresses",
  twostep: "Second step",
  recovery: "Recovery codes",
  passkey: "Passkeys",
  token: "Tokens",
  message: "Messages deleted by an admin",
  room: "Rooms",
  hold: "Legal holds",
  report: "Reports",
  instance: "Server settings",
  webhook: "Incoming webhooks",
  outgoing: "Outgoing webhooks",
  export: "Exports",
  role: "Roles",
  member: "Who is in",
  invite: "Invites",
  settings: "Settings",
  workspace: "The workspace itself",
  admin: "What instance admins did",
  account: "Accounts deleted",
  directory: "The identity provider",
  files: "Files at rest",
};

// the groups a workspace's own lines fall in
export const WORKSPACE_GROUPS = ["token", "webhook", "outgoing", "export", "import", "role", "member", "invite", "settings", "workspace", "message", "room", "hold", "report", "directory"];

// lines with nobody in front of them: the identity provider did it, to no account
const ALONE = new Set(["directory.group-made", "directory.group-removed", "files.sealing-on", "files.key-changed", "files.sealed", "files.sealing-off", "files.unsealed"]);

// where the thing happened is said after whose it was, set apart from it
const PLACED = new Set(["message.deleted", "poll.closed", "room.member-added", "room.member-removed", "token.personal-revoked", "role.granted", "role.revoked", "room.moderator-named", "room.moderator-removed"]);

function targetOf(e: SecurityEvent, t: Translate) {
  if (e.kind === "signin.passkey") return e.target === "provider" ? t("after the sign-in service") : e.target === "password" ? t("after the password") : "";
  if (e.kind === "signin.second-step") return e.target === "provider" ? t("after the sign-in service") : e.target === "password" ? t("after the password") : "";
  if (e.kind === "role.changed") {
    const [from, to] = e.target.split(" to ");
    return to ? `${t(from)} → ${t(to)}` : e.target;
  }
  if (PLACED.has(e.kind) && e.target) return `· ${e.target}`;
  // the counts the server wrote in its own words, said in the reader's
  if (e.kind === "files.key-changed") {
    const [from, to] = e.target.split(" to ");
    return to ? `${from} → ${to}` : e.target;
  }
  const passed = e.kind === "files.sealed" && /^key (\w+): (\d+) sealed, (\d+) sealed again, (\d+) cannot be opened$/.exec(e.target);
  if (passed) return t("key {key}: {sealed} sealed that were kept as they came, {again} sealed again, {bad} that cannot be opened", { key: passed[1], sealed: passed[2], again: passed[3], bad: passed[4] });
  const back = e.kind === "files.unsealed" && /^(\d+) files opened, (\d+) words opened, (\d+) cannot be opened$/.exec(e.target);
  if (back) return t("{files} files, the words read from {words} files, and {bad} that cannot be opened", { files: back[1], words: back[2], bad: back[3] });
  return e.target;
}

// one line, in words: who did what to whom, or what was tried and failed
export function sentence(e: SecurityEvent, t: Translate) {
  const failed = e.outcome === "failed";
  const object = targetOf(e, t);
  const whom = e.subject && e.subject !== e.actor ? e.subject : "";
  if (failed) {
    const said = t(TRIED[e.kind] ?? "Refused: {kind}", { kind: e.kind });
    return (
      <>
        {refused(t, said)}
        {whom && (
          <>
            {" "}
            · <strong>{whom}</strong>
          </>
        )}
        {object && <> · {object}</>}
      </>
    );
  }
  // what the identity provider did to no account: its words stand alone
  if (ALONE.has(e.kind)) {
    return (
      <>
        {t(DID[e.kind])} {object}
      </>
    );
  }
  // with nobody signed in to have done it - a reset link opened - the
  // account it was done to is who did it
  const who = e.actor || (e.byOther ? "" : e.subject);
  return (
    <>
      {who ? <strong>{who}</strong> : e.byOther ? t("An instance admin") : t("Somebody")} {t(DID[e.kind] ?? e.kind)}
      {e.actor && whom && (
        <>
          {" "}
          <strong>{whom}</strong>
        </>
      )}
      {object && e.kind !== "token.used" && <> {object}</>}
    </>
  );
}

// where it came from: the network, the browser's family, the workspace
function whereFrom(e: SecurityEvent, t: Translate, showWorkspace: boolean) {
  const bits: string[] = [];
  if (e.agent) {
    const [browser, system] = e.agent.split(" on ");
    bits.push(system ? t("{browser} on {system}", { browser, system }) : browser);
  }
  if (e.network) bits.push(t("from {network}", { network: e.network }));
  if (showWorkspace && e.workspace) bits.push(`/w/${e.workspace}`);
  return bits.join(" · ");
}

export function EventLine({ e, showWorkspace = false }: { e: SecurityEvent; showWorkspace?: boolean }) {
  const t = useT();
  const local = useHydrated();
  const from = whereFrom(e, t, showWorkspace);
  return (
    <li className={e.outcome === "failed" ? "failed" : undefined}>
      <time dateTime={e.at}>{dateTime(e.at, local)}</time>
      <div>
        <span className="said">
          {e.outcome === "failed" && (
            <span className="role role-guest">
              <Icon name="warn" size={12} /> {t("failed")}
            </span>
          )}{" "}
          {sentence(e, t)}
          {e.reason && <span className="quiet"> ({t(WHY[e.reason] ?? e.reason)})</span>}
        </span>
        {from && <small className="quiet">{from}</small>}
      </div>
    </li>
  );
}

export type LogFilters = { kind: string; from: string; to: string };

const query = (f: LogFilters, more: Record<string, string> = {}) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...f, ...more })) if (v) q.set(k, v);
  return q.toString();
};

// The whole log of a place, filtered: what kind, from which day to which.
// page is where the page lives (with ?tab=… when it needs one), api where
// the export is downloaded from; both get the filters as they are.
export function SecurityLog({
  events,
  hasMore,
  filters,
  page,
  keep = {},
  api,
  groups,
  showWorkspace = false,
}: {
  events: SecurityEvent[];
  hasMore: boolean;
  filters: LogFilters;
  page: string;
  keep?: Record<string, string>;
  api: string;
  groups: string[];
  showWorkspace?: boolean;
}) {
  const t = useT();
  const join = (path: string, q: string) => (q ? `${path}${path.includes("?") ? "&" : "?"}${q}` : path);
  return (
    <div className="security-log">
      <form method="get" className="stack inline log-filters">
        {Object.entries(keep).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <label className="field">
          <span>{t("What")}</span>
          <select name="kind" defaultValue={filters.kind}>
            <option value="">{t("everything")}</option>
            {groups.map((g) => (
              <option key={g} value={g}>
                {t(GROUPS[g] ?? g)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t("First day")}</span>
          <input type="date" name="from" defaultValue={filters.from} />
        </label>
        <label className="field">
          <span>{t("Last day")}</span>
          <input type="date" name="to" defaultValue={filters.to} />
        </label>
        <button type="submit" className="button small">
          {t("Show")}
        </button>
      </form>
      <p className="log-exports">
        <span className="quiet">{t("Download what is shown:")}</span>{" "}
        <a className="button small quiet-button" href={join(api, query(filters, { format: "csv" }))} download>
          <Icon name="download" size={15} /> CSV
        </a>{" "}
        <a className="button small quiet-button" href={join(api, query(filters, { format: "json" }))} download>
          <Icon name="download" size={15} /> JSON
        </a>
      </p>
      {events.length === 0 ? (
        <p className="quiet">{t("Nothing in the log for that.")}</p>
      ) : (
        <ul className="record security-lines">
          {events.map((e) => (
            <EventLine key={e.id} e={e} showWorkspace={showWorkspace} />
          ))}
        </ul>
      )}
      {hasMore && (
        <p>
          <a className="button quiet" href={join(page, query({ ...filters, ...keep } as LogFilters, { before: String(events[events.length - 1].id) }))}>
            {t("Earlier")}
          </a>
        </p>
      )}
    </div>
  );
}

// the filters a page was asked for, as the api takes them
export function filtersOf(url: URL): LogFilters {
  const day = (name: string) => {
    const v = url.searchParams.get(name) ?? "";
    return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "";
  };
  const kind = url.searchParams.get("kind") ?? "";
  return { kind: /^[a-z-]{1,20}(\.[a-z-]{1,30})?$/.test(kind) ? kind : "", from: day("from"), to: day("to") };
}

// The account's own: its last sign-ins and what changed on it, and what to
// do when one of them was not its person.
export function RecentActivity({ events }: { events: SecurityEvent[] }) {
  const t = useT();
  return (
    <div className="recent-activity" id="activity">
      <strong>{t("Recent activity")}</strong>
      <p className="quiet">{t("Sign-ins to your account, failed ones too, and what changed on it: with the network it came from, never the whole address.")}</p>
      {events.length === 0 ? (
        <p className="quiet">{t("Nothing yet.")}</p>
      ) : (
        <ul className="record security-lines">
          {events.map((e) => (
            <EventLine key={e.id} e={e} />
          ))}
        </ul>
      )}
      <details className="fold not-me">
        <summary>{t("This wasn't me")}</summary>
        <div className="stack">
          <p>{t("Then somebody else may know your password. Do both, in this order:")}</p>
          <ol>
            <li>
              <a href="#others">{t("Sign every other browser out")}</a>
              {" — "}
              {t("whoever it was is signed out wherever they are.")}
            </li>
            <li>
              <a href="#password">{t("Change your password")}</a>
              {" — "}
              {t("the old one opens nothing from then on.")}
            </li>
          </ol>
          <p className="quiet">{t("And if you have no second step yet, set one up: a password alone is one secret, and it was not kept.")}</p>
        </div>
      </details>
    </div>
  );
}
