import type { ReactNode } from "react";
import { ApiError, CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import type { AdminAction, AdminOverview, AdminUser, AdminWork, AdminWorkspace, SecurityEvent, Setting, Statistics } from "@/.borgo/api-types";
import { InstanceSettings } from "@/components/InstanceSettings";
import { StatisticsView } from "@/components/Statistics";
import { ConfirmButton, CopyField, Icon } from "@/components/bits";
import { GROUPS, SecurityLog, filtersOf, type LogFilters } from "@/components/SecurityLog";
import { logout } from "@/components/Shell";
import { Plaza } from "@/components/Site";
import { dateTime, fileSize, useHydrated } from "@/lib/format";
import { titled } from "@/lib/head";
import { lasting, parts, refused, useT } from "@/lib/i18n";
import { fields, refusal } from "@/lib/server";

export const head = titled(({ t }) => t("Admin"));

// The instance's own page: who is here, what it weighs, and what to do
// about an account or a workspace that should not be. The api answers 404
// to whoever is not an instance admin, and so does this page.
export async function loader({ api, request, session }: LoaderContext) {
  const url = new URL(request.url);
  const asked = url.searchParams.get("tab");
  const tab: Tab = asked === "workspaces" || asked === "log" || asked === "work" || asked === "security" || asked === "statistics" || asked === "settings" ? asked : "people";
  // the range of the statistics, as the form below them asked it
  const range: Record<string, string> = {};
  for (const name of ["from", "to", "by"]) {
    const value = url.searchParams.get(name);
    if (value) range[name] = value;
  }
  const q = (url.searchParams.get("q") ?? "").trim();
  const before = Number(url.searchParams.get("before")) || 0;
  const page: Record<string, string | number> = before ? { q, before } : { q };
  const filters = filtersOf(url);
  try {
    const [overview, people, places, log, work, security, settings, stats] = await Promise.all([
      api("GET /api/admin/overview"),
      tab === "people" ? api("GET /api/admin/users", { query: page }) : null,
      tab === "workspaces" ? api("GET /api/admin/workspaces", { query: page }) : null,
      tab === "log" ? api("GET /api/admin/actions", before ? { query: { before } } : undefined) : null,
      tab === "work" ? api("GET /api/admin/jobs") : null,
      tab === "security" ? api("GET /api/admin/security", { query: before ? { ...filters, before } : filters }) : null,
      tab === "settings" ? api("GET /api/admin/settings") : null,
      tab === "statistics"
        ? api("GET /api/admin/statistics", { query: range }).catch((error) => {
            // a range it refused: the last thirty days instead
            if (error instanceof ApiError && error.status === 400) return api("GET /api/admin/statistics");
            throw error;
          })
        : null,
    ]);
    return {
      overview,
      tab,
      q,
      before,
      users: people?.users ?? [],
      workspaces: places?.workspaces ?? [],
      actions: log?.actions ?? [],
      events: security?.events ?? [],
      filters,
      hasMore: log?.hasMore ?? security?.hasMore ?? false,
      work: work ?? { counts: [], dead: [] },
      stats,
      settings: settings?.settings ?? [],
      total: people?.total ?? places?.total ?? 0,
      origin: url.origin,
      meId: session?.userId ?? 0,
    };
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 401)) return redirect("/app");
    throw error;
  }
}

export async function action(context: ActionContext) {
  const { api } = context;
  const field = await fields(context);
  const user = field("user");
  try {
    switch (field("intent")) {
      case "confirm":
        await api("POST /api/admin/confirm", { body: { password: field("password"), code: field("code") } });
        return { done: "Confirmed: for ten minutes this browser can act on other accounts." };
      case "suspend":
        await api("POST /api/admin/users/{user}/suspend", { params: { user }, body: { suspended: field("suspended") === "yes" } });
        return { done: field("suspended") === "yes" ? "Suspended: signed out everywhere, and kept out." : "Let back in." };
      case "grant":
        await api("POST /api/admin/users/{user}/admin", { params: { user }, body: { admin: field("admin") === "yes" } });
        return { done: field("admin") === "yes" ? "They are an instance admin now." : "No longer an instance admin." };
      case "reset": {
        const link = await api("POST /api/admin/users/{user}/reset-link", { params: { user } });
        return { link: link.path, linkFor: field("username") };
      }
      case "two-step-off":
        await api("POST /api/admin/users/{user}/two-step-off", { params: { user } });
        return { done: "Their second step is off: the password alone signs them in, until they set it up again." };
      case "delete-user":
        await api("DELETE /api/admin/users/{user}", { params: { user } });
        return { done: "Account deleted." };
      case "delete-workspace":
        await api("DELETE /api/admin/workspaces/{id}", { params: { id: field("workspace") } });
        return { done: "Workspace deleted, with its rooms and files." };
      case "retry-job":
        await api("POST /api/admin/jobs/{id}/retry", { params: { id: field("job") } });
        return { done: "Back in the queue, with all its attempts." };
      case "discard-job":
        await api("DELETE /api/admin/jobs/{id}", { params: { id: field("job") } });
        return { done: "Thrown away." };
    }
  } catch (error) {
    return refusal(error, "that did not work");
  }
  return { error: "unknown action" };
}

type Data = { error?: string; done?: string; link?: string; linkFor?: string };

type Tab = "people" | "workspaces" | "log" | "work" | "security" | "statistics" | "settings";

type Props = {
  overview: AdminOverview;
  tab: Tab;
  q: string;
  before: number;
  users: AdminUser[];
  workspaces: AdminWorkspace[];
  actions: AdminAction[];
  events: SecurityEvent[];
  filters: LogFilters;
  hasMore: boolean;
  work: AdminWork;
  stats: Statistics | null;
  settings: Setting[];
  total: number;
  origin: string;
  meId: number;
  actionData?: Data;
};

function Act({ intent, children, ...more }: { intent: string; children: ReactNode } & Record<string, unknown>) {
  return (
    <form method="post">
      <CsrfField />
      <input type="hidden" name="intent" value={intent} />
      {Object.entries(more).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={String(value)} />
      ))}
      {children}
    </form>
  );
}

// What an action on somebody else's account asks first: that the admin
// shows again who they are, with the password and the app's code. It holds
// for ten minutes on this browser, and a sign-in of the last ten minutes
// counts. Another instance admin is reached only by an admin INSTANCE_ADMINS
// names, and the account is told by mail what was done to it.
function AdminConfirm({ overview, local }: { overview: AdminOverview; local: boolean }) {
  const t = useT();
  if (overview.confirmedUntil) {
    return <p className="quiet">{t("You showed it is you: until {when} this browser can act on other accounts, and each is told by mail what was done to it.", { when: dateTime(overview.confirmedUntil, local) })}</p>;
  }
  if (!overview.confirmPassword) {
    return <p className="quiet">{t("Acting on other accounts asks for a sign-in of the last ten minutes: sign out and in again first. Each account is told by mail what was done to it.")}</p>;
  }
  return (
    <Act intent="confirm">
      <p className="quiet">{t("Acting on other accounts asks you to show again that it is you; that holds for ten minutes. Each account is told by mail what was done to it.")}</p>
      <div className="stack inline">
        <label className="field">
          <span>{t("Your password")}</span>
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        {overview.confirmCode && (
          <label className="field">
            <span>{t("The code your authenticator shows")}</span>
            <input name="code" inputMode="numeric" autoComplete="one-time-code" required />
          </label>
        )}
        <button type="submit" className="button small">
          {t("Confirm it is you")}
        </button>
      </div>
    </Act>
  );
}

export default function Admin({ overview, tab, q, before, users, workspaces, actions, events, filters, hasMore, work, stats, settings, total, origin, meId, actionData }: Props) {
  const t = useT();
  const local = useHydrated();
  const ledger: [string, string | number][] = [
    ["people", overview.people],
    ["workspaces", overview.workspaces],
    ["messages", overview.messages],
    ["files", fileSize(overview.storageBytes)],
  ];
  const shown = tab === "people" ? users.length : workspaces.length;
  return (
    <Plaza
      wide="full"
      nav={
        <>
          <a href="/app">{t("Workspaces")}</a>
          <a href="/settings">{t("You")}</a>
          <button type="button" className="ghost" onClick={logout}>
            {t("log out")}
          </button>
        </>
      }
    >
      <p className="eyebrow">
        <Icon name="shield" size={14} /> {t("this instance")} · piazza {overview.version}
      </p>
      <h1>{t("Admin")}</h1>
      <dl className="ledger">
        {ledger.map(([label, value]) => (
          <div key={label}>
            <dd>{value}</dd>
            <dt>{t(label)}</dt>
          </div>
        ))}
      </dl>
      <ul className="facts">
        <li>
          {parts(t("Accounts: {state}"), {
            state: <strong>{overview.signups === "open" ? t("anybody may create one") : overview.signups === "invite" ? t("by invite link only") : t("closed")}</strong>,
          })}
        </li>
        <li>
          {parts(t("Mail: {state}"), { state: <strong>{overview.mail ? t("on") : t("off - resets are handed over as links, from this page")}</strong> })}
        </li>
        <li>
          {parts(t("Attempt limits: {state}"), {
            state: <strong>{overview.rateLimits ? t("on") : t("off - switch RATE_LIMITS back on before anybody else can reach this server")}</strong>,
          })}
        </li>
        <li>
          {parts(t("Files at rest: {state}"), {
            state: (
              <strong>
                {!overview.filesAtRest.sealing
                  ? t("kept as they were sent - set DATA_KEY to seal them")
                  : (overview.filesAtRest.pending?.length ?? 0) > 0
                    ? t("sealed with key {key}, and what was kept before is being sealed", { key: overview.filesAtRest.keyId })
                    : t("sealed with key {key}", { key: overview.filesAtRest.keyId })}
              </strong>
            ),
          })}
          {overview.filesAtRest.unreadable > 0 && <> · {t("files that cannot be opened: {n}, named in the log", { n: overview.filesAtRest.unreadable })}</>}
        </li>
        <li>
          {parts(t("Second step at sign-in: {state}"), {
            state: (
              <strong>
                {overview.requireTwoStep === "everyone"
                  ? t("asked of every account")
                  : overview.requireTwoStep === "admins"
                    ? t("asked of instance admins")
                    : t("each account decides for itself")}
              </strong>
            ),
          })}
          {overview.requireTwoStep !== "off" && <> · {t("accounts without one: {n}", { n: overview.withoutTwoStep })}</>}
        </li>
        <li>
          {parts(t("Passkeys: {state}"), {
            state: (
              <strong>
                {overview.passkeys === "second-step"
                  ? t("the second step after the password only - PASSKEYS=second-step")
                  : overview.passkeys === "sign-in"
                    ? t("a sign-in by themselves, or the second step after the password")
                    : t("off - PUBLIC_URL must name this server's host")}
              </strong>
            ),
          })}
        </li>
        {overview.sso && (
          <li>
            {parts(t("After {sso}: {state}"), {
              sso: overview.sso,
              state: <strong>{overview.ssoSecondStep === "piazza" ? t("piazza asks for its own second step too") : t("the second step is left to the sign-in service: piazza asks for none")}</strong>,
            })}
          </li>
        )}
        {/* the policy in force, as .env set it: read here, changed there */}
        <li>
          {parts(t("Signing in: {state}"), {
            state: (
              <strong>
                {overview.signin === "provider"
                  ? t("through {sso} only", { sso: overview.sso })
                  : overview.sso
                    ? t("a password, or {sso}", { sso: overview.sso })
                    : t("a password")}
              </strong>
            ),
          })}
          {overview.signin === "provider" && (
            <>
              {" "}
              ·{" "}
              {overview.breakGlass === 0
                ? t("INSTANCE_ADMINS names nobody: on the day the sign-in service is down, nobody signs in")
                : overview.breakGlass === 1
                  ? t("a password still signs in the one admin INSTANCE_ADMINS names, for the day the sign-in service is down")
                  : t("a password still signs in the {n} admins INSTANCE_ADMINS names, for the day the sign-in service is down", { n: overview.breakGlass })}
            </>
          )}
        </li>
        <li>
          {parts(t("Sessions: {state}"), {
            state: (
              <strong>
                {overview.sessionIdleMinutes > 0
                  ? t("{life} from signing in, and signed out after {idle} unused", { life: lasting(t, overview.sessionLifetimeMinutes), idle: lasting(t, overview.sessionIdleMinutes) })
                  : t("{life} from signing in, however long unused", { life: lasting(t, overview.sessionLifetimeMinutes) })}
              </strong>
            ),
          })}
          {overview.stricterWorkspaces > 0 && <> · {t("workspaces that ask for less: {n}", { n: overview.stricterWorkspaces })}</>}
        </li>
        <li>
          {parts(t("New passwords: {state}"), {
            state: <strong>{t("at least {n} characters, none of the {count} most common, and without the account's name", { n: overview.passwordMin, count: overview.commonRefused })}</strong>,
          })}
        </li>
        <li className="quiet">{t("Set in .env: SIGNIN, SESSION_LIFETIME, SESSION_IDLE, PASSWORD_MIN_LENGTH.")}</li>
        {overview.suspended > 0 && (
          <li>
            {parts(t("Suspended accounts: {n}"), { n: <strong>{overview.suspended}</strong> })}
          </li>
        )}
      </ul>

      {actionData?.error && (
        <p className="error" role="alert">
          {refused(t, actionData.error)}
        </p>
      )}
      {actionData?.done && (
        <p className="saved" role="status">
          <Icon name="check" size={16} /> {t(actionData.done)}
        </p>
      )}
      {actionData?.link && (
        <div className="notice" role="status">
          <div>
            <strong>{t("A reset link for @{username}.", { username: actionData.linkFor ?? "" })}</strong>{" "}
            {t("Hand it over yourself: it works once, for a day, and whoever holds it sets the password.")}
            <CopyField value={`${origin}${actionData.link}`} label={t("Reset link")} />
          </div>
        </div>
      )}

      <nav className="tabs" aria-label={t("What to look at")}>
        <a href="/admin" className={tab === "people" ? "on" : undefined} aria-current={tab === "people" ? "page" : undefined}>
          {t("People")}
        </a>
        <a href="/admin?tab=workspaces" className={tab === "workspaces" ? "on" : undefined} aria-current={tab === "workspaces" ? "page" : undefined}>
          {t("Workspaces")}
        </a>
        <a href="/admin?tab=log" className={tab === "log" ? "on" : undefined} aria-current={tab === "log" ? "page" : undefined}>
          {t("What was done")}
        </a>
        <a href="/admin?tab=work" className={tab === "work" ? "on" : undefined} aria-current={tab === "work" ? "page" : undefined}>
          {t("Work")}
        </a>
        <a href="/admin?tab=security" className={tab === "security" ? "on" : undefined} aria-current={tab === "security" ? "page" : undefined}>
          {t("Security log")}
        </a>
        <a href="/admin?tab=statistics" className={tab === "statistics" ? "on" : undefined} aria-current={tab === "statistics" ? "page" : undefined}>
          {t("Statistics")}
        </a>
        <a href="/admin?tab=settings" className={tab === "settings" ? "on" : undefined} aria-current={tab === "settings" ? "page" : undefined}>
          {t("Settings")}
        </a>
      </nav>
      {tab === "work" && <Work work={work} />}
      {tab === "settings" && <InstanceSettings settings={settings} />}
      {tab === "statistics" && stats && <StatisticsView stats={stats} scope="instance" page="/admin" keep={{ tab: "statistics" }} exportUrl="/api/admin/statistics/export" />}
      {tab === "security" && (
        <>
          <p className="quiet">
            {t("Sign-ins and failed ones, keys made and used, and what admins and owners did, newest first: each with the network it came from, cut to its /24 or /48, and the browser's family. Never a password, a code, a token or anything anybody said.")}{" "}
            {overview.securityLogDays > 0 ? t("A line is kept {n} days.", { n: overview.securityLogDays }) : t("Every line is kept.")}
          </p>
          <SecurityLog
            events={events}
            hasMore={hasMore}
            filters={filters}
            page="/admin"
            keep={{ tab: "security" }}
            api="/api/admin/security/export"
            groups={Object.keys(GROUPS)}
            showWorkspace
          />
        </>
      )}
      {tab === "log" && (
        <>
          <p className="quiet">
            {actions.length === 0
              ? before
                ? t("Nothing earlier.")
                : t("Nothing has been done from this page yet.")
              : t("What admins did from this page, newest first. Actions are recorded, never what anybody said.")}
          </p>
          <ul className="admin-list">
            {actions.map((a) => (
              <li key={a.id}>
                <div className="admin-who">
                  <strong>{a.admin}</strong> {a.action} <strong>{a.target}</strong>
                  <br />
                  <span className="quiet">{dateTime(a.createdAt, local)}</span>
                </div>
              </li>
            ))}
          </ul>
          {hasMore && (
            <p>
              <a className="button quiet" href={`/admin?tab=log&before=${actions[actions.length - 1].id}`}>
                {t("Earlier")}
              </a>
            </p>
          )}
        </>
      )}
      {(tab === "people" || tab === "workspaces") && (
      <>
      <form method="get" className="stack inline">
        {tab === "workspaces" && <input type="hidden" name="tab" value="workspaces" />}
        <label className="field grow">
          <span>{tab === "people" ? t("A name, a username or an address") : t("A name or an address")}</span>
          <input name="q" type="search" defaultValue={q} />
        </label>
        <button type="submit" className="button">
          {t("Find")}
        </button>
      </form>
      <p className="quiet">
        {shown === 0
          ? before
            ? t("Nothing earlier.")
            : t("Nothing by that name.")
          : before
            ? t("{shown} earlier, of {total}.", { shown, total })
            : shown < total
              ? t("The latest {shown} of {total}.", { shown, total })
              : t("{total} in all.", { total })}
      </p>

      {tab === "people" && (
        <AdminConfirm overview={overview} local={local} />
      )}
      {tab === "people" ? (
        <ul className="admin-list">
          {users.map((u) => (
            <li key={u.id} className={u.suspended ? "off" : undefined}>
              <div className="admin-who">
                <strong>{u.displayName}</strong> <span className="quiet">@{u.username}{u.id === meId && ` ${t("(you)")}`}</span>
                {u.admin && <span className="role role-owner">{t("admin")}</span>}
                {u.suspended && <span className="role role-guest">{t("suspended")}</span>}
                {u.bot && <span className="role role-guest">bot</span>}
                <br />
                <span className="quiet">
                  {u.email}
                  {overview.mail && !u.emailVerified && ` ${t("(not confirmed)")}`} · {t("since {when}", { when: dateTime(u.createdAt, local) })} ·{" "}
                  {u.workspaces === 1 ? t("1 workspace") : t("{n} workspaces", { n: u.workspaces })} · {u.messages === 1 ? t("1 message") : t("{n} messages", { n: u.messages })}
                </span>
              </div>
              <div className="admin-acts" hidden={u.id === meId}>
                <Act intent="reset" user={u.id} username={u.username}>
                  <button type="submit" className="ghost">
                    <Icon name="link" size={15} /> {t("reset link")}
                  </button>
                </Act>
                <Act intent="grant" user={u.id} admin={u.admin ? "no" : "yes"}>
                  <ConfirmButton className="ghost" sure={u.admin ? t("yes, remove admin") : t("yes, make admin")}>
                    {u.admin ? t("remove admin") : t("make admin")}
                  </ConfirmButton>
                </Act>
                <Act intent="suspend" user={u.id} suspended={u.suspended ? "no" : "yes"}>
                  {u.suspended ? (
                    <button type="submit" className="ghost">
                      {t("let back in")}
                    </button>
                  ) : (
                    <ConfirmButton sure={t("yes, suspend")}>{t("suspend")}</ConfirmButton>
                  )}
                </Act>
                {u.twoStep && (
                  <Act intent="two-step-off" user={u.id}>
                    <ConfirmButton className="ghost" sure={t("yes: they lost the phone and the codes")}>{t("second step off")}</ConfirmButton>
                  </Act>
                )}
                <Act intent="delete-user" user={u.id}>
                  <ConfirmButton sure={t("yes, delete the account")}>{t("delete")}</ConfirmButton>
                </Act>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="admin-list">
          {workspaces.map((w) => (
            <li key={w.id}>
              <div className="admin-who">
                <strong>{w.name}</strong> <span className="quiet">/w/{w.slug}</span>
                <br />
                <span className="quiet">
                  {w.owners ? t("owned by {owners}", { owners: w.owners.split(", ").map((o) => `@${o}`).join(", ") }) : t("owned by nobody")} · {t("{n} people", { n: w.members })} ·{" "}
                  {w.messages === 1 ? t("1 message") : t("{n} messages", { n: w.messages })} · {t("{size} of files", { size: fileSize(w.storageBytes) })} ·{" "}
                  {w.lastMessage ? t("last word {when}", { when: dateTime(w.lastMessage, local) }) : t("silent so far")}
                </span>
              </div>
              <div className="admin-acts">
                <Act intent="delete-workspace" workspace={w.id}>
                  <ConfirmButton sure={t("yes, delete it and its files")}>{t("delete")}</ConfirmButton>
                </Act>
              </div>
            </li>
          ))}
        </ul>
      )}
      {shown > 0 && shown === 100 && (
        <p>
          <a
            className="button quiet"
            href={`/admin?${tab === "workspaces" ? "tab=workspaces&" : ""}${q ? `q=${encodeURIComponent(q)}&` : ""}before=${
              tab === "people" ? users[users.length - 1].id : workspaces[workspaces.length - 1].id
            }`}
          >
            {t("Earlier")}
          </a>
        </p>
      )}
      </>
      )}
    </Plaza>
  );
}

// what each kind of work is called on this page
const kindNames: Record<string, string> = {
  mail: "Letters",
  push: "Pushes to closed browsers",
  webhook: "Outgoing webhooks",
  preview: "Link cards",
  words: "Words read from files",
};

// What this server does after a request has answered, and what it gave up
// on. The api shows no job's content: the key names rows by number, and
// the error has its addresses and tokens cut out.
function Work({ work }: { work: AdminWork }) {
  const t = useT();
  const local = useHydrated();
  const counts = work.counts ?? [];
  const dead = work.dead ?? [];
  const kinds = [...new Set([...Object.keys(kindNames), ...counts.map((c) => c.kind)])];
  const count = (kind: string, state: string) => counts.find((c) => c.kind === kind && c.state === state)?.n ?? 0;
  return (
    <>
      <p className="quiet">
        {t(
          "What this server does once a request has been answered. What fails is tried again, a little later each time; what fails every time is given up, and kept here for thirty days.",
        )}
      </p>
      <ul className="admin-list">
        {kinds.map((kind) => (
          <li key={kind}>
            <div className="admin-who">
              <strong>{t(kindNames[kind] ?? kind)}</strong>
              <br />
              <span className="quiet">
                {t("{n} waiting", { n: count(kind, "ready") })} · {t("{n} running", { n: count(kind, "running") })} ·{" "}
                {t("{n} done this week", { n: count(kind, "done") })} · {t("{n} given up", { n: count(kind, "dead") })}
              </span>
            </div>
          </li>
        ))}
      </ul>
      <h2>{t("Given up")}</h2>
      <p className="quiet">
        {dead.length === 0
          ? t("Nothing has been given up.")
          : t("Retry gives one all its attempts again. What it carries is not shown; what went wrong is, with addresses and tokens cut out.")}
      </p>
      <ul className="admin-list">
        {dead.map((d) => (
          <li key={d.id}>
            <div className="admin-who">
              <strong>{t(kindNames[d.kind] ?? d.kind)}</strong> <span className="quiet">{d.key}</span>
              <br />
              <span className="quiet">
                {d.attempts === 1 ? t("tried once") : t("tried {n} times", { n: d.attempts })} · {t("given up {when}", { when: dateTime(d.diedAt, local) })}
              </span>
              <br />
              <code className="job-error">{d.lastError || t("no reason was kept")}</code>
            </div>
            <div className="admin-acts">
              <Act intent="retry-job" job={d.id}>
                <button type="submit" className="ghost">
                  <Icon name="up" size={15} /> {t("retry")}
                </button>
              </Act>
              <Act intent="discard-job" job={d.id}>
                <ConfirmButton sure={t("yes, throw it away")}>{t("throw away")}</ConfirmButton>
              </Act>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
