import { CsrfField, redirect, type ActionContext, type LoaderContext, type Session, href } from "borgo-framework";
import type { Channel, WorkspaceView } from "@/.borgo/api-types";
import { ChannelMark } from "@/components/bits";
import { useFrame } from "@/components/Shell";
import { titled } from "@/lib/head";
import { refused, useT } from "@/lib/i18n";
import { fields, refusal } from "@/lib/server";

export const head = titled(({ t }) => t("Rooms"), { in: "workspace" });

// the rooms on this person's list come with the frame; the public rooms
// they read and are not in are asked for here, where they are found again
export async function loader({ api, params }: LoaderContext) {
  const list = await api("GET /api/w/{workspace}/rooms/left", { params: { workspace: params.slug } });
  return { elsewhere: list.channels ?? [] };
}

export async function action(context: ActionContext) {
  const { api, params } = context;
  const field = await fields(context);
  if (field("intent") === "join") {
    const channel = field("channel");
    try {
      await api("POST /api/w/{workspace}/channels/{channel}/join", { params: { workspace: params.slug, channel } });
      return redirect(`/w/${params.slug}/c/${channel}`);
    } catch (error) {
      return { ...refusal(error, "could not join the room"), values: undefined };
    }
  }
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

export default function Rooms({ elsewhere, actionData }: { elsewhere: Channel[]; actionData?: Data }) {
  const t = useT();
  const { view } = useFrame();
  const slug = view.workspace.slug;
  const rooms = (view.channels ?? []).filter((c) => c.kind !== "dm");
  const role = view.workspace.role;
  const can = view.can;
  const admin = role === "owner" || role === "admin";
  const starts = [...rooms, ...elsewhere].filter((c) => c.kind === "public" && c.default && !c.archived);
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
                <a href={href("/w/[slug]/c/[channel]", { slug, channel: c.id })}>
                  <span className="room-name">
                    <ChannelMark kind={c.kind} /> {c.name}
                    {c.default && !c.archived && <span className="role role-guest">{t("newcomers start here")}</span>}
                  </span>
                  <span className="room-topic">{c.archived ? t("archived") : c.topic || t("no topic yet")}</span>
                  {c.unread > 0 && <span className="badge">{c.unread > 99 ? "99+" : c.unread}</span>}
                </a>
              </li>
            ))}
          </ul>
        )}

        {elsewhere.length > 0 && (
          <section className="panel" id="elsewhere">
            <h2>{t("Rooms you are not in")}</h2>
            <p className="quiet">
              {t("Public rooms you left, or did not start in. Every member can read a public room; joining one puts it on your list, with its unread counts and its ringing.")}
            </p>
            <ul className="room-list">
              {elsewhere.map((c) => (
                <li key={c.id} className={c.archived ? "archived outside" : "outside"}>
                  <a href={href("/w/[slug]/c/[channel]", { slug, channel: c.id })}>
                    <span className="room-name">
                      <ChannelMark kind={c.kind} /> {c.name}
                      {c.default && !c.archived && <span className="role role-guest">{t("newcomers start here")}</span>}
                    </span>
                    <span className="room-topic">{c.archived ? t("archived") : c.topic || t("no topic yet")}</span>
                  </a>
                  <form method="post">
                    <CsrfField />
                    <input type="hidden" name="intent" value="join" />
                    <input type="hidden" name="channel" value={c.id} />
                    <button type="submit" className="button small" aria-label={t("Join {room}", { room: c.name })}>
                      {t("Join")}
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          </section>
        )}

        {admin && (
          <p className="quiet" id="starts">
            {starts.length === 0
              ? t("No room is marked for newcomers: whoever joins the workspace starts in every public room. Mark one from its settings, and newcomers start in general and the marked rooms only.")
              : t("Newcomers start in general and in: {rooms}. They find the other public rooms here.", { rooms: starts.map((c) => c.name).join(", ") })}
          </p>
        )}

        {role !== "guest" && !can.openPublicRoom && !can.openPrivateRoom && (
          <section className="panel">
            <h2>{t("Open a room")}</h2>
            <p className="quiet">{t("In this workspace rooms are opened by its admins. Ask one of them for the room you need.")}</p>
            <button type="button" className="button" disabled>
              {t("Open the room")}
            </button>
          </section>
        )}
        {(can.openPublicRoom || can.openPrivateRoom) && (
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
                {can.openPublicRoom && (
                  <label>
                    <input type="radio" name="kind" value="public" defaultChecked={actionData?.values?.kind !== "private"} /> {t("everyone in the workspace")}
                  </label>
                )}
                {can.openPrivateRoom && (
                  <label>
                    <input type="radio" name="kind" value="private" defaultChecked={actionData?.values?.kind === "private" || !can.openPublicRoom} /> {t("only the people you add")}
                  </label>
                )}
              </fieldset>
              {actionData?.error && (
                <p className="error" role="alert">
                  {refused(t, actionData.error)}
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
