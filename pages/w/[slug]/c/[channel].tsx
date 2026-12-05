import { ApiError, CsrfField, redirect, type ActionContext, type HeadContext, type LoaderContext, type Session } from "borgo-framework";
import type { ChannelDetail, Message, WorkspaceView } from "@/.borgo/api-types";
import { ChannelMark, ConfirmButton, Icon, Tile } from "@/components/bits";
import { Room } from "@/components/Room";
import { useFrame } from "@/components/Shell";
import { workspaceName } from "@/lib/format";
import { fields, refusal } from "@/lib/server";

type Props = { detail: ChannelDetail; messages: Message[]; hasMore: boolean; saved: number[] };

export const head = ({ detail }: Props, context: HeadContext) => ({
  title: `${detail.channel.kind === "dm" ? detail.channel.peerName : `#${detail.channel.name}`} · ${workspaceName(context)}`,
});

export async function loader(context: LoaderContext) {
  const { api, params } = context;
  const where = { workspace: params.slug, channel: params.channel };
  try {
    const [detail, page] = await Promise.all([
      api("GET /api/w/{workspace}/channels/{channel}", { params: where }),
      api("GET /api/w/{workspace}/channels/{channel}/messages", { params: where }),
    ]);
    return { detail, messages: page.messages ?? [], hasMore: page.hasMore, saved: page.saved ?? [] };
  } catch (error) {
    // a room that closed, or never was one of theirs
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) return redirect(`/w/${params.slug}/rooms`);
    throw error;
  }
}

export async function action(context: ActionContext) {
  const { api, params, session } = context;
  const field = await fields(context);
  const where = { workspace: params.slug, channel: params.channel };
  const here = `/w/${params.slug}/c/${params.channel}`;
  try {
    switch (field("intent")) {
      case "describe":
        await api("PATCH /api/w/{workspace}/channels/{channel}", { params: where, body: { name: field("name"), topic: field("topic") } });
        return redirect(here);
      case "archive":
        await api("PATCH /api/w/{workspace}/channels/{channel}", { params: where, body: { archived: field("archived") === "yes" } });
        return redirect(here);
      case "delete":
        await api("DELETE /api/w/{workspace}/channels/{channel}", { params: where });
        return redirect(`/w/${params.slug}/rooms`);
      case "mute":
        await api("POST /api/w/{workspace}/channels/{channel}/mute", { params: where, body: { muted: field("muted") === "yes" } });
        return redirect(here);
      case "add":
        await api("POST /api/w/{workspace}/channels/{channel}/members", { params: where, body: { userId: Number(field("userId")) } });
        return redirect(here);
      case "remove": {
        const user = field("userId");
        await api("DELETE /api/w/{workspace}/channels/{channel}/members/{user}", { params: { ...where, user } });
        return redirect(Number(user) === session?.userId ? `/w/${params.slug}/rooms` : here);
      }
    }
  } catch (error) {
    return refusal(error, "that did not work");
  }
  return { error: "unknown action" };
}

function Hidden({ intent, ...more }: { intent: string } & Record<string, string | number>) {
  return (
    <>
      <CsrfField />
      <input type="hidden" name="intent" value={intent} />
      {Object.entries(more).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
    </>
  );
}

export default function ChannelPage({ detail, messages, hasMore, saved, actionData }: Props & { actionData?: { error?: string } }) {
  const { view, me } = useFrame();
  const { channel, canManage } = detail;
  const inside = detail.members ?? [];
  const everyone = view.members ?? [];
  const online = new Set(view.online ?? []);
  // a public room is read by every member; any other only by who is in it
  const readers = channel.kind === "public" ? everyone.filter((p) => p.role !== "guest" || inside.some((m) => m.id === p.id)) : inside;
  const addable = everyone.filter((p) => !inside.some((m) => m.id === p.id) && (channel.kind !== "public" || p.role === "guest"));
  const amInside = inside.some((m) => m.id === me.userId);
  const unread = (view.channels ?? []).find((c) => c.id === channel.id)?.unread ?? 0;
  const hasDoor = channel.kind !== "dm" && (canManage || (amInside && channel.kind === "private") || view.workspace.role === "guest");
  const title = channel.kind === "dm" ? channel.peerName : channel.name;
  // somebody alone in a workspace they can invite into is told how
  const alone = everyone.length < 2 && (view.workspace.role === "owner" || view.workspace.role === "admin");

  return (
    <>
      <main className="room">
        <header className="room-head">
          <div className="room-title">
            {channel.kind === "dm" ? <Tile id={channel.peerId} name={channel.peerName} src={channel.peerAvatar} online={online.has(channel.peerId)} /> : <ChannelMark kind={channel.kind} />}
            <h1>{channel.kind === "dm" ? channel.peerName : channel.name}</h1>
            {channel.archived && <span className="role role-guest">archived</span>}
          </div>
          <p className="room-topic">
            {channel.kind === "dm" ? "face to face" : channel.topic || (canManage ? "no topic yet: give it one from the door" : "")}
            {channel.kind === "private" && ` · ${inside.length} inside`}
            {channel.kind === "public" && ` · ${readers.length} ${readers.length === 1 ? "reader" : "readers"}`}
          </p>
          <form method="post" className="mute-form">
            <Hidden intent="mute" muted={channel.muted ? "no" : "yes"} />
            <button
              type="submit"
              className={channel.muted ? "ghost muted" : "ghost"}
              aria-pressed={channel.muted}
              aria-label={channel.muted ? `Unmute ${title}` : `Mute ${title}`}
              title={channel.muted ? "Muted: it counts what is said and rings only for a mention. Click to unmute" : "Mute: stop the bell for this room"}
            >
              <Icon name={channel.muted ? "mute" : "bell"} />
            </button>
          </form>
          {hasDoor && (
            <details className="door" key={channel.id}>
              <summary aria-label="Room settings">
                <Icon name="gear" />
              </summary>
              <div className="door-panel">
                {actionData?.error && (
                  <p className="error" role="alert">
                    {actionData.error}
                  </p>
                )}
                {canManage && (
                  <form method="post" className="stack">
                    <Hidden intent="describe" />
                    <label className="field">
                      <span>Name</span>
                      <input name="name" defaultValue={channel.name} maxLength={80} required />
                    </label>
                    <label className="field">
                      <span>Topic</span>
                      <input name="topic" defaultValue={channel.topic} maxLength={200} />
                    </label>
                    <button type="submit" className="button small">
                      Save
                    </button>
                  </form>
                )}
                {(channel.kind === "private" || inside.length > 0) && (
                  <>
                    <h2>{channel.kind === "private" ? "Inside" : "Added by name"}</h2>
                    <ul className="inside">
                      {inside.map((p) => (
                        <li key={p.id}>
                          <Tile id={p.id} name={p.displayName} src={p.avatar} size="sm" />
                          <span className="row-name">{p.displayName}</span>
                          {(canManage || p.id === me.userId) && (channel.kind === "private" || p.role === "guest") && (
                            <form method="post">
                              <Hidden intent="remove" userId={p.id} />
                              <ConfirmButton sure={p.id === me.userId ? "yes, leave" : "yes, remove"}>{p.id === me.userId ? "leave" : "remove"}</ConfirmButton>
                            </form>
                          )}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {canManage && addable.length > 0 && (
                  <form method="post" className="stack inline">
                    <Hidden intent="add" />
                    <label className="field grow">
                      <span>{channel.kind === "public" ? "Let a guest in" : "Let somebody in"}</span>
                      <select name="userId" required defaultValue="">
                        <option value="" disabled>
                          choose…
                        </option>
                        {addable.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.displayName} ({p.role})
                          </option>
                        ))}
                      </select>
                    </label>
                    <button type="submit" className="button small">
                      Add
                    </button>
                  </form>
                )}
                {canManage && (
                  <form method="post">
                    <Hidden intent="archive" archived={channel.archived ? "no" : "yes"} />
                    {channel.archived ? (
                      <button type="submit" className="ghost">
                        <Icon name="archive" size={16} /> reopen this room
                      </button>
                    ) : (
                      <ConfirmButton sure="yes, archive it: it can be read, and nothing more is said in it">
                        <Icon name="archive" size={16} /> archive this room
                      </ConfirmButton>
                    )}
                  </form>
                )}
                {channel.archived && channel.kind !== "dm" && (view.workspace.role === "owner" || view.workspace.role === "admin") && (
                  <form method="post">
                    <Hidden intent="delete" />
                    <ConfirmButton sure="yes, delete it: everything said in it and every file will be gone for good">
                      <Icon name="archive" size={16} /> delete this room
                    </ConfirmButton>
                  </form>
                )}
              </div>
            </details>
          )}
        </header>
        <Room
          key={channel.id}
          slug={view.workspace.slug}
          detail={detail}
          initial={messages}
          initialHasMore={hasMore}
          initialSaved={saved}
          unread={unread}
          role={view.workspace.role}
          readers={readers}
          me={me}
          maxUploadMb={view.maxUploadMb}
          inviteHref={alone ? `/w/${view.workspace.slug}/people` : undefined}
        />
      </main>
    </>
  );
}
