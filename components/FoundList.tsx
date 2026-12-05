import type { Found } from "@/.borgo/api-types";
import { Tile } from "@/components/bits";
import { useFrame } from "@/components/Shell";
import { dateTime, useHydrated } from "@/lib/format";

// Messages from several rooms, each with where it was said and a way there.
export function FoundList({ items }: { items: Found[] }) {
  const { view } = useFrame();
  const local = useHydrated();
  const slug = view.workspace.slug;
  const peers = new Map((view.channels ?? []).map((c) => [c.id, c.peerName]));
  return (
    <ul className="hits">
      {items.map(({ message, channelName, channelKind }) => (
        <li key={message.id}>
          <a href={`/w/${slug}/c/${message.channelId}#m-${message.id}`}>
            <Tile id={message.userId} name={message.displayName} src={message.avatar} size="sm" />
            <div>
              <p className="hit-meta">
                <strong>{message.displayName}</strong> in{" "}
                {channelKind === "dm" ? `a conversation with ${peers.get(message.channelId) || "someone"}` : `#${channelName}`} ·{" "}
                {dateTime(message.createdAt, local)}
              </p>
              <p className="hit-body">{message.body.slice(0, 400) || message.forward?.body.slice(0, 400) || "a file"}</p>
            </div>
          </a>
        </li>
      ))}
    </ul>
  );
}
