import { ApiError, CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import type { Workspace } from "@/.borgo/api-types";

export const head = { title: "Your workspaces · piazza" };

// the guard is the loader: there is no middleware to hang it on, so every
// protected page repeats this shape
export async function loader({ api }: LoaderContext) {
  try {
    const [{ workspaces }, me] = await Promise.all([
      api("GET /api/workspaces"),
      api("GET /api/me"),
    ]);
    return { workspaces, me };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return redirect("/login");
    throw error;
  }
}

export async function action({ request, api }: ActionContext) {
  const form = await request.formData();
  const slug = String(form.get("slug") ?? "").trim();
  const name = String(form.get("name") ?? "").trim() || slug;
  try {
    await api("POST /api/workspaces", { body: { slug, name } });
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) {
      const detail = error.body as { error?: string } | undefined;
      return { error: detail?.error ?? "could not create the workspace" };
    }
    throw error;
  }
  return redirect(`/w/${slug}`);
}

export default function AppHome({
  workspaces,
  me,
  actionData,
}: {
  workspaces: Workspace[];
  me: { displayName: string };
  actionData?: { error?: string };
}) {
  return (
    <main className="narrow">
      <h1>Hello, {me.displayName}</h1>
      {workspaces.length > 0 ? (
        <ul className="cards">
          {workspaces.map((w) => (
            <li key={w.id}>
              <a href={`/w/${w.slug}`}>
                <strong>{w.name}</strong>
                <span className={`role role-${w.role}`}>{w.role}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="quiet">You are not in a workspace yet. Open one below.</p>
      )}

      <h2>Open another</h2>
      <form method="post" className="row">
        <CsrfField />
        <input name="slug" placeholder="address (e.g. acme)" />
        <input name="name" placeholder="Name" />
        <button type="submit">Open</button>
      </form>
      {actionData?.error && <p className="error">{actionData.error}</p>}
    </main>
  );
}
