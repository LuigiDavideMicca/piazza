import { CsrfField, redirect, type ActionContext, type HeadContext, type Session } from "borgo-framework";
import type { WorkspaceView } from "@/.borgo/api-types";
import { ChannelMark } from "@/components/bits";
import { useFrame } from "@/components/Shell";
import { workspaceName } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { fields, refusal } from "@/lib/server";

export const head = (_: unknown, context: HeadContext) => ({ title: `Rooms · ${workspaceName(context)}` });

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

export default function Rooms({ actionData }: { actionData?: Data }) {
  const t = useT();
  const { view } = useFrame();
  const slug = view.workspace.slug;
  const rooms = (view.channels ?? []).filter((c) => c.kind !== "dm");
  const role = view.workspace.role;
  return (
    <>
      <main className="page">
        <h1>{t("Rooms")}</h1>
        {rooms.length === 0 ? (
          <p className="lead">{t("No room is open to you yet. An admin can add you to one.")}</p>
        ) : (
          <ul className="room-list">
            {rooms.map((c) => (
              <li key={c.id} className={c.archived ? "archived" : undefined}>
                <a href={`/w/${slug}/c/${c.id}`}>
                  <span className="room-name">
                    <ChannelMark kind={c.kind} /> {c.name}
                  </span>
                  <span className="room-topic">{c.archived ? t("archived") : c.topic || t("no topic yet")}</span>
                  {c.unread > 0 && <span className="badge">{c.unread}</span>}
                </a>
              </li>
            ))}
          </ul>
        )}

        {role !== "guest" && (
          <section className="panel">
            <h2>{t("Open a room")}</h2>
            <form method="post" className="stack">
              <CsrfField />
              <label className="field">
                <span>{t("Name")}</span>
                <input name="name" placeholder={t("design review")} defaultValue={actionData?.values?.name} maxLength={39} required />
              </label>
              <label className="field">
                <span>{t("Topic")}</span>
                <input name="topic" placeholder={t("what gets talked about here")} defaultValue={actionData?.values?.topic} maxLength={200} />
              </label>
              <fieldset className="choice">
                <legend>{t("Who walks in")}</legend>
                <label>
                  <input type="radio" name="kind" value="public" defaultChecked={actionData?.values?.kind !== "private"} /> {t("everyone in the workspace")}
                </label>
                {(role === "owner" || role === "admin") && (
                  <label>
                    <input type="radio" name="kind" value="private" defaultChecked={actionData?.values?.kind === "private"} /> {t("only the people you add")}
                  </label>
                )}
              </fieldset>
              {actionData?.error && (
                <p className="error" role="alert">
                  {t(actionData.error)}
                </p>
              )}
              <button type="submit" className="button">
                {t("Open the room")}
              </button>
            </form>
          </section>
        )}
      </main>
    </>
  );
}
