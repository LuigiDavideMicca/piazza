import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { apiFetch, CsrfField, subscribe, type Session } from "borgo-framework";
import type { Channel, Presence, WorkspaceView } from "@/.borgo/api-types";
import { ChannelMark, Icon, Tile } from "@/components/bits";
import { Sky, Skyline } from "@/components/Skyline";

const BEAT = 20_000;

export async function logout() {
  await apiFetch("/api/logout", { method: "POST" });
  location.assign("/");
}

export function PhaseSwitch() {
  const [mode, setMode] = useState("auto");
  useEffect(() => setMode(window.piazzaPhase?.get() ?? "auto"), []);
  const next = () => {
    const modes = window.piazzaPhase?.modes ?? ["auto"];
    const to = modes[(modes.indexOf(mode) + 1) % modes.length];
    window.piazzaPhase?.set(to);
    setMode(to);
  };
  return (
    <button type="button" className="ghost phase-switch" onClick={next} title="The hour the square keeps">
      <Icon name="sun" size={16} />
      <span>{mode === "auto" ? "local hour" : mode}</span>
    </button>
  );
}

// The frame around every page of a workspace. A layout cannot do this job:
// it receives no data, so each page loads the view and hands it here.
export function Shell({
  view,
  me,
  active,
  children,
}: {
  view: WorkspaceView;
  me: Session;
  active?: number | "rooms" | "people" | "search";
  children: ReactNode;
}) {
  const slug = view.workspace.slug;
  const [channels, setChannels] = useState(view.channels ?? []);
  const [members, setMembers] = useState(view.members ?? []);
  const [online, setOnline] = useState<number[]>(view.online ?? []);
  const [ringing, setRinging] = useState(false);
  const [open, setOpen] = useState(false);
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    setChannels(view.channels ?? []);
    setMembers(view.members ?? []);
    setOnline((now) => (now.length ? now : (view.online ?? [])));
  }, [view]);

  useEffect(() => setOpen(false), [active]);

  useEffect(() => {
    let gone = false;
    const refresh = async () => {
      const res = await fetch(`/api/w/${slug}`);
      if (gone) return;
      // shown the door while the page was open
      if (res.status === 404 || res.status === 401) return location.assign("/app");
      if (!res.ok) return;
      const fresh: WorkspaceView = await res.json();
      setChannels(fresh.channels ?? []);
      setMembers(fresh.members ?? []);
    };
    const ring = () => {
      setRinging(true);
      setTimeout(() => !gone && setRinging(false), 2400);
    };
    const mine = subscribe(`user:${me.userId}`, (event, data) => {
      if (event === "changed" && data.workspace === slug) refresh();
      if (event === "read") setChannels((list) => list.map((c) => (c.id === data.channelId ? { ...c, unread: 0, mentions: 0 } : c)));
      if (event === "activity" && data.workspace === slug) {
        const reading = activeRef.current === data.channelId && document.visibilityState === "visible";
        if (reading) return;
        ring();
        setChannels((list) => {
          if (!list.some((c) => c.id === data.channelId)) {
            refresh();
            return list;
          }
          return list.map((c) =>
            c.id === data.channelId ? { ...c, unread: c.unread + 1, mentions: c.mentions + (data.mention ? 1 : 0) } : c,
          );
        });
      }
    });
    const everyone = subscribe(`workspace:${view.workspace.id}`, (event, data) => {
      if (event === "presence") setOnline(data.online ?? []);
      if (event === "changed") refresh();
    });
    const beat = async () => {
      if (document.visibilityState !== "visible") return;
      const res = await apiFetch(`/api/w/${slug}/presence`, { method: "POST" });
      if (res.ok && !gone) setOnline(((await res.json()) as Presence).online ?? []);
    };
    beat();
    const timer = setInterval(beat, BEAT);
    document.addEventListener("visibilitychange", beat);
    return () => {
      gone = true;
      mine.close();
      everyone.close();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", beat);
    };
  }, [slug, view.workspace.id, me.userId]);

  const here = useMemo(() => new Set(online), [online]);
  const villagers = useMemo(
    () => members.map((m) => ({ id: m.id, name: m.displayName, online: here.has(m.id) })),
    [members, here],
  );
  const live = channels.filter((c) => !c.archived);
  const groups: [string, Channel[]][] = [
    ["Rooms", live.filter((c) => c.kind === "public")],
    ["Behind closed doors", live.filter((c) => c.kind === "private")],
    ["Face to face", live.filter((c) => c.kind === "dm")],
  ];
  const canTalk = view.workspace.role !== "guest";
  const dmWith = new Map(channels.filter((c) => c.kind === "dm").map((c) => [c.peerId, c]));

  return (
    <div className={open ? "shell nav-open" : "shell"}>
      <header className="horizon">
        <Sky />
        <Skyline people={villagers} ringing={ringing} />
        <div className="horizon-title">
          <button type="button" className="ghost nav-toggle" onClick={() => setOpen(!open)} aria-label="Rooms and people" aria-expanded={open}>
            <Icon name={open ? "close" : "menu"} />
          </button>
          <a href={`/w/${slug}`} className="inscription">
            {view.workspace.name}
          </a>
          <span className="headcount">
            <span className="lamp lit" /> {villagers.filter((v) => v.online).length} in the square
          </span>
        </div>
      </header>

      <nav className="portico" aria-label="Workspace">
        <form method="get" action={`/w/${slug}/search`} className="search" role="search">
          <Icon name="search" size={16} />
          <input name="q" type="search" placeholder="Search the square" aria-label="Search messages" minLength={2} required />
        </form>

        <div className="portico-links">
          <a href={`/w/${slug}/rooms`} className={active === "rooms" ? "row current" : "row"}>
            <Icon name="door" size={16} /> All rooms
          </a>
          <a href={`/w/${slug}/people`} className={active === "people" ? "row current" : "row"}>
            <Icon name="people" size={16} /> People
          </a>
        </div>

        {groups.map(([label, list]) =>
          list.length === 0 ? null : (
            <section key={label}>
              <h2>{label}</h2>
              <ul>
                {list.map((c) => (
                  <li key={c.id}>
                    <a href={`/w/${slug}/c/${c.id}`} className={`row${active === c.id ? " current" : ""}${c.unread > 0 ? " unread" : ""}`}>
                      {c.kind === "dm" ? <Tile id={c.peerId} name={c.peerName} size="sm" online={here.has(c.peerId)} /> : <ChannelMark kind={c.kind} />}
                      <span className="row-name">{c.kind === "dm" ? c.peerName : c.name}</span>
                      {c.mentions > 0 ? <span className="badge mention">@{c.mentions}</span> : c.unread > 0 ? <span className="badge">{c.unread > 99 ? "99+" : c.unread}</span> : null}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ),
        )}
        {live.length === 0 && <p className="quiet pad">No room is open to you yet. An admin can add you to one.</p>}

        <section>
          <h2>In the square</h2>
          <ul>
            {members
              .filter((m) => m.id !== me.userId)
              .sort((a, b) => Number(here.has(b.id)) - Number(here.has(a.id)))
              .map((m) => {
                const existing = dmWith.get(m.id);
                const inner = (
                  <>
                    <Tile id={m.id} name={m.displayName} size="sm" online={here.has(m.id)} />
                    <span className="row-name">{m.displayName}</span>
                    {m.role !== "member" && <span className={`role role-${m.role}`}>{m.role}</span>}
                  </>
                );
                if (existing) {
                  return (
                    <li key={m.id}>
                      <a href={`/w/${slug}/c/${existing.id}`} className="row person">
                        {inner}
                      </a>
                    </li>
                  );
                }
                if (!canTalk) {
                  return (
                    <li key={m.id}>
                      <span className="row person">{inner}</span>
                    </li>
                  );
                }
                return (
                  <li key={m.id}>
                    <form method="post" action={`/w/${slug}/people`}>
                      <CsrfField />
                      <input type="hidden" name="intent" value="dm" />
                      <input type="hidden" name="userId" value={m.id} />
                      <button type="submit" className="row person" title={`Talk to ${m.displayName} face to face`}>
                        {inner}
                      </button>
                    </form>
                  </li>
                );
              })}
          </ul>
          {members.length < 2 && (
            <p className="quiet pad">
              Nobody else yet. <a href={`/w/${slug}/people`}>Invite someone</a>.
            </p>
          )}
        </section>

        <footer className="portico-foot">
          <div className="me">
            <Tile id={me.userId} name={me.displayName} size="sm" online />
            <span className="row-name">
              {me.displayName}
              <small>{view.workspace.role}</small>
            </span>
          </div>
          <div className="foot-actions">
            <PhaseSwitch />
            <a href="/app" className="ghost" title="All your workspaces">
              <Icon name="arrow" size={16} />
              <span>workspaces</span>
            </a>
            <button type="button" className="ghost" onClick={logout}>
              log out
            </button>
          </div>
        </footer>
      </nav>

      <div className="scrim" onClick={() => setOpen(false)} />
      <div className="stage">{children}</div>
    </div>
  );
}
