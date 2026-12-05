import type { HeadContext, LoaderContext } from "borgo-framework";
import type { FileEntry } from "@/.borgo/api-types";
import { FileRows } from "@/components/FileRows";
import { useFrame } from "@/components/Shell";
import { useHydrated, workspaceName } from "@/lib/format";
import { useT } from "@/lib/i18n";

export const head = (_: unknown, context: HeadContext) => ({ title: `Files · ${workspaceName(context)}` });

// every file said in a room this person can read, newest first; ?room= for
// those of one
export async function loader({ api, params, request }: LoaderContext) {
  const asked = new URL(request.url).searchParams;
  const room = Number(asked.get("room")) || 0;
  const before = asked.get("before") ?? "";
  const query: Record<string, string | number> = {};
  if (room) query.channel = room;
  if (before) query.before = before;
  const found = await api("GET /api/w/{workspace}/files", { params: { workspace: params.slug }, query });
  return { files: found.files ?? [], hasMore: found.hasMore, room, older: before !== "" };
}

export default function Files({ files, hasMore, room, older }: { files: FileEntry[]; hasMore: boolean; room: number; older: boolean }) {
  const t = useT();
  const { view } = useFrame();
  const local = useHydrated();
  const slug = view.workspace.slug;
  const rooms = (view.channels ?? []).filter((c) => !c.archived || c.id === room);
  const here = `/w/${slug}/files${room ? `?room=${room}` : ""}`;
  return (
    <main className="page">
      <h1>{t("Files")}</h1>
      <form method="get" className="stack inline">
        <label className="field">
          <span>{t("Of")}</span>
          <select name="room" defaultValue={room || ""} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
            <option value="">{t("every room you can read")}</option>
            {rooms.map((c) => (
              <option key={c.id} value={c.id}>
                {c.kind === "dm" ? c.peerName : `#${c.name}`}
              </option>
            ))}
          </select>
        </label>
        <noscript>
          <button type="submit" className="button">
            {t("Show")}
          </button>
        </noscript>
      </form>
      {files.length === 0 ? <p className="quiet">{older ? t("Nothing earlier.") : t("No file has been said here yet.")}</p> : <FileRows files={files} slug={slug} local={local} />}
      {hasMore && (
        <p>
          <a className="button quiet" href={`${here}${room ? "&" : "?"}before=${encodeURIComponent(files[files.length - 1].at)}`}>
            {t("Earlier files")}
          </a>
        </p>
      )}
      {older && (
        <p className="quiet">
          <a href={here}>{t("Back to the latest")}</a>
        </p>
      )}
    </main>
  );
}
