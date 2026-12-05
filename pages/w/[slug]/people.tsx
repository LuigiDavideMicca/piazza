import { CsrfField, redirect, type ActionContext, type HeadContext, type LoaderContext, type Session } from "borgo-framework";
import type { Invite, WorkspaceView } from "@/.borgo/api-types";
import { ConfirmButton, CopyField, Icon, Tile } from "@/components/bits";
import { useFrame } from "@/components/Shell";
import { ROLES, dateTime, useHydrated, workspaceName } from "@/lib/format";
import { fields, frame, instanceOf, refusal } from "@/lib/server";

export const head = (_: unknown, context: HeadContext) => ({ title: `People · ${workspaceName(context)}` });

const rank = (role: string) => ROLES.length - ROLES.indexOf(role as (typeof ROLES)[number]);

export async function loader(context: LoaderContext) {
  const { view } = await frame(context);
  let invites: Invite[] = [];
  let mail = false;
  if (rank(view.workspace.role) >= rank("admin")) {
    const [list, instance] = await Promise.all([
      context.api("GET /api/w/{workspace}/invites", { params: { workspace: context.params.slug } }),
      instanceOf(context),
    ]);
    invites = list.invites ?? [];
    mail = instance.mail;
  }
  return { invites, mail, origin: new URL(context.request.url).origin };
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
      case "group": {
        const userIds = field.all("userIds").map(Number).filter(Boolean);
        if (userIds.length < 2) return { error: "pick at least two people: with one, write to them from their row" };
        const channel = await api("POST /api/w/{workspace}/dms", { params: { workspace }, body: { userId: 0, userIds } });
        return redirect(`/w/${workspace}/c/${channel.id}`);
      }
      case "team":
        await api("POST /api/w/{workspace}/groups", {
          params: { workspace },
          body: { handle: field("handle"), name: field("name"), userIds: field.all("userIds").map(Number).filter(Boolean) },
        });
        return redirect(here);
      case "team-people":
        await api("PUT /api/w/{workspace}/groups/{id}", {
          params: { workspace, id: field("id") },
          body: { handle: "", name: field("name"), userIds: field.all("userIds").map(Number).filter(Boolean) },
        });
        return redirect(here);
      case "team-remove":
        await api("DELETE /api/w/{workspace}/groups/{id}", { params: { workspace, id: field("id") } });
        return redirect(here);
      case "invite": {
        const role = field("role") as "admin" | "member" | "guest";
        const invite = await api("POST /api/w/{workspace}/invites", { params: { workspace }, body: { role, email: field("email") } });
        return { fresh: invite.token, sentTo: invite.sent ? invite.email : "" };
      }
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

type Data = { error?: string; field?: string; fresh?: string; sentTo?: string };

export default function People({
  invites,
  mail,
  origin,
  actionData,
}: {
  invites: Invite[];
  mail: boolean;
  origin: string;
  actionData?: Data;
}) {
  const local = useHydrated();
  const { view, me } = useFrame();
  const mine = view.workspace.role;
  const admin = rank(mine) >= rank("admin");
  const owner = mine === "owner";
  const members = view.members ?? [];
  const online = new Set(view.online ?? []);
  // what this person may hand out: an admin stops below their own rank
  const grantable = ROLES.filter((r) => owner || rank(r) < rank("admin"));
  const link = (token: string) => `${origin}/invite/${token}`;

  return (
    <>
      <main className="page">
        <h1>People</h1>
        {actionData?.error && (
          <p className="error" role="alert">
            {actionData.error}
          </p>
        )}
        {members.length > 2 && mine !== "guest" && (
          <details className="together">
            <summary>Write to several people at once</summary>
            <form method="post">
              <CsrfField />
              <input type="hidden" name="intent" value="group" />
              <fieldset>
                <legend>A conversation between you and up to eight others. The same people always find the same one.</legend>
                {members
                  .filter((m) => m.id !== me.userId)
                  .map((m) => (
                    <label key={m.id} className="tick">
                      <input type="checkbox" name="userIds" value={m.id} /> {m.displayName} <span className="quiet">@{m.username}</span>
                    </label>
                  ))}
              </fieldset>
              <button type="submit">Open the conversation</button>
            </form>
          </details>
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
                    <ConfirmButton sure={self ? "yes, leave the workspace" : `yes, remove ${m.displayName}`}>{self ? "leave" : "remove"}</ConfirmButton>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
        {((view.groups ?? []).length > 0 || admin) && (
          <section className="panel teams">
            <h2>Groups</h2>
            <p className="quiet">A name for several people: <code>@handle</code> in a message names each of them who reads that room.</p>
            <ul className="teams-list">
              {(view.groups ?? []).map((g) => {
                const inside = new Set(g.userIds ?? []);
                return (
                  <li key={g.id}>
                    <details>
                      <summary>
                        <strong>@{g.handle}</strong> · {g.name} <span className="quiet">({inside.size})</span>
                      </summary>
                      {admin ? (
                        <form method="post" className="stack">
                          <CsrfField />
                          <input type="hidden" name="intent" value="team-people" />
                          <input type="hidden" name="id" value={g.id} />
                          <label className="field">
                            <span>Name</span>
                            <input name="name" defaultValue={g.name} maxLength={60} required />
                          </label>
                          <fieldset>
                            <legend>Who is in it</legend>
                            {members.map((m) => (
                              <label key={m.id} className="tick">
                                <input type="checkbox" name="userIds" value={m.id} defaultChecked={inside.has(m.id)} /> {m.displayName}
                              </label>
                            ))}
                          </fieldset>
                          <button type="submit" className="button small">
                            Save
                          </button>
                        </form>
                      ) : (
                        <p>
                          {members
                            .filter((m) => inside.has(m.id))
                            .map((m) => m.displayName)
                            .join(", ") || "nobody yet"}
                        </p>
                      )}
                      {admin && (
                        <form method="post">
                          <CsrfField />
                          <input type="hidden" name="intent" value="team-remove" />
                          <input type="hidden" name="id" value={g.id} />
                          <ConfirmButton sure={`yes, remove @${g.handle}`}>remove this group</ConfirmButton>
                        </form>
                      )}
                    </details>
                  </li>
                );
              })}
            </ul>
            {admin && (
              <details className="together">
                <summary>Make a group</summary>
                <form method="post" className="stack">
                  <CsrfField />
                  <input type="hidden" name="intent" value="team" />
                  <label className="field">
                    <span>Handle, as it is typed after @</span>
                    <input name="handle" placeholder="strings" maxLength={31} pattern="[a-z0-9][a-z0-9._-]{1,30}" required />
                  </label>
                  <label className="field">
                    <span>Name</span>
                    <input name="name" placeholder="The strings" maxLength={60} required />
                  </label>
                  <fieldset>
                    <legend>Who is in it</legend>
                    {members.map((m) => (
                      <label key={m.id} className="tick">
                        <input type="checkbox" name="userIds" value={m.id} /> {m.displayName}
                      </label>
                    ))}
                  </fieldset>
                  <button type="submit" className="button small">
                    Make the group
                  </button>
                </form>
              </details>
            )}
          </section>
        )}
        <details className="legend">
          <summary>What each role may do</summary>
          <dl>
            <dt>
              <span className="role role-owner">owner</span>
            </dt>
            <dd>Does everything an admin does, and also names owners and admins, changes or removes them, invites admins, renames, exports and closes the workspace.</dd>
            <dt>
              <span className="role role-admin">admin</span>
            </dt>
            <dd>Invites members and guests, changes their roles and removes them, opens private rooms, adds people to rooms and removes them, archives rooms, deletes any message in a room.</dd>
            <dt>
              <span className="role">member</span>
            </dt>
            <dd>Reads and writes in every public room, opens public rooms, pins messages, talks to anybody face to face.</dd>
            <dt>
              <span className="role role-guest">guest</span>
            </dt>
            <dd>Sees only the rooms they were added to, and the people in them. Does not open rooms or conversations.</dd>
          </dl>
        </details>

        {admin && (
          <section className="panel">
            <h2>Invite somebody</h2>
            <p className="quiet">
              A link opens the door once, for a week. {mail ? "Write an address and it is sent there; leave it empty and send the link yourself." : "Send it however you like."}
            </p>
            <form method="post" className="stack inline">
              <CsrfField />
              <input type="hidden" name="intent" value="invite" />
              {mail && (
                <label className={actionData?.field === "email" ? "field bad grow" : "field grow"}>
                  <span>Their email (optional)</span>
                  <input name="email" type="email" placeholder="ada@example.com" maxLength={254} />
                </label>
              )}
              <label className="field narrow">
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
                {mail ? "Invite" : "Write an invite"}
              </button>
            </form>
            {actionData?.fresh && (
              <div className="fresh-invite" role="status">
                <span>
                  {actionData.sentTo ? (
                    <>
                      <Icon name="check" size={16} /> Sent to {actionData.sentTo}. The same link, if you want to pass it on yourself:
                    </>
                  ) : (
                    "Copy this link and send it:"
                  )}
                </span>
                <CopyField value={link(actionData.fresh)} label="Invite link" />
              </div>
            )}
            {invites.length > 0 && (
              <>
                <h3>Waiting to be used</h3>
                <ul className="invites">
                  {invites.map((i) => (
                    <li key={i.token}>
                      <span className={`role role-${i.role}`}>{i.role}</span>
                      <CopyField value={link(i.token)} label="Invite link" />
                      <span className="quiet">
                        {i.email ? `for ${i.email}, ` : ""}by {i.createdBy}, until {dateTime(i.expiresAt, local)}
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
              </>
            )}
          </section>
        )}
      </main>
    </>
  );
}
