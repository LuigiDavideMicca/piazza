import { CsrfField, redirect, type ActionContext, type HeadContext, type LoaderContext, type Session } from "borgo-framework";
import type { Action, Integrations as IntegrationList, Usage, WorkspaceView } from "@/.borgo/api-types";
import { ConfirmButton, Icon, Meter } from "@/components/bits";
import { EmojiShelf } from "@/components/EmojiShelf";
import { Integrations } from "@/components/Integrations";
import { useFrame } from "@/components/Shell";
import { dateTime, fileSize, useHydrated, workspaceName } from "@/lib/format";
import { fields, frame, refusal } from "@/lib/server";

export const head = (_: unknown, context: HeadContext) => ({ title: `Settings · ${workspaceName(context)}` });

// the workspace as its keepers see it: what it holds, what it is called,
// how to take it away and how to close it
export async function loader(context: LoaderContext) {
  const { view } = await frame(context);
  const role = view.workspace.role;
  if (role !== "owner" && role !== "admin") return redirect(`/w/${context.params.slug}`);
  const where = { params: { workspace: context.params.slug } };
  const before = Number(new URL(context.request.url).searchParams.get("before")) || 0;
  const [usage, retention, record, integrations] = await Promise.all([
    context.api("GET /api/w/{workspace}/usage", where),
    context.api("GET /api/w/{workspace}/retention", where),
    context.api("GET /api/w/{workspace}/actions", before ? { ...where, query: { before } } : where),
    context.api("GET /api/w/{workspace}/integrations", where),
  ]);
  return { usage, retention: retention.days, actions: record.actions ?? [], moreActions: record.hasMore, integrations };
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
      case "retention":
        await api("PUT /api/w/{workspace}/retention", { params: { workspace }, body: { days: Number(field("days")) || 0 } });
        return { done: "retention" };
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
  retention: "decided that",
};

export default function WorkspaceSettings({
  usage,
  retention,
  actions,
  moreActions,
  integrations,
  actionData,
}: {
  integrations: IntegrationList;
  usage: Usage;
  retention: number;
  actions: Action[];
  moreActions: boolean;
  actionData?: Data;
}) {
  const { view } = useFrame();
  const local = useHydrated();
  const owner = view.workspace.role === "owner";
  const slug = view.workspace.slug;
  const wrong = (intent: string) => actionData?.intent === intent && actionData.error;
  const facts: [string, string][] = [
    ["people", usage.maxMembers > 0 ? `${usage.members} of ${usage.maxMembers}` : String(usage.members)],
    ["rooms", String(usage.rooms)],
    ["messages", String(usage.messages)],
    ["files", String(usage.files)],
  ];
  return (
    <>
      <main className="page">
        <h1>Workspace settings</h1>

        <dl className="ledger">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dd>{value}</dd>
              <dt>{label}</dt>
            </div>
          ))}
        </dl>
        <section className="panel">
          <h2>What it weighs</h2>
          {usage.storageMax > 0 ? (
            <>
              <Meter used={usage.storageBytes} max={usage.storageMax} label={`${fileSize(usage.storageBytes)} of ${fileSize(usage.storageMax)} used`} />
              <p>
                <strong>{fileSize(usage.storageBytes)}</strong> of files, of the {fileSize(usage.storageMax)} a workspace may keep on this
                server.
              </p>
              <p className="quiet">When it is full no more files are taken. Deleting a message deletes its files and makes room.</p>
            </>
          ) : (
            <p>
              <strong>{fileSize(usage.storageBytes)}</strong> of files. This server sets no limit.
            </p>
          )}
        </section>

        <EmojiShelf />

        <Integrations list={integrations} />

        <section className="panel">
          <h2>How long things are kept</h2>
          {owner ? (
            <form method="post" className="stack inline">
              <CsrfField />
              <input type="hidden" name="intent" value="retention" />
              <label className="field">
                <span>Messages are kept</span>
                <select name="days" defaultValue={retention} key={retention}>
                  <option value={0}>for good</option>
                  {[7, 30, 90, 180, 365, 730].map((d) => (
                    <option key={d} value={d}>
                      {d < 365 ? `${d} days` : d === 365 ? "a year" : "two years"}
                    </option>
                  ))}
                  {retention > 0 && ![7, 30, 90, 180, 365, 730].includes(retention) && <option value={retention}>{retention} days</option>}
                </select>
              </label>
              <ConfirmButton sure="yes: what is older goes now, with its files, and does not come back">Save</ConfirmButton>
            </form>
          ) : (
            <p>{retention > 0 ? `Messages are kept ${retention} days.` : "Everything is kept."} Its owner decides.</p>
          )}
          <p className="quiet">
            Past that time a message is deleted with its files, for everybody and for good. A pinned message stays: pinning is how something is said to
            matter past its day.
          </p>
          {actionData?.done === "retention" && <p role="status">Saved.</p>}
          {wrong("retention") && (
            <p className="error" role="alert">
              {actionData?.error}
            </p>
          )}
        </section>

        <section className="panel" id="record">
          <h2>What was done here</h2>
          <p className="quiet">Who was let in and shown out, which rooms opened and closed, what was changed: written when it happens, read by admins.</p>
          <ul className="record">
            {actions.map((a) => (
              <li key={a.id}>
                <time dateTime={a.at}>{dateTime(a.at, local)}</time>
                <span>
                  <strong>{a.actor}</strong> {DID[a.action] ?? a.action} {a.target}
                </span>
              </li>
            ))}
          </ul>
          {moreActions && (
            <p>
              <a className="button quiet" href={`/w/${slug}/settings?before=${actions[actions.length - 1].id}#record`}>
                Earlier
              </a>
            </p>
          )}
        </section>

        {owner && (
          <section className="panel">
            <h2>The name on the square</h2>
            <form method="post" className="stack inline">
              <CsrfField />
              <input type="hidden" name="intent" value="rename" />
              <label className="field">
                <span>Workspace name</span>
                <input name="name" defaultValue={view.workspace.name} maxLength={80} required />
              </label>
              <button type="submit" className="button">
                Rename
              </button>
            </form>
            <p className="quiet">Its address, /w/{slug}, stays as it is: links people saved keep working.</p>
            {wrong("rename") && (
              <p className="error" role="alert">
                {actionData?.error}
              </p>
            )}
            {actionData?.done === "rename" && (
              <p className="saved" role="status">
                <Icon name="check" size={16} /> Renamed.
              </p>
            )}
          </section>
        )}

        {owner && (
          <section className="panel">
            <h2>Take it with you</h2>
            <p>
              Every public room, and the private rooms you are in, with their messages and the names of their files, as one JSON
              file. Conversations face to face are not in it: they belong to the two people in them.
            </p>
            <a className="button small quiet-button" href={`/api/w/${slug}/export`} download>
              <Icon name="download" size={16} /> Download the export
            </a>
          </section>
        )}

        {owner && (
          <section className="panel danger-panel">
            <h2>Close the workspace</h2>
            <p>
              Every room, every message and every file in <strong>{view.workspace.name}</strong> is deleted
              {usage.members === 1 ? "" : ` for all ${usage.members} people in it`}. There is no undo: take the export first if anything here is worth
              keeping.
            </p>
            <details className="fold" open={Boolean(wrong("delete")) || undefined}>
              <summary>I want to close it</summary>
              <form method="post" className="stack">
                <CsrfField />
                <input type="hidden" name="intent" value="delete" />
                <label className={wrong("delete") ? "field bad" : "field"}>
                  <span>
                    Type its address, <code>{slug}</code>, to confirm
                  </span>
                  <input name="confirm" autoComplete="off" autoCapitalize="none" required />
                  {wrong("delete") && <small role="alert">{actionData?.error}</small>}
                </label>
                <button type="submit" className="button small danger-button">
                  Delete this workspace for good
                </button>
              </form>
            </details>
          </section>
        )}
      </main>
    </>
  );
}
