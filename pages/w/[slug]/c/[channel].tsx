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
      case "notify":
        await api("POST /api/w/{workspace}/channels/{channel}/notify", { params: where, body: { level: field("level") } });
        return redirect(here);
      case "star":
        await api("POST /api/w/{workspace}/channels/{channel}/star", { params: where, body: { starred: field("starred") === "yes" } });
        return redirect(here);
      case "posting":
        await api("PATCH /api/w/{workspace}/channels/{channel}", { params: where, body: { posting: field("posting") } });
        return redirect(here);
      case "kind":
        await api("PATCH /api/w/{workspace}/channels/{channel}", { params: where, body: { kind: field("kind") } });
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
            {channel.posting === "admins" && <span className="role role-guest">announcements</span>}
          </div>
          <p className="room-topic">
            {channel.kind === "dm" ? "face to face" : channel.topic || (canManage ? "no topic yet: give it one from the door" : "")}
            {channel.kind === "private" && ` · ${inside.length} inside`}
            {channel.kind === "public" && ` · ${readers.length} ${readers.length === 1 ? "reader" : "readers"}`}
          </p>
          <div className="room-tools">
          <form method="post" className="mute-form">
            <Hidden intent="star" starred={channel.starred ? "no" : "yes"} />
            <button
              type="submit"
              className={channel.starred ? "ghost starred" : "ghost"}
              aria-pressed={channel.starred}
              aria-label={channel.starred ? `Take ${title} off the top` : `Keep ${title} at the top`}
              title={channel.starred ? "Kept at the top of your rooms. Click to let it go back" : "Keep this room at the top of yours"}
            >
              <Icon name="star" />
            </button>
          </form>
          <form method="post" className="mute-form ring-form">
            <Hidden intent="notify" />
            <Icon name={channel.notify === "all" ? "bell" : "mute"} />
            <select
              name="level"
              defaultValue={channel.notify}
              key={channel.notify}
              aria-label={`How ${title} rings for you`}
              onChange={(e) => e.currentTarget.form?.requestSubmit()}
            >
              <option value="all">rings for everything</option>
              <option value="mentions">only when you are named</option>
              <option value="nothing">never rings</option>
            </select>
            <noscript>
              <button type="submit" className="ghost">
                set
              </button>
            </noscript>
          </form>
          </div>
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
                {canManage && !channel.archived && (
                  <form method="post">
                    <Hidden intent="posting" posting={channel.posting === "admins" ? "everyone" : "admins"} />
                    <button type="submit" className="ghost">
                      <Icon name="shield" size={16} />{" "}
                      {channel.posting === "admins" ? "let everybody write here again" : "make it a room of announcements: only admins write"}
                    </button>
                  </form>
                )}
                {canManage && !channel.archived && channel.slug !== "general" && (
                  // keyed by what the room is: the question asked to close it must
                  // not still be standing, already answered once, on the button that opens it
                  <form method="post" key={channel.kind}>
                    <Hidden intent="kind" kind={channel.kind === "private" ? "public" : "private"} />
                    {channel.kind === "private" ? (
                      <ConfirmButton sure="yes, open it: every member will read it, its past included">
                        <Icon name="door" size={16} /> open this room to the workspace
                      </ConfirmButton>
                    ) : (
                      <ConfirmButton sure="yes, close it: only whoever has been in it stays">
                        <Icon name="lock" size={16} /> make this room private
                      </ConfirmButton>
                    )}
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
          canWrite={channel.posting !== "admins" || view.workspace.role === "owner" || view.workspace.role === "admin"}
          readers={readers}
          me={me}
          maxUploadMb={view.maxUploadMb}
          inviteHref={alone ? `/w/${view.workspace.slug}/people` : undefined}
        />
      </main>
    </>
  );
}
