import type { LoaderContext, Session } from "borgo-framework";
import type { SearchHit, WorkspaceView } from "@/.borgo/api-types";
import { Tile } from "@/components/bits";
import { Shell } from "@/components/Shell";
import { dateTime, useHydrated } from "@/lib/format";
import { frame } from "@/lib/server";

export const head = (props: { q: string }) => ({ title: props.q ? `"${props.q}" · search` : "Search · piazza" });

export async function loader(context: LoaderContext) {
  const q = (new URL(context.request.url).searchParams.get("q") ?? "").trim();
  const [{ view, me }, found] = await Promise.all([
    frame(context),
    q.length >= 2
      ? context.api("GET /api/w/{workspace}/search", { params: { workspace: context.params.slug }, query: { q } })
      : Promise.resolve({ hits: [] as SearchHit[] }),
  ]);
  return { view, me, q, hits: found.hits ?? [] };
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

export default function Search({ view, me, q, hits }: { view: WorkspaceView; me: Session; q: string; hits: SearchHit[] }) {
  const local = useHydrated();
  const slug = view.workspace.slug;
  const peers = new Map((view.channels ?? []).map((c) => [c.id, c.peerName]));
  return (
    <Shell view={view} me={me} active="search">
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
            {hits.length === 0 ? "Nothing said in a room you can read matches" : hits.length === 40 ? "The latest 40 messages matching" : `${hits.length} found for`}{" "}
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
      </main>
    </Shell>
  );
}
