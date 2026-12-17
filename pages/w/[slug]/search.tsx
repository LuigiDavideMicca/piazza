import type { LoaderContext, Session } from "borgo-framework";
import { href } from "borgo-framework";
import type { FileEntry, Person, SearchHit, WorkspaceView } from "@/.borgo/api-types";
import { Tile } from "@/components/bits";
import { FileRows } from "@/components/FileRows";
import { useFrame } from "@/components/Shell";
import { dateTime, useHydrated } from "@/lib/format";
import { titled } from "@/lib/head";
import { parts, useT } from "@/lib/i18n";
import { excerpt, sorted } from "@/lib/search";
import { frame } from "@/lib/server";

export const head = titled<{ q: string }>(({ t }, props) => (props.q ? `"${props.q}" · ${t("Search")}` : t("Search")), { in: "workspace" });

const nothing = { hits: [] as SearchHit[], hasMore: false, sort: "relevance", next: "", terms: [] as string[], people: [] as Person[], files: [] as FileEntry[] };

export async function loader(context: LoaderContext) {
  const asked = new URL(context.request.url).searchParams;
  const q = (asked.get("q") ?? "").trim();
  // a page further down: below an id when the newest come first, from where
  // the page above ended when the best do
  const before = Number(asked.get("before")) || 0;
  const from = asked.get("from") ?? "";
  const found = await (q ? context.api("GET /api/w/{workspace}/search", { params: { workspace: context.params.slug }, query: before ? { q, before } : from ? { q, from } : { q } }) : Promise.resolve(nothing));
  return {
    q,
    hits: found.hits ?? [],
    hasMore: found.hasMore,
    sort: found.sort === "new" ? ("new" as const) : ("relevance" as const),
    next: found.next,
    terms: found.terms ?? [],
    further: before > 0 || from !== "",
    people: found.people ?? [],
    files: found.files ?? [],
  };
}

// The piece of a hit that holds what was looked for, with every term marked
// where it stands: lib/search.ts finds them as the server matched them
function Marked({ text, terms }: { text: string; terms: string[] }) {
  const { pieces, cutBefore, cutAfter } = excerpt(text, terms);
  return (
    <>
      {cutBefore && "…"}
      {pieces.map((piece, i) => (piece.marked ? <mark key={i}>{piece.text}</mark> : piece.text))}
      {cutAfter && "…"}
    </>
  );
}

export default function Search({
  q,
  hits,
  hasMore,
  sort,
  next,
  terms,
  further,
  people,
  files,
}: {
  q: string;
  hits: SearchHit[];
  hasMore: boolean;
  sort: "relevance" | "new";
  next: string;
  terms: string[];
  further: boolean;
  people: Person[];
  files: FileEntry[];
}) {
  const t = useT();
  const { view } = useFrame();
  const local = useHydrated();
  const slug = view.workspace.slug;
  const peers = new Map((view.channels ?? []).map((c) => [c.id, c.peerName]));
  const best = sort === "relevance";
  const there = (asked: string) => `/w/${slug}/search?q=${encodeURIComponent(asked)}`;
  return (
    <>
      <main className="page">
        <h1>{t("Search")}</h1>
        <form method="get" className="stack inline">
          <label className="field grow">
            <span>{t("Words to look for")}</span>
            <input name="q" type="search" defaultValue={q} required autoFocus />
          </label>
          <button type="submit" className="button">
            {t("Search")}
          </button>
        </form>
        {q && (
          <p className="quiet">
            {parts(
              hits.length === 0
                ? further
                  ? best
                    ? t("Nothing more matches {q}")
                    : t("Nothing earlier matches {q}")
                  : t("Nothing in the rooms you can read matches {q}")
                : further
                  ? best
                    ? t("More messages matching {q}")
                    : t("Earlier messages matching {q}")
                  : hasMore
                    ? best
                      ? t("The {n} best matches for {q}", { n: hits.length })
                      : t("The latest {n} messages matching {q}", { n: hits.length })
                    : hits.length === 1
                      ? t("1 found for {q}")
                      : t("{n} found for {q}", { n: hits.length }),
              { q: <strong>{q}</strong> },
            )}
          </p>
        )}
        {terms.length > 0 && (
          <nav className="tabs search-order" aria-label={t("Order of the results")}>
            <a href={there(sorted(q, "relevance"))} className={best ? "on" : undefined} aria-current={best ? "true" : undefined}>
              {t("Best match first")}
            </a>
            <a href={there(sorted(q, "new"))} className={best ? undefined : "on"} aria-current={best ? undefined : "true"}>
              {t("Newest first")}
            </a>
          </nav>
        )}
        <p className="quiet search-hint">
          {t("Among the words:")} <code>{t('"words in a row"')}</code> <code>from:ada</code> <code>in:general</code> <code>has:file</code> <code>has:link</code>{" "}
          <code>after:2026-01-31</code> <code>before:2026-03-01</code> <code>sort:new</code>
        </p>
        {view.fileSearch && <p className="quiet search-hint">{t("Files are found by their names, and by the words inside a pdf, a Word document or a text file.")}</p>}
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
            <FileRows files={files} slug={slug} local={local} snippet={(text) => <Marked text={text} terms={terms} />} />
          </section>
        )}
        {(people.length > 0 || files.length > 0) && hits.length > 0 && <h2>{t("Messages")}</h2>}
        <ul className="hits">
          {hits.map(({ message, channelName, channelKind }) => (
            <li key={message.id}>
              <a href={href("/w/[slug]/c/[channel]", { slug, channel: message.channelId }, { hash: `m-${message.id}` })}>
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
                    <Marked text={message.body} terms={terms} />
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
            <a className="button quiet" href={best ? `${there(q)}&from=${encodeURIComponent(next)}` : `${there(q)}&before=${hits[hits.length - 1].message.id}`}>
              {best ? t("More matches") : t("Earlier matches")}
            </a>
          </p>
        )}
        {further && (
          <p className="quiet">
            <a href={there(q)}>{best ? t("Back to the best matches") : t("Back to the latest")}</a>
          </p>
        )}
      </main>
    </>
  );
}
