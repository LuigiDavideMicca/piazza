import { ApiError, CsrfField, redirect, type ActionContext, type LoaderContext, type Session } from "borgo-framework";
import type { Workspace } from "@/.borgo/api-types";
import { Icon } from "@/components/bits";
import { logout } from "@/components/Shell";
import { Plaza } from "@/components/Site";

export const head = { title: "Your workspaces · piazza" };

export async function loader({ api, session }: LoaderContext) {
  const { workspaces } = await api("GET /api/workspaces");
  return { workspaces: workspaces ?? [], me: session };
}

export async function action({ request, api }: ActionContext) {
  const form = await request.formData();
  const name = String(form.get("name") ?? "").trim();
  const slug = String(form.get("slug") ?? "").trim().toLowerCase();
  try {
    await api("POST /api/workspaces", { body: { slug, name: name || slug } });
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) {
      const detail = error.body as { error?: string; field?: string } | undefined;
      return { error: detail?.error ?? "could not create the workspace", field: detail?.field, values: { name, slug } };
    }
    throw error;
  }
  return redirect(`/w/${slug}`);
}

type Data = { error?: string; field?: string; values?: { name: string; slug: string } };

export default function AppHome({ workspaces, me, actionData }: { workspaces: Workspace[]; me: Session; actionData?: Data }) {
  return (
    <Plaza
      wide
      nav={
        <>
          <a href="/settings">You</a>
          <button type="button" className="ghost" onClick={logout}>
            log out
          </button>
        </>
      }
    >
      <h1>Buongiorno, {me.displayName}</h1>
      {workspaces.length > 0 ? (
        <ul className="squares">
          {workspaces.map((w) => (
            <li key={w.id}>
              <a href={`/w/${w.slug}`}>
                <strong>{w.name}</strong>
                <span className="address">/w/{w.slug}</span>
                <span className={`role role-${w.role}`}>{w.role}</span>
                <Icon name="arrow" />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="lead">You are not in a workspace yet. Open one below, or follow an invite link somebody sent you.</p>
      )}

      <h2>Open a new one</h2>
      <form method="post" className="stack inline">
        <CsrfField />
        <label className="field">
          <span>Name</span>
          <input name="name" placeholder="Acme" defaultValue={actionData?.values?.name} maxLength={80} required />
        </label>
        <label className={actionData?.field === "slug" ? "field bad" : "field"}>
          <span>Address</span>
          <input name="slug" placeholder="acme" defaultValue={actionData?.values?.slug} pattern="[a-zA-Z0-9][a-zA-Z0-9\-]{1,38}" required />
        </label>
        <button type="submit" className="button">
          Open
        </button>
      </form>
      {actionData?.error && (
        <p className="error" role="alert">
          {actionData.error}
        </p>
      )}
    </Plaza>
  );
}
