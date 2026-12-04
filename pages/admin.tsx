import type { ReactNode } from "react";
import { ApiError, CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import type { AdminOverview, AdminUser, AdminWorkspace } from "@/.borgo/api-types";
import { ConfirmButton, CopyField, Icon } from "@/components/bits";
import { logout } from "@/components/Shell";
import { Plaza } from "@/components/Site";
import { dateTime, fileSize, useHydrated } from "@/lib/format";
import { fields, refusal } from "@/lib/server";

export const head = { title: "Admin · piazza" };

// The instance's own page: who is here, what it weighs, and what to do
// about an account or a workspace that should not be. The api answers 404
// to whoever is not an instance admin, and so does this page.
export async function loader({ api, request, session }: LoaderContext) {
  const url = new URL(request.url);
  const tab = url.searchParams.get("tab") === "workspaces" ? "workspaces" : "people";
  const q = (url.searchParams.get("q") ?? "").trim();
  try {
    const [overview, people, places] = await Promise.all([
      api("GET /api/admin/overview"),
      tab === "people" ? api("GET /api/admin/users", { query: { q } }) : null,
      tab === "workspaces" ? api("GET /api/admin/workspaces", { query: { q } }) : null,
    ]);
    return {
      overview,
      tab,
      q,
      users: people?.users ?? [],
      workspaces: places?.workspaces ?? [],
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
      case "delete-user":
        await api("DELETE /api/admin/users/{user}", { params: { user } });
        return { done: "Account deleted." };
      case "delete-workspace":
        await api("DELETE /api/admin/workspaces/{id}", { params: { id: field("workspace") } });
        return { done: "Workspace deleted, with its rooms and files." };
    }
  } catch (error) {
    return refusal(error, "that did not work");
  }
  return { error: "unknown action" };
}

type Data = { error?: string; done?: string; link?: string; linkFor?: string };

type Props = {
  overview: AdminOverview;
  tab: "people" | "workspaces";
  q: string;
  users: AdminUser[];
  workspaces: AdminWorkspace[];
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

export default function Admin({ overview, tab, q, users, workspaces, total, origin, meId, actionData }: Props) {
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
          <a href="/app">Workspaces</a>
          <a href="/settings">You</a>
          <button type="button" className="ghost" onClick={logout}>
            log out
          </button>
        </>
      }
    >
      <p className="eyebrow">
        <Icon name="shield" size={14} /> this instance · piazza {overview.version}
      </p>
      <h1>Admin</h1>
      <dl className="ledger">
        {ledger.map(([label, value]) => (
          <div key={label}>
            <dd>{value}</dd>
            <dt>{label}</dt>
          </div>
        ))}
      </dl>
      <ul className="facts">
        <li>
          Accounts: <strong>{overview.signups === "open" ? "anybody may create one" : overview.signups === "invite" ? "by invite link only" : "closed"}</strong>
        </li>
        <li>
          Mail: <strong>{overview.mail ? "on" : "off - resets are handed over as links, from this page"}</strong>
        </li>
        <li>
          Attempt limits: <strong>{overview.rateLimits ? "on" : "off - switch RATE_LIMITS back on before anybody else can reach this server"}</strong>
        </li>
        {overview.suspended > 0 && (
          <li>
            Suspended accounts: <strong>{overview.suspended}</strong>
          </li>
        )}
      </ul>

      {actionData?.error && (
        <p className="error" role="alert">
          {actionData.error}
        </p>
      )}
      {actionData?.done && (
        <p className="saved" role="status">
          <Icon name="check" size={16} /> {actionData.done}
        </p>
      )}
      {actionData?.link && (
        <div className="notice" role="status">
          <div>
            <strong>A reset link for @{actionData.linkFor}.</strong> Hand it over yourself: it works once, for a day, and whoever
            holds it sets the password.
            <CopyField value={`${origin}${actionData.link}`} label="Reset link" />
          </div>
        </div>
      )}

      <nav className="tabs" aria-label="What to look at">
        <a href="/admin" className={tab === "people" ? "on" : undefined} aria-current={tab === "people" ? "page" : undefined}>
          People
        </a>
        <a href="/admin?tab=workspaces" className={tab === "workspaces" ? "on" : undefined} aria-current={tab === "workspaces" ? "page" : undefined}>
          Workspaces
        </a>
      </nav>
      <form method="get" className="stack inline">
        {tab === "workspaces" && <input type="hidden" name="tab" value="workspaces" />}
        <label className="field grow">
          <span>{tab === "people" ? "A name, a username or an address" : "A name or an address"}</span>
          <input name="q" type="search" defaultValue={q} />
        </label>
        <button type="submit" className="button">
          Find
        </button>
      </form>
      <p className="quiet">
        {shown === 0 ? "Nothing by that name." : shown < total ? `The latest ${shown} of ${total}. Search to find the rest.` : `${total} in all.`}
      </p>

      {tab === "people" ? (
        <ul className="admin-list">
          {users.map((u) => (
            <li key={u.id} className={u.suspended ? "off" : undefined}>
              <div className="admin-who">
                <strong>{u.displayName}</strong> <span className="quiet">@{u.username}{u.id === meId && " (you)"}</span>
                {u.admin && <span className="role role-owner">admin</span>}
                {u.suspended && <span className="role role-guest">suspended</span>}
                <br />
                <span className="quiet">
                  {u.email}
                  {overview.mail && !u.emailVerified && " (not confirmed)"} · since {dateTime(u.createdAt, local)} · {u.workspaces}{" "}
                  workspace{u.workspaces === 1 ? "" : "s"} · {u.messages} message{u.messages === 1 ? "" : "s"}
                </span>
              </div>
              <div className="admin-acts" hidden={u.id === meId}>
                <Act intent="reset" user={u.id} username={u.username}>
                  <button type="submit" className="ghost">
                    <Icon name="link" size={15} /> reset link
                  </button>
                </Act>
                <Act intent="grant" user={u.id} admin={u.admin ? "no" : "yes"}>
                  <ConfirmButton className="ghost" sure={u.admin ? "yes, remove admin" : "yes, make admin"}>
                    {u.admin ? "remove admin" : "make admin"}
                  </ConfirmButton>
                </Act>
                <Act intent="suspend" user={u.id} suspended={u.suspended ? "no" : "yes"}>
                  {u.suspended ? (
                    <button type="submit" className="ghost">
                      let back in
                    </button>
                  ) : (
                    <ConfirmButton sure="yes, suspend">suspend</ConfirmButton>
                  )}
                </Act>
                <Act intent="delete-user" user={u.id}>
                  <ConfirmButton sure="yes, delete the account">delete</ConfirmButton>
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
                  owned by {w.owners ? w.owners.split(", ").map((o) => `@${o}`).join(", ") : "nobody"} · {w.members} people · {w.messages}{" "}
                  message{w.messages === 1 ? "" : "s"} · {fileSize(w.storageBytes)} of files ·{" "}
                  {w.lastMessage ? `last word ${dateTime(w.lastMessage, local)}` : "silent so far"}
                </span>
              </div>
              <div className="admin-acts">
                <Act intent="delete-workspace" workspace={w.id}>
                  <ConfirmButton sure="yes, delete it and its files">delete</ConfirmButton>
                </Act>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Plaza>
  );
}
