import { CsrfField, redirect, type ActionContext, type LoaderContext, type Session } from "borgo-framework";
import type { Invite, WorkspaceView } from "@/.borgo/api-types";
import { Tile } from "@/components/bits";
import { Shell } from "@/components/Shell";
import { ROLES, dateTime, useHydrated } from "@/lib/format";
import { fields, frame, refusal } from "@/lib/server";

export const head = (props: { view: WorkspaceView }) => ({ title: `People · ${props.view.workspace.name}` });

const rank = (role: string) => ROLES.length - ROLES.indexOf(role as (typeof ROLES)[number]);

export async function loader(context: LoaderContext) {
  const { view, me } = await frame(context);
  let invites: Invite[] = [];
  if (rank(view.workspace.role) >= rank("admin")) {
    invites = (await context.api("GET /api/w/{workspace}/invites", { params: { workspace: context.params.slug } })).invites ?? [];
  }
  return { view, me, invites, origin: new URL(context.request.url).origin };
}

export async function action(context: ActionContext) {
  const { api, params, session } = context;
  const field = await fields(context);
  const workspace = params.slug;
  const here = `/w/${workspace}/people`;
  try {
    switch (field("intent")) {
      case "dm": {
        const channel = await api("POST /api/w/{workspace}/dms", { params: { workspace }, body: { userId: Number(field("userId")) } });
        return redirect(`/w/${workspace}/c/${channel.id}`);
      }
      case "invite": {
        const role = field("role") as "admin" | "member" | "guest";
        const invite = await api("POST /api/w/{workspace}/invites", { params: { workspace }, body: { role } });
        return { fresh: invite.token };
      }
      case "rename":
        await api("PATCH /api/w/{workspace}", { params: { workspace }, body: { name: field("name") } });
        return redirect(here);
      case "revoke":
        await api("DELETE /api/w/{workspace}/invites/{token}", { params: { workspace, token: field("token") } });
        return redirect(here);
      case "role":
        await api("POST /api/w/{workspace}/members/role", {
          params: { workspace },
          body: { username: field("username"), role: field("role") as (typeof ROLES)[number] },
        });
        return redirect(here);
      case "remove": {
        const user = field("userId");
        await api("DELETE /api/w/{workspace}/members/{user}", { params: { workspace, user } });
        return redirect(Number(user) === session?.userId ? "/app" : here);
      }
    }
  } catch (error) {
    return refusal(error, "that did not work");
  }
  return { error: "unknown action" };
}

type Data = { error?: string; fresh?: string };

export default function People({
  view,
  me,
  invites,
  origin,
  actionData,
}: {
  view: WorkspaceView;
  me: Session;
  invites: Invite[];
  origin: string;
  actionData?: Data;
}) {
  const local = useHydrated();
  const mine = view.workspace.role;
  const admin = rank(mine) >= rank("admin");
  const owner = mine === "owner";
  const members = view.members ?? [];
  const online = new Set(view.online ?? []);
  // what this person may hand out: an admin stops below their own rank
  const grantable = ROLES.filter((r) => owner || rank(r) < rank("admin"));
  const link = (token: string) => `${origin}/invite/${token}`;

  return (
    <Shell view={view} me={me} active="people">
      <main className="page">
        <h1>People</h1>
        {actionData?.error && (
          <p className="error" role="alert">
            {actionData.error}
          </p>
        )}
        <ul className="roster">
          {members.map((m) => {
            const self = m.id === me.userId;
            const mayChange = admin && !self && (owner || rank(m.role) < rank("admin"));
            return (
              <li key={m.id}>
                <Tile id={m.id} name={m.displayName} src={m.avatar} online={self || online.has(m.id)} />
                <div className="who">
                  <strong>
                    {m.displayName}
                    {self && <span className="quiet"> (you)</span>}
                  </strong>
                  <span className="quiet">
                    @{m.username}
                    {(m.statusEmoji || m.statusText) && ` · ${m.statusEmoji} ${m.statusText}`}
                  </span>
                </div>
                {mayChange ? (
                  <form method="post" className="role-form">
                    <CsrfField />
                    <input type="hidden" name="intent" value="role" />
                    <input type="hidden" name="username" value={m.username} />
                    <select name="role" defaultValue={m.role} aria-label={`Role of ${m.displayName}`}>
                      {grantable.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    <button type="submit" className="ghost">
                      set
                    </button>
                  </form>
                ) : (
                  <span className={`role role-${m.role}`}>{m.role}</span>
                )}
                {(mayChange || self) && (
                  <form method="post">
                    <CsrfField />
                    <input type="hidden" name="intent" value="remove" />
                    <input type="hidden" name="userId" value={m.id} />
                    <button type="submit" className="ghost danger">
                      {self ? "leave" : "remove"}
                    </button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>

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
          </section>
        )}

        {admin && (
          <section className="panel">
            <h2>Invite somebody</h2>
            <p className="quiet">A link opens the door once, for a week. Send it however you like.</p>
            <form method="post" className="stack inline">
              <CsrfField />
              <input type="hidden" name="intent" value="invite" />
              <label className="field">
                <span>They join as</span>
                <select name="role" defaultValue="member">
                  {grantable
                    .filter((r) => r !== "owner")
                    .map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                </select>
              </label>
              <button type="submit" className="button">
                Write an invite
              </button>
            </form>
            {actionData?.fresh && (
              <p className="fresh-invite" role="status">
                <span>Copy this link and send it:</span>
                <input readOnly value={link(actionData.fresh)} onFocus={(e) => e.currentTarget.select()} aria-label="Invite link" />
              </p>
            )}
            {invites.length > 0 && (
              <ul className="invites">
                {invites.map((i) => (
                  <li key={i.token}>
                    <span className={`role role-${i.role}`}>{i.role}</span>
                    <input readOnly value={link(i.token)} onFocus={(e) => e.currentTarget.select()} aria-label="Invite link" />
                    <span className="quiet">
                      by {i.createdBy}, until {dateTime(i.expiresAt, local)}
                    </span>
                    <form method="post">
                      <CsrfField />
                      <input type="hidden" name="intent" value="revoke" />
                      <input type="hidden" name="token" value={i.token} />
                      <button type="submit" className="ghost danger">
                        revoke
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </main>
    </Shell>
  );
}
