import { CsrfField, redirect, type ActionContext, type LoaderContext, type Session, href } from "borgo-framework";
import type { Action, CustomRole, Integrations as IntegrationList, LegalHold, NotifyDetail, PermissionSetting, Retention, SessionPolicyView, Transfer, Usage, WorkspaceView } from "@/.borgo/api-types";
import { HoldsPanel, KeepingPanel } from "@/components/Keeping";
import { Icon, Meter } from "@/components/bits";
import { EmojiShelf } from "@/components/EmojiShelf";
import { Integrations } from "@/components/Integrations";
import { RolesPanel } from "@/components/Roles";
import { ExportPanel } from "@/components/Transfers";
import { useFrame } from "@/components/Shell";
import { dateTime, fileSize, useHydrated } from "@/lib/format";
import { titled } from "@/lib/head";
import { lasting, parts, refused, useT } from "@/lib/i18n";
import { fields, frame, refusal } from "@/lib/server";

export const head = titled(({ t }) => t("Workspace settings"), { in: "workspace" });

// the workspace as its keepers see it: what it holds, what it is called,
// how to take it away and how to close it
export async function loader(context: LoaderContext) {
  const { view } = await frame(context);
  const role = view.workspace.role;
  const where = { params: { workspace: context.params.slug } };
  const before = Number(new URL(context.request.url).searchParams.get("before")) || 0;
  if (role !== "owner" && role !== "admin") {
    // a member has of this page what the workspace lets them, by its levels
    // or a role of its own: the emoji, the integrations, the record
    const { addEmoji, manageIntegrations, readRecord } = view.can;
    if (!addEmoji && !manageIntegrations && !readRecord) return redirect(`/w/${context.params.slug}`);
    const [integrations, record] = await Promise.all([
      manageIntegrations ? context.api("GET /api/w/{workspace}/integrations", where) : null,
      readRecord ? context.api("GET /api/w/{workspace}/actions", before ? { ...where, query: { before } } : where) : null,
    ]);
    return { limited: true as const, emoji: addEmoji, integrations, actions: record?.actions ?? [], moreActions: record?.hasMore ?? false, record: readRecord };
  }
  const [usage, retention, record, integrations, allowed, sessions, exports, holds, notifyDetail, roles] = await Promise.all([
    context.api("GET /api/w/{workspace}/usage", where),
    context.api("GET /api/w/{workspace}/retention", where),
    context.api("GET /api/w/{workspace}/actions", before ? { ...where, query: { before } } : where),
    context.api("GET /api/w/{workspace}/integrations", where),
    context.api("GET /api/w/{workspace}/permissions", where),
    context.api("GET /api/w/{workspace}/sessions", where),
    role === "owner" ? context.api("GET /api/w/{workspace}/exports", where) : Promise.resolve({ exports: [] }),
    // the holds are the owners' alone to know of
    role === "owner" ? context.api("GET /api/w/{workspace}/holds", where) : Promise.resolve({ holds: [] }),
    context.api("GET /api/w/{workspace}/notify-detail", where),
    context.api("GET /api/w/{workspace}/roles", where),
  ]);
  return {
    roles: roles.roles ?? [],
    notifyDetail,
    usage,
    retention: { ...retention, rooms: retention.rooms ?? [] },
    holds: holds.holds ?? [],
    actions: record.actions ?? [],
    moreActions: record.hasMore,
    integrations,
    permissions: allowed.permissions ?? [],
    sessions,
    exports: exports.exports ?? [],
  };
}

export async function action(context: ActionContext) {
  const { api, params } = context;
  const field = await fields(context);
  const workspace = params.slug;
  const intent = field("intent");
  try {
    switch (intent) {
      case "rename":
        await api("PATCH /api/w/{workspace}", { params: { workspace }, body: { name: field("name") } });
        return { done: "rename" };
      case "sessions":
        await api("PUT /api/w/{workspace}/sessions", {
          params: { workspace },
          body: { lifetimeMinutes: Number(field("lifetime")) || 0, idleMinutes: Number(field("idle")) || 0 },
        });
        return { done: "sessions" };
      case "notify-detail":
        await api("PUT /api/w/{workspace}/notify-detail", { params: { workspace }, body: { detail: field("detail"), most: "" } });
        return { done: "notify-detail" };
      case "permission":
        // one form holds them all: each is sent, and the api writes and
        // records only the ones that moved
        for (const permission of Object.keys(MAY)) {
          const level = field(`level:${permission}`);
          if (level) await api("PUT /api/w/{workspace}/permissions", { params: { workspace }, body: { permission, level } });
        }
        return { done: "permission" };
      case "role-new":
        await api("POST /api/w/{workspace}/roles", { params: { workspace }, body: { name: field("name"), capabilities: field.all("capabilities") } });
        return { done: "roles" };
      case "role-edit":
        await api("PUT /api/w/{workspace}/roles/{id}", { params: { workspace, id: field("id") }, body: { name: field("name"), capabilities: field.all("capabilities") } });
        return { done: "roles" };
      case "role-remove":
        await api("DELETE /api/w/{workspace}/roles/{id}", { params: { workspace, id: field("id") } });
        return { done: "roles" };
      case "delete":
        await api("DELETE /api/w/{workspace}", { params: { workspace }, body: { confirm: field("confirm") } });
        return redirect("/app");
    }
  } catch (error) {
    return { intent, ...refusal(error, "that did not work") };
  }
  return { error: "unknown action" };
}

type Data = { intent?: string; done?: string; error?: string; field?: string };

// what the record says, in words
const DID: Record<string, string> = {
  joined: "joined",
  left: "left",
  removed: "removed",
  role: "changed a role:",
  invited: "wrote an invite",
  "invite-revoked": "took an invite back",
  deactivated: "deactivated:",
  reactivated: "brought back:",
  claimed: "claimed what an import kept for",
  "guest-until": "set a guest's last day:",
  "guest-ended": "reached their last day as a guest",
  renamed: "renamed the workspace",
  "room-opened": "opened",
  "room-changed": "changed",
  "room-deleted": "deleted",
  "room-let-in": "let",
  "room-shown-out": "took",
  "emoji-added": "added the emoji",
  "emoji-removed": "removed the emoji",
  "group-made": "made the group",
  "group-changed": "changed the group",
  "group-removed": "removed a group:",
  "directory-rule": "wrote a rule of the identity provider:",
  "directory-rule-removed": "took away the rule for the group",
  "directory-decides": "decided that",
  "scim-token": "made a SCIM token",
  "scim-token-withdrawn": "withdrew a SCIM token",
  "directory-in": "The identity provider let in",
  "directory-back": "The identity provider brought back",
  "directory-out": "The identity provider put away",
  "directory-role": "The identity provider changed the role of",
  retention: "decided that",
  "message-deleted": "deleted a message",
  "role-defined": "named a role of the workspace's own:",
  "role-redefined": "changed a role of the workspace's own:",
  "role-removed": "removed the role of the workspace's own",
  "role-granted": "gave a role of the workspace's own:",
  "role-revoked": "took a role of the workspace's own away:",
  "directory-role-granted": "The identity provider gave a role of the workspace's own:",
  "directory-role-revoked": "The identity provider took a role of the workspace's own away:",
  "moderator-named": "named a moderator:",
  "moderator-removed": "took the name of moderator from",
  notifications: "decided that",
  sessions: "decided that",
  permission: "decided that",
};

// each thing a workspace decides for itself, as the page asks it
// (the names are the api's: access.All)
const MAY: Record<string, string> = {
  "open-public-room": "Open a public room",
  "open-private-room": "Open a private room",
  invite: "Invite people",
  "call-room": "Call a whole room with @channel and @here",
  pin: "Pin messages",
  "add-emoji": "Add emoji",
};
const WHO: Record<string, string> = { members: "every member", admins: "admins only" };

type Full = {
  integrations: IntegrationList;
  usage: Usage;
  retention: Retention;
  holds: LegalHold[];
  notifyDetail: NotifyDetail;
  actions: Action[];
  moreActions: boolean;
  permissions: PermissionSetting[];
  roles: CustomRole[];
  sessions: SessionPolicyView;
  exports: Transfer[];
  actionData?: Data;
};

type Limited = { limited: true; emoji: boolean; integrations: IntegrationList | null; actions: Action[]; moreActions: boolean; record: boolean };

export default function Settings(props: Full | Limited) {
  const t = useT();
  if ("limited" in props) {
    // what a member holds of this page: the emoji alone keep the page's old name
    const only = props.emoji && !props.integrations && !props.record;
    return (
      <main className="page">
        <h1>{only ? t("Workspace emoji") : t("Workspace settings")}</h1>
        {props.emoji && <EmojiShelf />}
        {props.integrations && <Integrations list={props.integrations} />}
        {props.record && <RecordPanel actions={props.actions} moreActions={props.moreActions} owner={false} />}
      </main>
    );
  }
  return <WorkspaceSettings {...props} />;
}

// what was done in the workspace, as its record keeps it: the admins', and
// a role's that reads it
function RecordPanel({ actions, moreActions, owner }: { actions: Action[]; moreActions: boolean; owner: boolean }) {
  const t = useT();
  const { view } = useFrame();
  const local = useHydrated();
  const slug = view.workspace.slug;
  return (
    <section className="panel" id="record">
      <h2>{t("What was done here")}</h2>
      <p className="quiet">{t("Who was let in and shown out, which rooms opened and closed, what was changed: written when it happens, read by admins.")}</p>
      {owner && (
        <p>
          <a className="button small quiet-button" href={href("/w/[slug]/security", { slug })}>
            <Icon name="shield" size={15} /> {t("The security log")}
          </a>{" "}
          <span className="quiet">{t("Tokens, webhooks, roles and exports, with the network and the browser: for owners.")}</span>
        </p>
      )}
      <ul className="record">
        {actions.map((a) => (
          <li key={a.id}>
            <time dateTime={a.at}>{dateTime(a.at, local)}</time>
            <span>
              <strong>{a.actor}</strong> {t(DID[a.action] ?? a.action)} {a.target}
            </span>
          </li>
        ))}
      </ul>
      {moreActions && (
        <p>
          <a className="button quiet" href={`/w/${slug}/settings?before=${actions[actions.length - 1].id}#record`}>
            {t("Earlier")}
          </a>
        </p>
      )}
    </section>
  );
}

function WorkspaceSettings({ usage, retention, holds, notifyDetail, actions, moreActions, integrations, permissions, roles, sessions, exports, actionData }: Full) {
  const t = useT();
  const { view } = useFrame();
  const owner = view.workspace.role === "owner";
  const slug = view.workspace.slug;
  const wrong = (intent: string) => actionData?.intent === intent && actionData.error;
  const facts: [string, string][] = [
    ["people", usage.maxMembers > 0 ? t("{n} of {max}", { n: usage.members, max: usage.maxMembers }) : String(usage.members)],
    ["rooms", String(usage.rooms)],
    ["messages", String(usage.messages)],
    ["files", String(usage.files)],
  ];
  return (
    <>
      <main className="page">
        <h1>{t("Workspace settings")}</h1>

        <dl className="ledger">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dd>{value}</dd>
              <dt>{t(label)}</dt>
            </div>
          ))}
        </dl>
        <section className="panel">
          <h2>{t("What it weighs")}</h2>
          {usage.storageMax > 0 ? (
            <>
              <Meter used={usage.storageBytes} max={usage.storageMax} label={t("{used} of {max} used", { used: fileSize(usage.storageBytes), max: fileSize(usage.storageMax) })} />
              <p>
                {parts(t("{size} of files, of the {max} a workspace may keep on this server.", { max: fileSize(usage.storageMax) }), {
                  size: <strong>{fileSize(usage.storageBytes)}</strong>,
                })}
              </p>
              <p className="quiet">{t("When it is full no more files are taken. Deleting a message deletes its files and makes room.")}</p>
            </>
          ) : (
            <p>
              {parts(t("{size} of files. This server sets no limit."), { size: <strong>{fileSize(usage.storageBytes)}</strong> })}
            </p>
          )}
        </section>

        <section className="panel" id="permissions">
          <h2>{t("Who may do what")}</h2>
          <p className="quiet">
            {t("What a member may do here, and what is kept for the admins. A guest does none of these, and an owner all of them. A room may keep @channel and @here for its admins from its own settings.")}{" "}
            {!owner && t("The owner of the workspace decides these.")}
          </p>
          {owner ? (
            // one form and one button: six that each sent themselves would
            // race each other when two are changed in a breath
            <form method="post" className="permissions">
              <CsrfField />
              <input type="hidden" name="intent" value="permission" />
              {permissions.map((p) => (
                <div className="permission" key={p.permission}>
                  <label htmlFor={`may-${p.permission}`}>{t(MAY[p.permission] ?? p.permission)}</label>
                  <select id={`may-${p.permission}`} name={`level:${p.permission}`} defaultValue={p.level} key={p.level}>
                    {Object.keys(WHO).map((level) => (
                      <option key={level} value={level}>
                        {t(WHO[level])}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
              <div>
                <button type="submit" className="button small">
                  {t("Set who may do what")}
                </button>
              </div>
            </form>
          ) : (
            <div className="permissions">
              {permissions.map((p) => (
                <p className="permission" key={p.permission}>
                  <span>{t(MAY[p.permission] ?? p.permission)}</span> <strong>{t(WHO[p.level] ?? p.level)}</strong>
                </p>
              ))}
            </div>
          )}
          {actionData?.done === "permission" && <p role="status">{t("Saved.")}</p>}
          {wrong("permission") && (
            <p className="error" role="alert">
              {refused(t, actionData?.error ?? "")}
            </p>
          )}
        </section>

        <RolesPanel roles={roles} owner={owner} names={new Map((view.members ?? []).map((p) => [p.id, p.displayName]))} actionData={actionData} />

        <EmojiShelf />

        <Integrations list={integrations} />

        <SessionsPanel sessions={sessions} owner={owner} actionData={actionData} />

        <section className="panel" id="notifications">
          <h2>{t("What a notification says")}</h2>
          <form method="post" className="stack inline">
            <CsrfField />
            <input type="hidden" name="intent" value="notify-detail" />
            <label className="field">
              <span>{t("About this workspace, a notification or a letter may say")}</span>
              <select name="detail" defaultValue={notifyDetail.detail} key={notifyDetail.detail}>
                <option value="full">{t("Who wrote, where, and the first words")}</option>
                <option value="sender">{t("Who wrote and where, not what")}</option>
                <option value="hidden">{t("Only that something waits")}</option>
              </select>
            </label>
            <button type="submit" className="button">
              {t("Save")}
            </button>
          </form>
          <p className="quiet">
            {t("This is the most any notification about this workspace says: to a closed browser, on a lock screen, and in the letters that cross the mail. Each person may choose less for themselves, never more.")}
          </p>
          {notifyDetail.most !== "full" && (
            <p className="quiet">
              {notifyDetail.most === "sender" ? t("Whoever runs this server allows no more than who wrote and where.") : t("Whoever runs this server allows no more than that something waits.")}
            </p>
          )}
          {actionData?.done === "notify-detail" && <p role="status">{t("Saved.")}</p>}
          {wrong("notify-detail") && (
            <p className="error" role="alert">
              {refused(t, actionData?.error ?? "")}
            </p>
          )}
        </section>

        <KeepingPanel rules={retention} />

        {owner && <HoldsPanel holds={holds} />}

        <section className="panel" id="directory">
          <h2>{t("Identity provider")}</h2>
          <p className="quiet">{t("Who the organisation's identity provider lets in, with which role and into which rooms, and whether it decides who is in at all.")}</p>
          <p>
            <a className="button small quiet-button" href={href("/w/[slug]/directory", { slug })}>
              <Icon name="people" size={15} /> {t("Rules and SCIM")}
            </a>
          </p>
        </section>

        <RecordPanel actions={actions} moreActions={moreActions} owner={owner} />

        {owner && (
          <section className="panel">
            <h2>{t("The name on the square")}</h2>
            <form method="post" className="stack inline">
              <CsrfField />
              <input type="hidden" name="intent" value="rename" />
              <label className="field">
                <span>{t("Workspace name")}</span>
                <input name="name" defaultValue={view.workspace.name} maxLength={80} required />
              </label>
              <button type="submit" className="button">
                {t("Rename")}
              </button>
            </form>
            <p className="quiet">{t("Its address, /w/{slug}, stays as it is: links people saved keep working.", { slug })}</p>
            {wrong("rename") && (
              <p className="error" role="alert">
                {refused(t, actionData?.error ?? "")}
              </p>
            )}
            {actionData?.done === "rename" && (
              <p className="saved" role="status">
                <Icon name="check" size={16} /> {t("Renamed.")}
              </p>
            )}
          </section>
        )}

        {owner && <ExportPanel slug={slug} exports={exports} />}

        {owner && (
          <section className="panel danger-panel">
            <h2>{t("Close the workspace")}</h2>
            <p>
              {parts(
                usage.members === 1
                  ? t("Every room, every message and every file in {name} is deleted. There is no undo: take the export first if anything here is worth keeping.")
                  : t("Every room, every message and every file in {name} is deleted for all {n} people in it. There is no undo: take the export first if anything here is worth keeping.", { n: usage.members }),
                { name: <strong>{view.workspace.name}</strong> },
              )}
            </p>
            <details className="fold" open={Boolean(wrong("delete")) || undefined}>
              <summary>{t("I want to close it")}</summary>
              <form method="post" className="stack">
                <CsrfField />
                <input type="hidden" name="intent" value="delete" />
                <label className={wrong("delete") ? "field bad" : "field"}>
                  <span>
                    {parts(t("Type its address, {slug}, to confirm"), { slug: <code>{slug}</code> })}
                  </span>
                  <input name="confirm" autoComplete="off" autoCapitalize="none" required />
                  {wrong("delete") && <small role="alert">{refused(t, actionData?.error ?? "")}</small>}
                </label>
                <button type="submit" className="button small danger-button">
                  {t("Delete this workspace for good")}
                </button>
              </form>
            </details>
          </section>
        )}
      </main>
    </>
  );
}

// the lengths an owner picks from, in minutes: those shorter than what the
// server gives are offered, and the one in force if it is none of them
const LIFETIMES = [60, 480, 720, 1440, 3 * 1440, 7 * 1440];
const IDLES = [15, 30, 60, 4 * 60, 8 * 60, 1440];

// How long the people of this workspace stay signed in. A browser is signed
// in to the whole server, so this holds them wherever they are on it; the
// api refuses anything longer than what the server gives
function SessionsPanel({ sessions, owner, actionData }: { sessions: SessionPolicyView; owner: boolean; actionData?: Data }) {
  const t = useT();
  const life = sessions.serverLifetimeMinutes;
  const idle = sessions.serverIdleMinutes;
  const lifetimes = LIFETIMES.filter((m) => m < life);
  if (sessions.lifetimeMinutes > 0 && !lifetimes.includes(sessions.lifetimeMinutes)) lifetimes.push(sessions.lifetimeMinutes);
  const idles = IDLES.filter((m) => m < life && (idle === 0 || m < idle));
  if (sessions.idleMinutes > 0 && !idles.includes(sessions.idleMinutes)) idles.push(sessions.idleMinutes);
  const heldLife = sessions.lifetimeMinutes || life;
  const heldIdle = sessions.idleMinutes || idle;
  const wrong = actionData?.intent === "sessions" && actionData.error;
  return (
    <section className="panel" id="sessions">
      <h2>{t("How long people stay signed in")}</h2>
      {owner ? (
        <form method="post" className="stack inline">
          <CsrfField />
          <input type="hidden" name="intent" value="sessions" />
          <label className="field">
            <span>{t("Signed out after")}</span>
            <select name="lifetime" defaultValue={sessions.lifetimeMinutes} key={`l${sessions.lifetimeMinutes}`}>
              <option value={0}>{t("{life}, as the server says", { life: lasting(t, life) })}</option>
              {lifetimes.map((m) => (
                <option key={m} value={m}>
                  {lasting(t, m)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t("Or after this long unused")}</span>
            <select name="idle" defaultValue={sessions.idleMinutes} key={`i${sessions.idleMinutes}`}>
              <option value={0}>{idle > 0 ? t("{idle}, as the server says", { idle: lasting(t, idle) }) : t("no limit, as the server says")}</option>
              {idles.map((m) => (
                <option key={m} value={m}>
                  {lasting(t, m)}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="button">
            {t("Save")}
          </button>
        </form>
      ) : (
        <p>
          {heldIdle > 0
            ? t("A browser is signed out {life} after signing in, or after {idle} unused.", { life: lasting(t, heldLife), idle: lasting(t, heldIdle) })
            : t("A browser is signed out {life} after signing in.", { life: lasting(t, heldLife) })}{" "}
          {t("Its owner decides.")}
        </p>
      )}
      <p className="quiet">
        {t("A browser is signed in to the whole server, not to one workspace: whoever is in this one is held to this wherever they are on the server, and to the shortest any of their workspaces asks. Nobody stays signed in longer than the server allows.")}
      </p>
      {actionData?.done === "sessions" && <p role="status">{t("Saved.")}</p>}
      {wrong && (
        <p className="error" role="alert">
          {refused(t, actionData?.error ?? "")}
        </p>
      )}
    </section>
  );
}
