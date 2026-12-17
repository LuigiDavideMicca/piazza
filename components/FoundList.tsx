import type { Found } from "@/.borgo/api-types";
import { href } from "borgo-framework";
import { Tile } from "@/components/bits";
import { useFrame } from "@/components/Shell";
import { dateTime, useHydrated } from "@/lib/format";
import { parts, useT } from "@/lib/i18n";

// Messages from several rooms, each with where it was said and a way there.
export function FoundList({ items }: { items: Found[] }) {
  const t = useT();
  const { view } = useFrame();
  const local = useHydrated();
  const slug = view.workspace.slug;
  const peers = new Map((view.channels ?? []).map((c) => [c.id, c.peerName]));
  return (
    <ul className="hits">
      {items.map(({ message, channelName, channelKind }) => (
        <li key={message.id}>
          <a href={href("/w/[slug]/c/[channel]", { slug, channel: message.channelId }, { hash: `m-${message.id}` })}>
            <Tile id={message.userId} name={message.displayName} src={message.avatar} size="sm" />
            <div>
              <p className="hit-meta">
                {channelKind === "dm"
                  ? parts(t("{name} in a conversation with {peer}", { peer: peers.get(message.channelId) || t("someone") }), { name: <strong>{message.displayName}</strong> })
                  : parts(t("{name} in {room}", { room: `#${channelName}` }), { name: <strong>{message.displayName}</strong> })}{" "}
                ·{" "}
                {dateTime(message.createdAt, local)}
              </p>
              <p className="hit-body">{message.body.slice(0, 400) || message.forward?.body.slice(0, 400) || t("a file")}</p>
            </div>
          </a>
        </li>
      ))}
    </ul>
  );
}
