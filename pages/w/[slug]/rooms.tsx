import { CsrfField, redirect, type ActionContext, type LoaderContext, type Session } from "borgo-framework";
import type { WorkspaceView } from "@/.borgo/api-types";
import { ChannelMark } from "@/components/bits";
import { Shell } from "@/components/Shell";
import { fields, frame, refusal } from "@/lib/server";

export const head = (props: { view: WorkspaceView }) => ({ title: `Rooms · ${props.view.workspace.name}` });

export const loader = (context: LoaderContext) => frame(context);

export async function action(context: ActionContext) {
  const { api, params } = context;
  const field = await fields(context);
  const values = { name: field("name"), topic: field("topic"), kind: field("kind") || "public" };
  // "Design review" is the name, "design-review" the address
  const slug = values.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  try {
    const channel = await api("POST /api/w/{workspace}/channels", {
      params: { workspace: params.slug },
      body: { slug, name: values.name, topic: values.topic, kind: values.kind },
    });
    return redirect(`/w/${params.slug}/c/${channel.id}`);
  } catch (error) {
    return { ...refusal(error, "could not open the room"), values };
  }
}

type Data = { error?: string; values?: { name: string; topic: string; kind: string } };

export default function Rooms({ view, me, actionData }: { view: WorkspaceView; me: Session; actionData?: Data }) {
  const slug = view.workspace.slug;
  const rooms = (view.channels ?? []).filter((c) => c.kind !== "dm");
  const role = view.workspace.role;
  return (
    <Shell view={view} me={me} active="rooms">
      <main className="page">
        <h1>Rooms</h1>
        {rooms.length === 0 ? (
          <p className="lead">No room is open to you yet. An admin can add you to one.</p>
        ) : (
          <ul className="room-list">
            {rooms.map((c) => (
              <li key={c.id} className={c.archived ? "archived" : undefined}>
                <a href={`/w/${slug}/c/${c.id}`}>
                  <span className="room-name">
                    <ChannelMark kind={c.kind} /> {c.name}
                  </span>
                  <span className="room-topic">{c.archived ? "archived" : c.topic || "no topic yet"}</span>
                  {c.unread > 0 && <span className="badge">{c.unread}</span>}
                </a>
              </li>
            ))}
          </ul>
        )}

        {role !== "guest" && (
          <section className="panel">
            <h2>Open a room</h2>
            <form method="post" className="stack">
              <CsrfField />
              <label className="field">
                <span>Name</span>
                <input name="name" placeholder="design review" defaultValue={actionData?.values?.name} maxLength={39} required />
              </label>
              <label className="field">
                <span>Topic</span>
                <input name="topic" placeholder="what gets talked about here" defaultValue={actionData?.values?.topic} maxLength={200} />
              </label>
              <fieldset className="choice">
                <legend>Who walks in</legend>
                <label>
                  <input type="radio" name="kind" value="public" defaultChecked={actionData?.values?.kind !== "private"} /> everyone in the
                  workspace
                </label>
                {(role === "owner" || role === "admin") && (
                  <label>
                    <input type="radio" name="kind" value="private" defaultChecked={actionData?.values?.kind === "private"} /> only the people
                    you add
                  </label>
                )}
              </fieldset>
              {actionData?.error && (
                <p className="error" role="alert">
                  {actionData.error}
                </p>
              )}
              <button type="submit" className="button">
                Open the room
              </button>
            </form>
          </section>
        )}
      </main>
    </Shell>
  );
}
