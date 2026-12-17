import { ApiError, CsrfField, redirect, type ActionContext, type LoaderContext, type Session } from "borgo-framework";
import type { ChannelDetail, Message, ThreadUnread, WorkspaceView } from "@/.borgo/api-types";
import { ChannelMark, ConfirmButton, Icon, Tile } from "@/components/bits";
import { Room } from "@/components/Room";
import { VoiceBanner, VoiceButton } from "@/components/Voice";
import { useFrame, useSections } from "@/components/Shell";
import { titled } from "@/lib/head";
import { refused, useT } from "@/lib/i18n";
import { fields, refusal } from "@/lib/server";

// a conversation holds up to nine people (api/channels.go, maxGroup and me)
const MAX_TOGETHER = 9;

type Props = { detail: ChannelDetail; messages: Message[]; hasMore: boolean; saved: number[]; waits: ThreadUnread[] };

export const head = titled<Props>((_, { detail }) => (detail.channel.kind === "dm" ? detail.channel.peerName : `#${detail.channel.name}`), { in: "workspace" });

export async function loader(context: LoaderContext) {
  const { api, params } = context;
  const where = { workspace: params.slug, channel: params.channel };
  try {
    const [detail, page] = await Promise.all([
      api("GET /api/w/{workspace}/channels/{channel}", { params: where }),
      api("GET /api/w/{workspace}/channels/{channel}/messages", { params: where }),
    ]);
    return { detail, messages: page.messages ?? [], hasMore: page.hasMore, saved: page.saved ?? [], waits: page.unread ?? [] };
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
      case "topic":
        // a moderator keeps the topic, and not the name
        await api("PATCH /api/w/{workspace}/channels/{channel}", { params: where, body: { topic: field("topic") } });
        return redirect(here);
      case "moderator":
        await api("POST /api/w/{workspace}/channels/{channel}/moderators", { params: where, body: { userId: Number(field("userId")) } });
        return redirect(here);
      case "unmoderator":
        await api("DELETE /api/w/{workspace}/channels/{channel}/moderators/{user}", { params: { ...where, user: field("userId") } });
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
      case "section":
        await api("PUT /api/w/{workspace}/channels/{channel}/section", { params: where, body: { section: Number(field("section")) || 0, before: 0 } });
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
      case "calling":
        await api("PATCH /api/w/{workspace}/channels/{channel}", { params: where, body: { calling: field("calling") } });
        return redirect(here);
      case "default":
        await api("PATCH /api/w/{workspace}/channels/{channel}", { params: where, body: { default: field("default") === "yes" } });
        return redirect(here);
      case "join":
        await api("POST /api/w/{workspace}/channels/{channel}/join", { params: where });
        return redirect(here);
      case "add":
        await api("POST /api/w/{workspace}/channels/{channel}/members", { params: where, body: { userId: Number(field("userId")) } });
        return redirect(here);
      case "widen": {
        // somebody added to a conversation opens the conversation of all of
        // them: what was said here stays here, and the newcomer reads none of it
        const inside = field.all("inside").map(Number).filter(Boolean);
        const added = field.all("userIds").map(Number).filter(Boolean);
        if (added.length === 0) return { error: "pick somebody to add" };
        const channel = await api("POST /api/w/{workspace}/dms", { params: { workspace: params.slug }, body: { userId: 0, userIds: [...inside, ...added] } });
        return redirect(`/w/${params.slug}/c/${channel.id}`);
      }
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

export default function ChannelPage({ detail, messages, hasMore, saved, waits, actionData }: Props & { actionData?: { error?: string } }) {
  const t = useT();
  const { view, me } = useFrame();
  const { channel, canManage } = detail;
  // keeping the room in order: its admins, and the moderators it was given
  const canModerate = detail.canModerate || canManage;
  const moderators = detail.moderators ?? [];
  const isModerator = (id: number) => moderators.includes(id);
  const inside = detail.members ?? [];
  const everyone = view.members ?? [];
  const online = new Set(view.online ?? []);
  // a public room is read by every member; any other only by who is in it
  const readers = channel.kind === "public" ? everyone.filter((p) => p.role !== "guest" || inside.some((m) => m.id === p.id)) : inside;
  const addable = everyone.filter((p) => !inside.some((m) => m.id === p.id) && (channel.kind !== "public" || p.role === "guest"));
  const amInside = inside.some((m) => m.id === me.userId);
  const unread = (view.channels ?? []).find((c) => c.id === channel.id)?.unread ?? 0;
  // a public room is walked out of by any member in it, but for the one
  // room nobody leaves
  const mayLeave = channel.kind === "public" && view.workspace.role !== "guest" && channel.slug !== "general" && !channel.left;
  // a conversation has a door too, for a member: who is in it, and adding
  // somebody, which opens the conversation of all of them
  const widens = channel.kind === "dm" && view.workspace.role !== "guest" && !channel.archived;
  const others = inside.filter((p) => p.id !== me.userId);
  const joinable = widens ? everyone.filter((p) => p.id !== me.userId && !inside.some((m) => m.id === p.id)) : [];
  const room = MAX_TOGETHER - inside.length;
  const hasDoor = widens || (channel.kind !== "dm" && (canModerate || moderators.length > 0 || (amInside && channel.kind === "private") || view.workspace.role === "guest" || mayLeave));
  // who may be named a moderator: a member or an admin who reads the room
  const nameable = readers.filter((p) => p.role !== "guest" && !isModerator(p.id));
  const title = channel.kind === "dm" ? channel.peerName : channel.name;
  // the section of this person's sidebar the room is in, if any
  const sections = useSections() ?? view.sections ?? [];
  const section = sections.find((s) => (s.rooms ?? []).includes(channel.id))?.id ?? 0;
  // somebody alone in a workspace they can invite into is told how
  const alone = everyone.length < 2 && (view.workspace.role === "owner" || view.workspace.role === "admin");

  return (
    <>
      <main className="room">
        <header className="room-head">
          <div className="room-title">
            {channel.kind === "dm" ? <Tile id={channel.peerId} name={channel.peerName} src={channel.peerAvatar} online={online.has(channel.peerId)} /> : <ChannelMark kind={channel.kind} />}
            <h1>{channel.kind === "dm" ? channel.peerName : channel.name}</h1>
            {channel.archived && <span className="role role-guest">{t("archived")}</span>}
            {channel.posting === "admins" && <span className="role role-guest">{t("announcements")}</span>}
            {channel.left && <span className="role role-guest">{t("not joined")}</span>}
          </div>
          <p className="room-topic">
            {channel.kind === "dm" ? t("face to face") : channel.topic || (canModerate ? t("no topic yet: give it one from the door") : "")}
            {channel.kind === "private" && ` · ${inside.length === 1 ? t("1 inside") : t("{n} inside", { n: inside.length })}`}
            {channel.kind === "public" && ` · ${readers.length === 1 ? t("1 reader") : t("{n} readers", { n: readers.length })}`}
          </p>
          {/* how a room rings is asked of a room one is in */}
          <div className="room-rings" style={channel.left ? { display: "none" } : undefined}>
          {view.voice && (
            <VoiceButton room={{ slug: view.workspace.slug, channelId: channel.id, title, kind: channel.kind, max: view.voiceMax }} meId={me.userId} archived={channel.archived} />
          )}
          <form method="post" className="mute-form">
            <Hidden intent="star" starred={channel.starred ? "no" : "yes"} />
            <button
              type="submit"
              className={channel.starred ? "ghost starred" : "ghost"}
              aria-pressed={channel.starred}
              aria-label={channel.starred ? t("Take {room} off the top", { room: title }) : t("Keep {room} at the top", { room: title })}
              title={channel.starred ? t("Kept at the top of your rooms. Click to let it go back") : t("Keep this room at the top of yours")}
            >
              <Icon name="star" />
            </button>
          </form>
          {sections.length > 0 && (
            <form method="post" className="mute-form ring-form">
              <Hidden intent="section" />
              <Icon name="menu" />
              <select
                name="section"
                defaultValue={section}
                key={section}
                aria-label={t("The section of your sidebar {room} is in", { room: title })}
                onChange={(e) => e.currentTarget.form?.requestSubmit()}
              >
                <option value={0}>{t("in no section")}</option>
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <noscript>
                <button type="submit" className="ghost">
                  {t("set")}
                </button>
              </noscript>
            </form>
          )}
          <form method="post" className="mute-form ring-form">
            <Hidden intent="notify" />
            <Icon name={channel.notify === "all" ? "bell" : "mute"} />
            <select
              name="level"
              defaultValue={channel.notify}
              key={channel.notify}
              aria-label={t("How {room} rings for you", { room: title })}
              onChange={(e) => e.currentTarget.form?.requestSubmit()}
            >
              <option value="all">{t("rings for everything")}</option>
              <option value="mentions">{t("only when you are named")}</option>
              <option value="nothing">{t("never rings")}</option>
            </select>
            <noscript>
              <button type="submit" className="ghost">
                {t("set")}
              </button>
            </noscript>
          </form>
          </div>
          {hasDoor && (
            <details className="door" key={channel.id}>
              <summary aria-label={t("Room settings")}>
                <Icon name="gear" />
              </summary>
              <div className="door-panel">
                {actionData?.error && (
                  <p className="error" role="alert">
                    {refused(t, actionData.error)}
                  </p>
                )}
                {canManage && (
                  <form method="post" className="stack">
                    <Hidden intent="describe" />
                    <label className="field">
                      <span>{t("Name")}</span>
                      <input name="name" defaultValue={channel.name} maxLength={80} required />
                    </label>
                    <label className="field">
                      <span>{t("Topic")}</span>
                      <input name="topic" defaultValue={channel.topic} maxLength={200} />
                    </label>
                    <button type="submit" className="button small">
                      {t("Save")}
                    </button>
                  </form>
                )}
                {canModerate && !canManage && (
                  <form method="post" className="stack">
                    <Hidden intent="topic" />
                    <label className="field">
                      <span>{t("Topic")}</span>
                      <input name="topic" defaultValue={channel.topic} maxLength={200} />
                    </label>
                    <button type="submit" className="button small">
                      {t("Save")}
                    </button>
                  </form>
                )}
                {(channel.kind === "private" || inside.length > 0) && (
                  <>
                    <h2>{channel.kind === "private" ? t("Inside") : channel.kind === "dm" ? t("In this conversation") : t("Added by name")}</h2>
                    <ul className="inside">
                      {inside.map((p) => (
                        <li key={p.id}>
                          <Tile id={p.id} name={p.displayName} src={p.avatar} size="sm" />
                          <span className="row-name">{p.displayName}</span>
                          {(canManage || p.id === me.userId || (canModerate && p.role !== "admin" && p.role !== "owner" && !isModerator(p.id))) &&
                            (channel.kind === "private" || p.role === "guest") && (
                            <form method="post">
                              <Hidden intent="remove" userId={p.id} />
                              <ConfirmButton sure={p.id === me.userId ? t("yes, leave") : t("yes, remove")}>{p.id === me.userId ? t("leave") : t("remove")}</ConfirmButton>
                            </form>
                          )}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {widens && joinable.length > 0 && room > 0 && (
                  <form method="post" className="stack widen">
                    <CsrfField />
                    <input type="hidden" name="intent" value="widen" />
                    {others.map((p) => (
                      <input key={p.id} type="hidden" name="inside" value={p.id} />
                    ))}
                    <h2>{t("Add somebody")}</h2>
                    <p className="quiet">
                      {t("This opens a new conversation with all of you. What was said here stays here: whoever you add does not read it. If the same people already talk somewhere, that conversation opens.")}
                    </p>
                    <fieldset className="pick-people">
                      <legend className="quiet">{room === 1 ? t("1 more fits") : t("up to {n} more fit", { n: room })}</legend>
                      {joinable.map((p) => (
                        <label key={p.id} className="tick">
                          <input type="checkbox" name="userIds" value={p.id} /> {p.displayName} <span className="quiet">@{p.username}</span>
                        </label>
                      ))}
                    </fieldset>
                    <button type="submit" className="button small">
                      {t("Open the new conversation")}
                    </button>
                  </form>
                )}
                {canModerate && addable.length > 0 && (
                  <form method="post" className="stack inline">
                    <Hidden intent="add" />
                    <label className="field grow">
                      <span>{channel.kind === "public" ? t("Let a guest in") : t("Let somebody in")}</span>
                      <select name="userId" required defaultValue="">
                        <option value="" disabled>
                          {t("choose…")}
                        </option>
                        {addable.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.displayName} ({t(p.role)})
                          </option>
                        ))}
                      </select>
                    </label>
                    <button type="submit" className="button small">
                      {t("Add")}
                    </button>
                  </form>
                )}
                {canModerate && !channel.archived && (
                  <form method="post">
                    <Hidden intent="posting" posting={channel.posting === "admins" ? "everyone" : "admins"} />
                    <button type="submit" className="ghost">
                      <Icon name="shield" size={16} />{" "}
                      {channel.posting === "admins" ? t("let everybody write here again") : t("make it a room of announcements: only admins and its moderators write")}
                    </button>
                  </form>
                )}
                {canModerate && !channel.archived && (
                  <form method="post">
                    <Hidden intent="calling" calling={channel.calling === "admins" ? "everyone" : "admins"} />
                    <button type="submit" className="ghost">
                      <Icon name="bell" size={16} />{" "}
                      {channel.calling === "admins" ? t("let @channel and @here be used here by whoever the workspace lets") : t("keep @channel and @here for admins in this room")}
                    </button>
                  </form>
                )}
                {canManage && !channel.archived && channel.kind === "public" && (
                  <form method="post">
                    <Hidden intent="default" default={channel.default ? "no" : "yes"} />
                    <button type="submit" className="ghost">
                      <Icon name="door" size={16} /> {channel.default ? t("stop starting newcomers in this room") : t("start newcomers in this room")}
                    </button>
                  </form>
                )}
                {channel.kind !== "dm" && (moderators.length > 0 || detail.canNameModerators) && (
                  <section className="moderators">
                    <h2>{t("Moderators")}</h2>
                    <p className="quiet">
                      {t("They keep this room in order: they set its topic, take away a message, pin, let people in and show them out, and decide its reports. Named by an admin; they reach no other room.")}
                    </p>
                    {moderators.length > 0 ? (
                      <ul className="inside">
                        {moderators.map((id) => {
                          const p = everyone.find((m) => m.id === id);
                          return (
                            <li key={id}>
                              {p && <Tile id={p.id} name={p.displayName} src={p.avatar} size="sm" />}
                              <span className="row-name">{p ? p.displayName : t("somebody")}</span>
                              {(detail.canNameModerators || id === me.userId) && (
                                <form method="post">
                                  <Hidden intent="unmoderator" userId={id} />
                                  <ConfirmButton sure={id === me.userId ? t("yes, step down") : t("yes, take the name away")}>{id === me.userId ? t("step down") : t("remove")}</ConfirmButton>
                                </form>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <p className="quiet">{t("No moderator yet.")}</p>
                    )}
                    {detail.canNameModerators && nameable.length > 0 && (
                      <form method="post" className="stack inline">
                        <Hidden intent="moderator" />
                        <label className="field grow">
                          <span>{t("Name a moderator")}</span>
                          <select name="userId" required defaultValue="">
                            <option value="" disabled>
                              {t("choose…")}
                            </option>
                            {nameable.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.displayName} ({t(p.role)})
                              </option>
                            ))}
                          </select>
                        </label>
                        <button type="submit" className="button small">
                          {t("Name as moderator")}
                        </button>
                      </form>
                    )}
                  </section>
                )}
                {mayLeave && (
                  <form method="post">
                    <Hidden intent="remove" userId={me.userId} />
                    <ConfirmButton sure={t("yes, leave: I can still read it, and join again from All rooms")}>
                      <Icon name="door" size={16} /> {t("leave this room")}
                    </ConfirmButton>
                    <p className="quiet">
                      {t("A public room stays readable to every member. Leaving takes it off your list and stops its unread counts and its ringing; a message that names you still reaches you.")}
                    </p>
                  </form>
                )}
                {canManage && !channel.archived && channel.slug !== "general" && (
                  // keyed by what the room is: the question asked to close it must
                  // not still be standing, already answered once, on the button that opens it
                  <form method="post" key={channel.kind}>
                    <Hidden intent="kind" kind={channel.kind === "private" ? "public" : "private"} />
                    {channel.kind === "private" ? (
                      <ConfirmButton sure={t("yes, open it: every member will read it, its past included")}>
                        <Icon name="door" size={16} /> {t("open this room to the workspace")}
                      </ConfirmButton>
                    ) : (
                      <ConfirmButton sure={t("yes, close it: only whoever has been in it stays")}>
                        <Icon name="lock" size={16} /> {t("make this room private")}
                      </ConfirmButton>
                    )}
                  </form>
                )}
                {canManage && (
                  <form method="post">
                    <Hidden intent="archive" archived={channel.archived ? "no" : "yes"} />
                    {channel.archived ? (
                      <button type="submit" className="ghost">
                        <Icon name="archive" size={16} /> {t("reopen this room")}
                      </button>
                    ) : (
                      <ConfirmButton sure={t("yes, archive it: it can be read, and nothing more is said in it")}>
                        <Icon name="archive" size={16} /> {t("archive this room")}
                      </ConfirmButton>
                    )}
                  </form>
                )}
                {channel.archived && channel.kind !== "dm" && (view.workspace.role === "owner" || view.workspace.role === "admin") && (
                  <form method="post">
                    <Hidden intent="delete" />
                    <ConfirmButton sure={t("yes, delete it: everything said in it and every file will be gone for good")}>
                      <Icon name="archive" size={16} /> {t("delete this room")}
                    </ConfirmButton>
                  </form>
                )}
              </div>
            </details>
          )}
        </header>
        {view.voice && (
          <VoiceBanner
            room={{ slug: view.workspace.slug, channelId: channel.id, title, kind: channel.kind, max: view.voiceMax }}
            meId={me.userId}
            names={new Map(everyone.map((p) => [p.id, p.displayName]))}
          />
        )}
        <Room
          key={channel.id}
          slug={view.workspace.slug}
          detail={detail}
          initial={messages}
          initialHasMore={hasMore}
          initialSaved={saved}
          initialWaits={waits}
          unread={unread}
          role={view.workspace.role}
          canWrite={!channel.left && (channel.posting !== "admins" || canModerate)}
          readers={readers}
          me={me}
          maxUploadMb={view.maxUploadMb}
          inviteHref={alone ? `/w/${view.workspace.slug}/people` : undefined}
        />
      </main>
    </>
  );
}
