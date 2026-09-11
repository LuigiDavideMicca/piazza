import { ApiError, CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import type { Channel } from "@/.borgo/api-types";

export const head = { title: "Channels · piazza" };

export async function loader({ params, api }: LoaderContext) {
  try {
    const { channels } = await api("GET /api/w/{workspace}/channels", {
      params: { workspace: params.slug },
    });
    const { workspaces } = await api("GET /api/workspaces");
    const current = (workspaces ?? []).find((w) => w.slug === params.slug);
    return { channels: channels ?? [], workspace: current ?? null, slug: params.slug };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return redirect("/login");
    throw error;
  }
}

export async function action({ request, params, api }: ActionContext) {
  const form = await request.formData();
  const slug = String(form.get("slug") ?? "").trim();
  const kind = String(form.get("kind") ?? "public");
  try {
    await api("POST /api/w/{workspace}/channels", {
      params: { workspace: params.slug },
      body: { slug, name: slug, kind },
    });
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) {
      const detail = error.body as { error?: string } | undefined;
      return { error: detail?.error ?? "could not open the channel" };
    }
    throw error;
  }
  return redirect(`/w/${params.slug}`);
}

export default function WorkspaceHome({
  channels,
  workspace,
  slug,
  actionData,
}: {
  channels: Channel[];
  workspace: { name: string; role: string } | null;
  slug: string;
  actionData?: { error?: string };
}) {
  return (
    <main className="narrow">
      <h1>{workspace?.name ?? slug}</h1>
      {workspace && <p className={`role role-${workspace.role}`}>you are {workspace.role} here</p>}

      <ul className="channels">
        {channels.map((c) => (
          <li key={c.id}>
            <a href={`/w/${slug}/c/${c.id}`}>
              <span className="hash">{c.kind === "private" ? "🔒" : "#"}</span>
              {c.name}
            </a>
          </li>
        ))}
      </ul>

      <h2>Open a channel</h2>
      <form method="post" className="row">
        <CsrfField />
        <input name="slug" placeholder="address (e.g. design)" />
        <select name="kind" defaultValue="public">
          <option value="public">public</option>
          <option value="private">private (admins only)</option>
        </select>
        <button type="submit">Open</button>
      </form>
      {actionData?.error && <p className="error">{actionData.error}</p>}
      <p className="quiet">
        <a href="/app">All workspaces</a>
      </p>
    </main>
  );
}
