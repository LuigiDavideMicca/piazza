import { useEffect, useState, type DragEvent, type ReactNode } from "react";
import { apiFetch, href } from "borgo-framework";
import type { Channel, SidebarSection } from "@/.borgo/api-types";
import { ChannelMark, ConfirmButton, Icon, Tile } from "@/components/bits";
import { refused, useT } from "@/lib/i18n";
import { byTouch } from "@/lib/viewport";

// The rooms of the sidebar as this person arranged them: what they keep at
// the top, the sections they made - in their order, folded or open, a room
// dragged in or moved from the room's own header - and then everything
// else, by kind. A section is theirs alone, kept by the server and drawn
// again in each of their tabs when it changes.

const DRAGGED = "application/x-piazza-room";
export const MAX_SECTIONS = 50;

type Props = {
  slug: string;
  live: Channel[];
  sections: SidebarSection[];
  setSections: (change: (now: SidebarSection[]) => SidebarSection[]) => void;
  active?: number | string;
  online: Set<number>;
  away?: Set<number>;
};

export function RoomLists({ slug, live, sections, setSections, active, online, away }: Props) {
  const t = useT();
  const [error, setError] = useState("");
  const [menu, setMenu] = useState(0);
  const [renaming, setRenaming] = useState(0);
  const [adding, setAdding] = useState(false);
  const [dragging, setDragging] = useState(0);
  // where a dragged room would land: a section, 0 for out of every section
  const [over, setOver] = useState<{ section: number; before: number } | null>(null);

  const byId = new Map(live.map((c) => [c.id, c]));
  const placed = new Set(sections.flatMap((s) => s.rooms ?? []));
  const rest = live.filter((c) => !placed.has(c.id));
  const others = rest.filter((c) => !c.starred);
  const groups: [string, Channel[]][] = [
    ["Rooms", others.filter((c) => c.kind === "public")],
    ["Behind closed doors", others.filter((c) => c.kind === "private")],
    ["Face to face", others.filter((c) => c.kind === "dm")],
  ];
  const starred = rest.filter((c) => c.starred);

  async function call(url: string, method: string, body?: unknown) {
    setError("");
    const res = await apiFetch(url, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).catch(() => null);
    if (!res) {
      setError(t("the connection dropped"));
      return null;
    }
    if (!res.ok) {
      const said = await res.json().catch(() => null);
      setError(said?.error ?? t("that did not work"));
      return null;
    }
    return res.json().catch(() => ({}));
  }

  async function create(name: string) {
    const made: SidebarSection | null = await call(`/api/w/${slug}/sections`, "POST", { name });
    if (!made) return false;
    setSections((now) => (now.some((s) => s.id === made.id) ? now : [...now, { ...made, rooms: [] }]));
    setAdding(false);
    return true;
  }

  async function rename(id: number, name: string) {
    if (await call(`/api/w/${slug}/sections/${id}`, "PATCH", { name })) {
      setSections((now) => now.map((s) => (s.id === id ? { ...s, name: name.trim() } : s)));
      setRenaming(0);
    }
  }

  function fold(section: SidebarSection) {
    const collapsed = !section.collapsed;
    setSections((now) => now.map((s) => (s.id === section.id ? { ...s, collapsed } : s)));
    call(`/api/w/${slug}/sections/${section.id}`, "PATCH", { collapsed });
  }

  function remove(id: number) {
    setMenu(0);
    setSections((now) => now.filter((s) => s.id !== id));
    call(`/api/w/${slug}/sections/${id}`, "DELETE");
  }

  function shift(id: number, by: number) {
    const order = sections.map((s) => s.id);
    const at = order.indexOf(id);
    const to = at + by;
    if (at < 0 || to < 0 || to >= order.length) return;
    [order[at], order[to]] = [order[to], order[at]];
    setSections((now) => order.map((o) => now.find((s) => s.id === o)!).filter(Boolean));
    call(`/api/w/${slug}/sections`, "PUT", { order });
  }

  // a room into a section, before one of its rooms or at its end; section 0
  // takes it out of every one
  function move(room: number, section: number, before = 0) {
    setSections((now) =>
      now.map((s) => {
        const without = (s.rooms ?? []).filter((r) => r !== room);
        if (s.id !== section) return { ...s, rooms: without };
        const at = before ? without.indexOf(before) : -1;
        return { ...s, rooms: at < 0 ? [...without, room] : [...without.slice(0, at), room, ...without.slice(at)] };
      }),
    );
    call(`/api/w/${slug}/channels/${room}/section`, "PUT", { section, before });
  }

  // dragging, where there is a mouse: a finger moves a room from its header.
  // Asked of the browser once the page is in it: the server knows no pointer
  const [draggable, setDraggable] = useState(true);
  useEffect(() => setDraggable(!byTouch()), []);
  const dragOver = (section: number, before = 0) => (e: DragEvent) => {
    if (!dragging || !e.dataTransfer.types.includes(DRAGGED)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    if (over?.section !== section || over.before !== before) setOver({ section, before });
  };
  const drop = (section: number, before = 0) => (e: DragEvent) => {
    const room = Number(e.dataTransfer.getData(DRAGGED));
    e.preventDefault();
    e.stopPropagation();
    setOver(null);
    setDragging(0);
    if (!room || room === before) return;
    const from = sections.find((s) => (s.rooms ?? []).includes(room))?.id ?? 0;
    if (section === 0 && from === 0) return;
    move(room, section, before);
  };

  function row(c: Channel, section: number) {
    return (
      <li
        key={c.id}
        className={over && over.section === section && over.before === c.id ? "drop-before" : undefined}
        onDragOver={section ? dragOver(section, c.id) : undefined}
        onDrop={section ? drop(section, c.id) : undefined}
      >
        <a
          href={href("/w/[slug]/c/[channel]", { slug, channel: c.id })}
          draggable={draggable}
          onDragStart={(e) => {
            e.dataTransfer.setData(DRAGGED, String(c.id));
            e.dataTransfer.effectAllowed = "move";
            setDragging(c.id);
          }}
          onDragEnd={() => {
            setDragging(0);
            setOver(null);
          }}
          aria-current={active === c.id ? "page" : undefined}
          className={`row${active === c.id ? " current" : ""}${c.muted ? (c.mentions > 0 ? " unread muted" : " muted") : c.unread > 0 ? " unread" : ""}${dragging === c.id ? " dragged" : ""}`}
        >
          {c.kind === "dm" ? <Tile id={c.peerId} name={c.peerName} src={c.peerAvatar} size="sm" online={online.has(c.peerId)} away={away?.has(c.peerId)} /> : <ChannelMark kind={c.kind} />}
          <span className="row-name">{c.kind === "dm" ? c.peerName : c.name}</span>
          {/* what a badge counts is said in words to whoever cannot see it */}
          {c.mentions > 0 ? (
            <span className="badge mention">
              @{c.mentions > 99 ? "99+" : c.mentions}
              <span className="sr-only"> {t("naming you")}</span>
            </span>
          ) : c.muted ? (
            <span className="row-mark" title={c.notify === "nothing" ? t("Never rings") : t("Rings only when you are named")}>
              <Icon name="mute" size={14} />
              <span className="sr-only">{c.notify === "nothing" ? t("Never rings") : t("Rings only when you are named")}</span>
            </span>
          ) : c.unread > 0 ? (
            <span className="badge">
              {c.unread > 99 ? "99+" : c.unread}
              <span className="sr-only"> {t("unread")}</span>
            </span>
          ) : null}
        </a>
      </li>
    );
  }

  // a plain group: dropping a room on it takes the room out of its section
  function plain(label: string, list: Channel[], key: string): ReactNode {
    const target = dragging > 0 && placed.has(dragging);
    if (list.length === 0 && !target) return null;
    return (
      <section key={key} className={target && over?.section === 0 ? "side-drop over" : target ? "side-drop" : undefined} onDragOver={target ? dragOver(0) : undefined} onDrop={target ? drop(0) : undefined}>
        <h2>{t(label)}</h2>
        <ul>{list.map((c) => row(c, 0))}</ul>
      </section>
    );
  }

  return (
    <>
      {error && (
        <p className="error side-error" role="alert">
          {refused(t, error)}
        </p>
      )}
      {plain("Kept at the top", starred, "starred")}
      {sections.map((s, i) => {
        const rooms = (s.rooms ?? []).map((id) => byId.get(id)).filter((c): c is Channel => Boolean(c));
        // folded, a section still shows the room open now and what waits in it
        const shown = s.collapsed ? rooms.filter((c) => active === c.id || c.mentions > 0 || (!c.muted && c.unread > 0)) : rooms;
        const waiting = rooms.reduce((sum, c) => sum + (c.muted ? c.mentions : c.unread), 0);
        return (
          <section
            key={s.id}
            className={`side-section${over?.section === s.id && !over.before ? " over" : ""}`}
            aria-label={s.name}
            onDragOver={dragOver(s.id)}
            onDrop={drop(s.id)}
          >
            {renaming === s.id ? (
              <NameForm
                initial={s.name}
                label={t("Name of the section")}
                onSave={(name) => rename(s.id, name)}
                onCancel={() => setRenaming(0)}
              />
            ) : (
              <div className="side-head">
                <h2>
                  <button type="button" className="side-fold" aria-expanded={!s.collapsed} onClick={() => fold(s)}>
                    <Icon name="chevron" size={12} />
                    <span>{s.name}</span>
                    {s.collapsed && waiting > 0 && <span className="badge">{waiting > 99 ? "99+" : waiting}</span>}
                  </button>
                </h2>
                <button
                  type="button"
                  className="ghost side-more"
                  aria-label={t("Options of the section {section}", { section: s.name })}
                  aria-expanded={menu === s.id}
                  onClick={() => setMenu(menu === s.id ? 0 : s.id)}
                >
                  <Icon name="more" size={16} />
                </button>
              </div>
            )}
            {menu === s.id && (
              <div className="side-menu">
                <button type="button" className="ghost" onClick={() => (setMenu(0), setRenaming(s.id))}>
                  <Icon name="pencil" size={14} /> {t("Rename")}
                </button>
                <button type="button" className="ghost" disabled={i === 0} onClick={() => shift(s.id, -1)}>
                  <Icon name="up" size={14} /> {t("Move up")}
                </button>
                <button type="button" className="ghost" disabled={i === sections.length - 1} onClick={() => shift(s.id, 1)}>
                  <Icon name="down" size={14} /> {t("Move down")}
                </button>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    remove(s.id);
                  }}
                >
                  <ConfirmButton sure={t("yes, delete it: its rooms go back where they were")}>
                    <Icon name="trash" size={14} /> {t("Delete the section")}
                  </ConfirmButton>
                </form>
              </div>
            )}
            <ul>{shown.map((c) => row(c, s.id))}</ul>
            {!s.collapsed && rooms.length === 0 && <p className="quiet pad side-empty">{draggable ? t("Drag a room here, or move it from its header.") : t("Move a room here from its header.")}</p>}
          </section>
        );
      })}
      {groups.map(([label, list]) => plain(label, list, label))}
      <div className="side-add">
        {adding ? (
          <NameForm label={t("Name of the new section")} onSave={create} onCancel={() => setAdding(false)} />
        ) : (
          sections.length < MAX_SECTIONS && (
            <button type="button" className="ghost" onClick={() => setAdding(true)}>
              <Icon name="plus" size={14} /> {t("New section")}
            </button>
          )
        )}
      </div>
    </>
  );
}

function NameForm({ initial = "", label, onSave, onCancel }: { initial?: string; label: string; onSave: (name: string) => unknown; onCancel: () => void }) {
  const t = useT();
  const [name, setName] = useState(initial);
  return (
    <form
      className="side-name"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onSave(name);
      }}
    >
      <input
        value={name}
        autoFocus
        maxLength={40}
        required
        aria-label={label}
        placeholder={t("Clients, Team…")}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
      />
      <button type="submit" className="button small">
        {t("Save")}
      </button>
      <button type="button" className="ghost" onClick={onCancel}>
        {t("Cancel")}
      </button>
    </form>
  );
}
