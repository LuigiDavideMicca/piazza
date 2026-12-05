import type { LoaderContext, Session } from "borgo-framework";
import type { SearchHit, WorkspaceView } from "@/.borgo/api-types";
import { Tile } from "@/components/bits";
import { useFrame } from "@/components/Shell";
import { dateTime, useHydrated } from "@/lib/format";
import { frame } from "@/lib/server";

export const head = (props: { q: string }) => ({ title: props.q ? `"${props.q}" · search` : "Search · piazza" });

export async function loader(context: LoaderContext) {
  const asked = new URL(context.request.url).searchParams;
  const q = (asked.get("q") ?? "").trim();
  const before = Number(asked.get("before")) || 0;
  const found = await (
    q.length >= 2
      ? context.api("GET /api/w/{workspace}/search", { params: { workspace: context.params.slug }, query: before ? { q, before } : { q } })
      : Promise.resolve({ hits: [] as SearchHit[], hasMore: false })
  );
  return { q, hits: found.hits ?? [], hasMore: found.hasMore, older: before > 0 };
}

function Marked({ text, q }: { text: string; q: string }) {
  const at = text.toLowerCase().indexOf(q.toLowerCase());
  if (at < 0) return <>{text.slice(0, 240)}</>;
  const from = Math.max(0, at - 80);
  return (
    <>
      {from > 0 && "…"}
      {text.slice(from, at)}
      <mark>{text.slice(at, at + q.length)}</mark>
      {text.slice(at + q.length, at + q.length + 160)}
      {text.length > at + q.length + 160 && "…"}
    </>
  );
}

export default function Search({ q, hits, hasMore, older }: { q: string; hits: SearchHit[]; hasMore: boolean; older: boolean }) {
  const { view } = useFrame();
  const local = useHydrated();
  const slug = view.workspace.slug;
  const peers = new Map((view.channels ?? []).map((c) => [c.id, c.peerName]));
  return (
    <>
      <main className="page">
        <h1>Search</h1>
        <form method="get" className="stack inline">
          <label className="field grow">
            <span>Words to look for</span>
            <input name="q" type="search" defaultValue={q} minLength={2} required autoFocus />
          </label>
          <button type="submit" className="button">
            Search
          </button>
        </form>
        {q && (
          <p className="quiet">
            {hits.length === 0
              ? older
                ? "Nothing earlier matches"
                : "Nothing said in a room you can read matches"
              : older
                ? "Earlier messages matching"
                : hasMore
                  ? `The latest ${hits.length} messages matching`
                  : `${hits.length} found for`}{" "}
            <strong>{q}</strong>
          </p>
        )}
        <ul className="hits">
          {hits.map(({ message, channelName, channelKind }) => (
            <li key={message.id}>
              <a href={`/w/${slug}/c/${message.channelId}#m-${message.id}`}>
                <Tile id={message.userId} name={message.displayName} src={message.avatar} size="sm" />
                <div>
                  <p className="hit-meta">
                    <strong>{message.displayName}</strong> in{" "}
                    {channelKind === "dm" ? `a conversation with ${peers.get(message.channelId) || "someone"}` : `#${channelName}`} ·{" "}
                    {dateTime(message.createdAt, local)}
                  </p>
                  <p className="hit-body">
                    <Marked text={message.body} q={q} />
                  </p>
                </div>
              </a>
            </li>
          ))}
        </ul>
        {hasMore && (
          <p>
            <a className="button quiet" href={`/w/${slug}/search?q=${encodeURIComponent(q)}&before=${hits[hits.length - 1].message.id}`}>
              Earlier matches
            </a>
          </p>
        )}
        {older && (
          <p className="quiet">
            <a href={`/w/${slug}/search?q=${encodeURIComponent(q)}`}>Back to the latest</a>
          </p>
        )}
      </main>
    </>
  );
}
