import { useMemo, useState } from "react";
import type { LoaderContext, Session } from "borgo-framework";
import type { Channel, Workspace } from "@/.borgo/api-types";
import { ChannelMark, Icon } from "@/components/bits";
import { Plaza } from "@/components/Site";
import { draftKey, readLocal, writeLocal } from "@/lib/drafts";
import { titled } from "@/lib/head";
import { useT } from "@/lib/i18n";

// What another app shares to the installed piazza (the manifest's
// share_target, docs/desktop.md): a page, a link, some words. Nothing is
// sent from here. Its reader picks a room or a conversation, and the words
// wait in its field as a draft of theirs, to be read, changed and sent - or
// not - by them.
export const head = titled(({ t }) => t("Share to piazza"));

// a person in more workspaces than this picks among these, the first by name
const MOST = 12;

export async function loader({ api, request, session }: LoaderContext) {
  const url = new URL(request.url);
  const said = ["title", "text", "url"].map((k) => (url.searchParams.get(k) ?? "").trim().slice(0, 4000));
  // a page shared gives its title and its address, often the address in the
  // text as well: each said once
  const [title, text, link] = said;
  const words = [title, text !== title ? text : "", link && link !== title && !text.includes(link) ? link : ""].filter(Boolean);
  const { workspaces } = await api("GET /api/workspaces");
  const shown = (workspaces ?? []).slice(0, MOST);
  const views = await Promise.all(shown.map((w) => api("GET /api/w/{workspace}", { params: { workspace: w.slug } }).catch(() => null)));
  const places = shown.map((w, i) => ({ workspace: w, rooms: (views[i]?.channels ?? []).filter((c) => !c.archived) }));
  return { words: words.join("\n"), places, me: session };
}

type Place = { workspace: Workspace; rooms: Channel[] };

export default function Share({ words, places, me }: { words: string; places: Place[]; me: Session }) {
  const t = useT();
  const [find, setFind] = useState("");
  const found = useMemo(() => {
    const q = find.trim().toLowerCase();
    return places
      .map((p) => ({ ...p, rooms: q ? p.rooms.filter((r) => (r.peerName || r.name).toLowerCase().includes(q)) : p.rooms }))
      .filter((p) => p.rooms.length > 0);
  }, [find, places]);
  const take = (room: Channel) => {
    // the room's field opens with them, as words of the person's own, after
    // whatever was half written there already
    if (!words) return;
    const key = draftKey(me.userId, String(room.id));
    const was = readLocal(key).text;
    writeLocal(key, was ? `${was}\n${words}` : words);
  };
  return (
    <Plaza>
      <h1>{t("Share to piazza")}</h1>
      {words ? (
        <blockquote className="shared-words">{words}</blockquote>
      ) : (
        <p className="quiet">{t("Nothing came with it to share. Pick a room to open it.")}</p>
      )}
      <p className="lead">{t("Pick where it goes: it waits in the field there, for you to send.")}</p>
      <div className="field">
        <label htmlFor="share-find">{t("Find a room or a person")}</label>
        <input id="share-find" type="search" value={find} onChange={(e) => setFind(e.target.value)} autoComplete="off" />
      </div>
      {found.length === 0 && <p className="quiet">{t("No room or conversation by that name.")}</p>}
      {found.map(({ workspace, rooms }) => (
        <section key={workspace.slug} className="share-place" aria-label={workspace.name}>
          <h2>{workspace.name}</h2>
          <ul className="share-rooms">
            {rooms.map((room) => (
              <li key={room.id}>
                <a href={`/w/${workspace.slug}/c/${room.id}`} onClick={() => take(room)}>
                  {room.kind === "dm" ? <Icon name="chat" size={15} /> : <ChannelMark kind={room.kind} />}
                  <span>{room.kind === "dm" ? room.peerName : room.name}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Plaza>
  );
}
