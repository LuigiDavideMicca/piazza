import { CsrfField, redirect, type ActionContext, type LoaderContext, href } from "borgo-framework";
import type { Message, ThreadEntry } from "@/.borgo/api-types";
import { Tile } from "@/components/bits";
import { useFrame } from "@/components/Shell";
import { dateTime, plain, useHydrated } from "@/lib/format";
import { titled } from "@/lib/head";
import { parts, refused, useT } from "@/lib/i18n";
import { fields, refusal } from "@/lib/server";

export const head = titled(({ t }) => t("Threads"), { in: "workspace" });

// The conversations this person follows across the workspace - those they
// wrote in, were named in, or asked to follow - with something unread
// first. An answer that names them waits in "Waiting for you" instead: an
// answer waits in one of the two places, and opening its thread clears it
// from either.
export async function loader({ api, params }: LoaderContext) {
  const { threads } = await api("GET /api/w/{workspace}/threads", { params: { workspace: params.slug } });
  return { threads: threads ?? [] };
}

export async function action(context: ActionContext) {
  const { api, params } = context;
  const field = await fields(context);
  try {
    if (field("intent") === "all") {
      await api("POST /api/w/{workspace}/threads/read", { params: { workspace: params.slug } });
    } else {
      await api("POST /api/w/{workspace}/channels/{channel}/messages/{message}/thread/read", {
        params: { workspace: params.slug, channel: field("channel"), message: field("message") },
      });
    }
  } catch (error) {
    return refusal(error, "that did not work");
  }
  return redirect(`/w/${params.slug}/threads`);
}

export default function Threads({ threads, actionData }: { threads: ThreadEntry[]; actionData?: { error?: string } }) {
  const t = useT();
  const { view } = useFrame();
  const local = useHydrated();
  const slug = view.workspace.slug;
  const peers = new Map((view.channels ?? []).map((c) => [c.id, c.peerName]));
  const waiting = threads.filter((entry) => entry.unread > 0).length;
  const words = (m: Message) => plain(m.body).slice(0, 280) || m.forward?.body.slice(0, 280) || t("a file");
  return (
    <main className="page">
      <h1>{t("Threads")}</h1>
      <p className="quiet">
        {threads.length === 0
          ? t("No conversation to follow yet. One you answer in, are named in or ask to follow shows here, with what is new in it.")
          : t("The conversations you follow, those with something new first. Opening one reads it; where an answer names you, it waits in Waiting for you instead.")}
      </p>
      {waiting > 0 && (
        <form method="post">
          <CsrfField />
          <input type="hidden" name="intent" value="all" />
          <button type="submit" className="button small">
            {t("Mark all as read")}
          </button>
        </form>
      )}
      {actionData?.error && (
        <p className="error" role="alert">
          {refused(t, actionData.error)}
        </p>
      )}
      <ul className="hits thread-list">
        {threads.map(({ root, last, unread, channelName, channelKind }) => (
          <li key={root.id} className={unread > 0 ? "unread" : undefined}>
            <a href={href("/w/[slug]/c/[channel]", { slug, channel: root.channelId }, { hash: `t-${root.id}` })}>
              <Tile id={root.userId} name={root.deleted ? "×" : root.displayName} src={root.avatar} size="sm" />
              <div>
                <p className="hit-meta">
                  {root.deleted
                    ? channelKind === "dm"
                      ? peers.get(root.channelId) || t("someone")
                      : `#${channelName}`
                    : channelKind === "dm"
                      ? parts(t("{name} in a conversation with {peer}", { peer: peers.get(root.channelId) || t("someone") }), { name: <strong>{root.displayName}</strong> })
                      : parts(t("{name} in {room}", { room: `#${channelName}` }), { name: <strong>{root.displayName}</strong> })}{" "}
                  · {root.answers === 1 ? t("1 answer") : t("{n} answers", { n: root.answers })}
                  {root.lastAnswerAt && <> · {t("last at {time}", { time: dateTime(root.lastAnswerAt, local) })}</>}
                  {unread > 0 && <span className="badge">{t("{n} new", { n: unread })}</span>}
                </p>
                <p className="hit-body">{root.deleted ? <em className="quiet">{t("This message was deleted.")}</em> : words(root)}</p>
                <ul className="thread-last">
                  {(last ?? []).map((m) => (
                    <li key={m.id}>
                      <strong>{m.displayName}</strong> {words(m)}
                    </li>
                  ))}
                </ul>
              </div>
            </a>
            {unread > 0 && (
              <form method="post">
                <CsrfField />
                <input type="hidden" name="intent" value="one" />
                <input type="hidden" name="channel" value={root.channelId} />
                <input type="hidden" name="message" value={root.id} />
                <button type="submit" className="ghost">
                  {t("mark as read")}
                </button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
