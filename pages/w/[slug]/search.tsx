import type { LoaderContext, Session } from "borgo-framework";
import type { FileEntry, Person, SearchHit, WorkspaceView } from "@/.borgo/api-types";
import { Tile } from "@/components/bits";
import { FileRows } from "@/components/FileRows";
import { useFrame } from "@/components/Shell";
import { dateTime, useHydrated } from "@/lib/format";
import { titled } from "@/lib/head";
import { parts, useT } from "@/lib/i18n";
import { frame } from "@/lib/server";

export const head = titled<{ q: string }>(({ t }, props) => (props.q ? `"${props.q}" · ${t("Search")}` : t("Search")), { in: "workspace" });

export async function loader(context: LoaderContext) {
  const asked = new URL(context.request.url).searchParams;
  const q = (asked.get("q") ?? "").trim();
  const before = Number(asked.get("before")) || 0;
  const found = await (
    q.length >= 2
      ? context.api("GET /api/w/{workspace}/search", { params: { workspace: context.params.slug }, query: before ? { q, before } : { q } })
      : Promise.resolve({ hits: [] as SearchHit[], hasMore: false, people: [] as Person[], files: [] as FileEntry[] })
  );
  return { q, hits: found.hits ?? [], hasMore: found.hasMore, older: before > 0, people: found.people ?? [], files: found.files ?? [] };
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

// the words of a search without the ones that only say where to look: what is marked in a hit
const wordsOf = (q: string) =>
  q
    .split(/\s+/)
    .filter((part) => !/^(from|in|has|before|after):\S+$/i.test(part))
    .join(" ");

export default function Search({
  q,
  hits,
  hasMore,
  older,
  people,
  files,
}: {
  q: string;
  hits: SearchHit[];
  hasMore: boolean;
  older: boolean;
  people: Person[];
  files: FileEntry[];
}) {
  const t = useT();
  const { view } = useFrame();
  const local = useHydrated();
  const slug = view.workspace.slug;
  const peers = new Map((view.channels ?? []).map((c) => [c.id, c.peerName]));
  return (
    <>
      <main className="page">
        <h1>{t("Search")}</h1>
        <form method="get" className="stack inline">
          <label className="field grow">
            <span>{t("Words to look for")}</span>
            <input name="q" type="search" defaultValue={q} minLength={2} required autoFocus />
          </label>
          <button type="submit" className="button">
            {t("Search")}
          </button>
        </form>
        {q && (
          <p className="quiet">
            {parts(
              hits.length === 0
                ? older
                  ? t("Nothing earlier matches {q}")
                  : t("Nothing in the rooms you can read matches {q}")
                : older
                  ? t("Earlier messages matching {q}")
                  : hasMore
                    ? t("The latest {n} messages matching {q}", { n: hits.length })
                    : hits.length === 1
                      ? t("1 found for {q}")
                      : t("{n} found for {q}", { n: hits.length }),
              { q: <strong>{q}</strong> },
            )}
          </p>
        )}
        <p className="quiet search-hint">
          {t("Among the words:")} <code>from:ada</code> <code>in:general</code> <code>has:file</code> <code>has:link</code> <code>after:2026-01-31</code>{" "}
          <code>before:2026-03-01</code>
        </p>
        {people.length > 0 && (
          <section className="found-people">
            <h2>{t("People")}</h2>
            <ul>
              {people.map((p) => (
                <li key={p.id}>
                  <Tile id={p.id} name={p.displayName} src={p.avatar} size="sm" /> {p.displayName} <span className="quiet">@{p.username}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {files.length > 0 && (
          <section className="found-files">
            <h2>{t("Files")}</h2>
            <FileRows files={files} slug={slug} local={local} />
          </section>
        )}
        {(people.length > 0 || files.length > 0) && hits.length > 0 && <h2>{t("Messages")}</h2>}
        <ul className="hits">
          {hits.map(({ message, channelName, channelKind }) => (
            <li key={message.id}>
              <a href={`/w/${slug}/c/${message.channelId}#m-${message.id}`}>
                <Tile id={message.userId} name={message.displayName} src={message.avatar} size="sm" />
                <div>
                  <p className="hit-meta">
                    {parts(
                      channelKind === "dm"
                        ? t("{who} in a conversation with {peer}", { peer: peers.get(message.channelId) || t("someone") })
                        : t("{who} in #{room}", { room: channelName }),
                      { who: <strong>{message.displayName}</strong> },
                    )}{" "}
                    ·{" "}
                    {dateTime(message.createdAt, local)}
                  </p>
                  <p className="hit-body">
                    <Marked text={message.body} q={wordsOf(q)} />
                    {(message.attachments ?? []).map((a) => (
                      <span key={a.id} className="hit-file">
                        {" "}
                        · {a.filename}
                      </span>
                    ))}
                  </p>
                </div>
              </a>
            </li>
          ))}
        </ul>
        {hasMore && (
          <p>
            <a className="button quiet" href={`/w/${slug}/search?q=${encodeURIComponent(q)}&before=${hits[hits.length - 1].message.id}`}>
              {t("Earlier matches")}
            </a>
          </p>
        )}
        {older && (
          <p className="quiet">
            <a href={`/w/${slug}/search?q=${encodeURIComponent(q)}`}>{t("Back to the latest")}</a>
          </p>
        )}
      </main>
    </>
  );
}
