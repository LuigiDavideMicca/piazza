import { Shortcuts } from "@/components/Shortcuts";
import { parts, useT } from "@/lib/i18n";
import { setNotifications, wantsNotifications } from "@/lib/push";
import { keep, kept, type KeptView } from "@/lib/kept";
import { leave, rememberWorkspace, saidRead } from "@/lib/launch";
import { chime } from "@/lib/sound";
import { reading } from "@/lib/threads";
import { useVisualViewport } from "@/lib/viewport";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { apiFetch, navigate, subscribe, type Session, href } from "borgo-framework";
import type { Channel, Presence, SidebarSection, WorkspaceView } from "@/.borgo/api-types";
import { ChannelMark, Icon, SkipLink, Tile } from "@/components/bits";
import { useHeldFocus } from "@/components/EmojiPicker";
import { ProfileCard } from "@/components/ProfileCard";
import { RoomLists } from "@/components/Sections";
import { heardDraft } from "@/lib/drafts";
import { Sky, Skyline } from "@/components/Skyline";
import { lookOf, showLook } from "@/lib/look";
import { VoiceBar, VoiceDock } from "@/components/Voice";
import { heardRing } from "@/lib/voice";

// what the layout loaded for the frame, for the pages inside it: who is
// here, which rooms, what this person may do
const FrameContext = createContext<{ view: WorkspaceView; me: Session } | null>(null);
export const FrameProvider = FrameContext.Provider;
export function useFrame() {
  const frame = useContext(FrameContext);
  if (!frame) throw new Error("useFrame is for pages under pages/w/[slug]/, inside the workspace layout");
  return frame;
}

// the sections of the sidebar as they are now, changed in this tab or
// another: a room's header offers them, and must not wait for a reload
const SectionsContext = createContext<SidebarSection[] | null>(null);
export const useSections = () => useContext(SectionsContext);

// any page inside the frame can show somebody's card
const ProfileContext = createContext<(userId: number) => void>(() => {});
export const useProfile = () => useContext(ProfileContext);

// whether this browser notifies: lib/push.ts keeps it
export { setNotifications, wantsNotifications };

// Ctrl+K: every room and person, one keystroke away
function Switcher({ slug, channels, onClose }: { slug: string; channels: Channel[]; onClose: () => void }) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [pick, setPick] = useState(0);
  const q = query.trim().toLowerCase();
  const found = channels
    .filter((c) => !c.archived && (c.kind === "dm" ? c.peerName : c.name).toLowerCase().includes(q))
    .sort((a, b) => b.unread - a.unread)
    .slice(0, 9);
  // as a clicked link would: the frame stays, and a call that is on goes on
  const go = (c: Channel | undefined) => {
    if (!c) return;
    onClose();
    navigate(`/w/${slug}/c/${c.id}`);
  };
  // the keyboard stays inside while it is open, and goes back where it was
  const box = useRef<HTMLDivElement>(null);
  useHeldFocus(box);
  // the room the arrows are on is the one a screen reader is told of: the
  // field is a combobox, the list its listbox
  const option = (id: number) => `switch-${id}`;
  return (
    <div className="profile-scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="switcher" role="dialog" aria-modal="true" aria-label={t("Go to a room or a person")} ref={box}>
        <input
          value={query}
          autoFocus
          role="combobox"
          aria-expanded={found.length > 0}
          aria-controls="switch-list"
          aria-autocomplete="list"
          aria-activedescendant={found[pick] ? option(found[pick].id) : undefined}
          placeholder={t("Go to a room or a person…")}
          aria-label={t("Go to")}
          onChange={(e) => {
            setQuery(e.target.value);
            setPick(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            if (e.key === "ArrowDown") (e.preventDefault(), setPick((pick + 1) % Math.max(1, found.length)));
            if (e.key === "ArrowUp") (e.preventDefault(), setPick((pick + found.length - 1) % Math.max(1, found.length)));
            if (e.key === "Enter") go(found[pick]);
          }}
        />
        <ul id="switch-list" role="listbox" aria-label={t("Rooms and people")}>
          {found.map((c, i) => (
            <li key={c.id} role="presentation">
              <a
                id={option(c.id)}
                role="option"
                aria-selected={i === pick}
                href={href("/w/[slug]/c/[channel]", { slug, channel: c.id })}
                className={i === pick ? "row current" : "row"}
                onClick={onClose}
              >
                {c.kind === "dm" ? <Tile id={c.peerId} name={c.peerName} src={c.peerAvatar} size="sm" /> : <ChannelMark kind={c.kind} />}
                <span className="row-name">{c.kind === "dm" ? c.peerName : c.name}</span>
                {c.unread > 0 && <span className="badge">{c.unread > 99 ? "99+" : c.unread}</span>}
              </a>
            </li>
          ))}
        </ul>
        {found.length === 0 && (
          <p className="quiet pad" role="status">
            {t("Nothing by that name.")}
          </p>
        )}
      </div>
    </div>
  );
}

const BEAT = 20_000;
// a page nobody has touched for this long says its person is away
const IDLE_AFTER = 5 * 60_000;

// this page's own name among the pages its person has open: presence is
// counted by page, so that one put away does not take the others with it
const tabName = () => {
  try {
    let name = sessionStorage.getItem("piazza-tab");
    if (!name) {
      name = Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
      sessionStorage.setItem("piazza-tab", name);
    }
    return name;
  } catch {
    return "tab";
  }
};

export async function logout() {
  // while the session still stands: the server forgets where to write to
  // this browser, and this browser what it kept of its person
  await leave().catch(() => {});
  await apiFetch("/api/logout", { method: "POST" }).catch(() => null);
  location.assign("/");
}

// the rooms as they are now, kept for the day there is no connection:
// public/offline.js shows them. Names and counts, nothing that was said
async function rememberView(slug: string, name: string, channels: Channel[]) {
  const views = (await kept<Record<string, KeptView>>("views").catch(() => undefined)) ?? {};
  views[slug] = {
    slug,
    name,
    at: Date.now(),
    rooms: channels
      .filter((c) => !c.archived)
      .slice(0, 300)
      .map((c) => ({ id: c.id, name: c.kind === "dm" ? c.peerName : c.name, kind: c.kind, unread: c.unread, mentions: c.mentions })),
  };
  await keep("views", views).catch(() => {});
}

export function PhaseSwitch() {
  const t = useT();
  const [mode, setMode] = useState("auto");
  useEffect(() => setMode(window.piazzaPhase?.get() ?? "auto"), []);
  const next = () => {
    const modes = window.piazzaPhase?.modes ?? ["auto"];
    const to = modes[(modes.indexOf(mode) + 1) % modes.length];
    window.piazzaPhase?.set(to);
    setMode(to);
  };
  return (
    <button type="button" className="ghost phase-switch" onClick={next} title={t("The hour the square keeps")}>
      <Icon name="sun" size={16} />
      <span>{mode === "auto" ? t("local hour") : mode}</span>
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
  active?: number | "rooms" | "people" | "search" | "settings" | "inbox" | "threads" | "saved" | "later" | "files" | "statistics" | "reports" | "tokens";
  children: ReactNode;
}) {
  const t = useT();
  const slug = view.workspace.slug;
  const [channels, setChannels] = useState(view.channels ?? []);
  // named in a public room this person left: on no row of the list below
  const [elsewhere, setElsewhere] = useState(view.namedElsewhere ?? 0);
  const [members, setMembers] = useState(view.members ?? []);
  // the sections this person made of the sidebar: theirs, in their order
  const [sections, setSections] = useState(view.sections ?? []);
  const [online, setOnline] = useState<number[]>(view.online ?? []);
  // who of them has not touched piazza for a while
  const [away, setAway] = useState<number[]>(view.away ?? []);
  // what waits in the threads this person follows: beside the rooms, not in them
  const [threads, setThreads] = useState(view.threads ?? { unread: 0, mentions: 0 });
  const [ringing, setRinging] = useState(false);
  const [open, setOpen] = useState(false);
  const [card, setCard] = useState(0);
  const [switching, setSwitching] = useState(false);
  const [keys, setKeys] = useState(false);
  const activeRef = useRef(active);
  const channelsRef = useRef(channels);
  channelsRef.current = channels;
  activeRef.current = active;

  useEffect(() => {
    setChannels(view.channels ?? []);
    setMembers(view.members ?? []);
    setSections(view.sections ?? []);
    setElsewhere(view.namedElsewhere ?? 0);
    setThreads(view.threads ?? { unread: 0, mentions: 0 });
    setOnline((now) => (now.length ? now : (view.online ?? [])));
  }, [view]);

  useEffect(() => {
    setOpen(false);
    setCard(0);
    setSwitching(false);
  }, [active]);

  // the drawer of a narrow screen: opened, the keyboard is taken into it and
  // Escape puts it away; closed, the keyboard is handed back to its button
  const drawer = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      drawer.current?.querySelector<HTMLElement>(".portico-close")?.focus();
      const key = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && setOpen(false);
      document.addEventListener("keydown", key);
      return () => document.removeEventListener("keydown", key);
    }
    if (wasOpen.current && drawer.current?.contains(document.activeElement)) toggle.current?.focus();
    wasOpen.current = false;
  }, [open]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSwitching((now) => !now);
      }
      // ? from anywhere that is not a place to type
      const typing = (e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]");
      if (e.key === "?" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setKeys(true);
      }
      // the key other chats read everything with
      if (e.key === "Escape" && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        readAllRef.current();
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);

  // the tab says how much is waiting; the runtime owns the title, so the
  // count is put in front of whatever it last wrote
  // a muted room waits in silence: only a mention there is worth the tab's attention
  // (that this browser can still be reached when closed is asked at every
  // launch, on any page: lib/launch.ts)
  // the rooms as they are, for the offline page: a moment after they settle
  useEffect(() => {
    const timer = setTimeout(() => void rememberView(slug, view.workspace.name, channels), 1500);
    return () => clearTimeout(timer);
  }, [slug, view.workspace.name, channels]);
  // what a notification of this page says: as much as this person, the
  // workspace and the instance allow (api/telling.go)
  const detailRef = useRef(view.notifyDetail ?? "full");
  detailRef.current = view.notifyDetail ?? "full";
  // reminders that rang while this frame was open
  const [rung, setRung] = useState(0);
  useEffect(() => {
    if (active === "later") setRung(0);
  }, [active]);
  // where this person was named or called and has not read yet, in a room
  // - one they left too, where only their name reaches them - or in a thread. An answer that names nobody waits among the threads: an
  // answer is counted in one of the two, never in both
  const named = channels.reduce((sum, c) => sum + (c.archived ? 0 : c.mentions), 0) + threads.mentions + elsewhere;
  const waiting = channels.reduce((sum, c) => sum + (c.archived ? 0 : c.muted ? c.mentions : c.unread), 0) + threads.unread + threads.mentions;
  // every room and every thread read at once: drawn read now, and the
  // server's answer (and the other tabs) brings the counts it has
  const anything = waiting > 0 || named > 0 || channels.some((c) => c.unread > 0);
  const [readingAll, setReadingAll] = useState(false);
  const readAll = async () => {
    if (readingAll) return;
    setReadingAll(true);
    const res = await apiFetch(`/api/w/${slug}/read`, { method: "POST" }).catch(() => null);
    setReadingAll(false);
    if (!res?.ok) return;
    setChannels((list) => list.map((c) => ({ ...c, unread: 0, mentions: 0 })));
    setThreads({ unread: 0, mentions: 0 });
    setElsewhere(0);
    saidRead();
  };
  const readAllRef = useRef(readAll);
  readAllRef.current = readAll;
  useEffect(() => {
    const bare = document.title.replace(/^\(\d+\+?\) /, "");
    document.title = waiting > 0 ? `(${waiting > 99 ? "99+" : waiting}) ${bare}` : bare;
  }, [waiting, active]);
  // the number on the app's icon follows what rings, as it arrives: on a
  // desk the app's window stays in sight behind others, and no push comes
  // to set it while a page is open (lib/launch.ts asks the server)
  const ringsHere = named + channels.reduce((sum, c) => sum + (c.kind === "dm" && !c.muted && !c.archived ? c.unread : 0), 0);
  const rangBefore = useRef(ringsHere);
  useEffect(() => {
    if (rangBefore.current !== ringsHere) saidRead();
    rangBefore.current = ringsHere;
  }, [ringsHere]);
  // the workspace the shortcuts on the app's icon open (pages/open.tsx)
  useEffect(() => rememberWorkspace(slug), [slug]);

  useEffect(() => {
    let gone = false;
    // two changes close together ask twice, and the answers may come back
    // the other way round: only the latest question's answer is drawn
    let asked = 0;
    const refresh = async () => {
      const mine = (asked += 1);
      // a server that is restarting answers nothing: the next event asks again
      const res = await fetch(`/api/w/${slug}`).catch(() => null);
      if (gone || !res || mine !== asked) return;
      // shown the door while the page was open
      if (res.status === 404 || res.status === 401) return location.assign("/app");
      if (!res.ok) return;
      const fresh: WorkspaceView = await res.json();
      if (mine !== asked) return;
      setChannels(fresh.channels ?? []);
      setMembers(fresh.members ?? []);
      setSections(fresh.sections ?? []);
      setElsewhere(fresh.namedElsewhere ?? 0);
      setThreads(fresh.threads ?? { unread: 0, mentions: 0 });
    };
    const ring = () => {
      setRinging(true);
      setTimeout(() => !gone && setRinging(false), 2400);
      // and a sound, for whoever turned it on
      chime();
    };
    // a notification of this page, saying no more than it may
    const tell = (title: string, tag: string, to: string, hard = false) => {
      if (!wantsNotifications()) return;
      const hidden = detailRef.current === "hidden";
      // chrome on android has the permission and throws on the constructor
      try {
        const note = new Notification(hidden ? "piazza" : title, { body: hidden ? t("Something new is waiting for you") : view.workspace.name, icon: "/logo.svg", tag });
        note.onclick = () => {
          window.focus();
          if (hard) location.assign(to);
          else navigate(to);
        };
      } catch {}
    };
    const mine = subscribe(`user:${me.userId}`, (event, data) => {
      // the room open beside the sidebar hears what concerns its threads from
      // here, on this socket: a second socket on the same topic would carry
      // every word said to this person twice
      if (event === "thread-activity" || event === "thread-read" || event === "read-all") {
        window.dispatchEvent(new CustomEvent("piazza:own", { detail: { event, data } }));
      }
      if (event === "changed" && data.workspace === slug) refresh();
      // a draft changed on another device or tab, or where drafts are kept:
      // the composers on this page hear it from here, on this socket
      if (event === "draft" || event === "drafts") heardDraft(event, data);
      // how piazza looks was chosen in another tab or on another device: here too, now
      if (event === "look") showLook(lookOf(data));
      if (event === "reminder" && data.workspace === slug) {
        ring();
        setRung((n) => n + 1);
        tell((detailRef.current === "full" && data.note) || t("A reminder"), `piazza-reminder-${data.id}`, `/w/${slug}/later`);
      }
      // somebody is calling, face to face: lib/voice.ts shows it and rings
      if (event === "voice-ring") {
        heardRing(data);
        if (data.ringing) ring();
        if (data.ringing && document.visibilityState !== "visible") tell(t("{name} is calling you", { name: data.fromName }), `piazza-voice-${data.channelId}`, `/w/${data.workspace}/c/${data.channelId}`);
      }
      if (event === "read") {
        // a room that is not on the list was read from outside: what named
        // this person there is asked again
        if (!channelsRef.current.some((c) => c.id === data.channelId)) refresh();
        setChannels((list) => list.map((c) => (c.id === data.channelId ? { ...c, unread: 0, mentions: 0 } : c)));
        // less waits: the number on the app's icon follows
        saidRead();
      }
      // a thread was read, here or in another tab, or every room at once:
      // what waits is asked again
      if ((event === "thread-read" || event === "read-all") && data.workspace === slug) {
        refresh();
        saidRead();
      }
      if (event === "thread-activity" && data.workspace === slug) {
        // the thread is open before this person's eyes: it is being read
        if (reading.root === data.rootId && document.visibilityState === "visible") return;
        const room = channelsRef.current.find((c) => c.id === data.channelId);
        if (room?.archived) return;
        // counted either way; rung as the room it is in is set to ring
        const hushed = data.quiet || room?.notify === "nothing" || (Boolean(room?.muted) && !data.mention);
        if (!hushed) ring();
        if (!hushed && document.visibilityState !== "visible") {
          tell(
            data.mention ? t("You were mentioned in #{room}", { room: room?.name ?? t("a room") }) : t("An answer in a conversation you follow"),
            `piazza-thread-${data.rootId}`,
            `/w/${slug}/c/${data.channelId}#t-${data.rootId}`,
            true,
          );
        }
        setThreads((now) => (data.mention ? { ...now, mentions: now.mentions + 1 } : { ...now, unread: now.unread + 1 }));
      }
      if (event === "activity" && data.workspace === slug) {
        const reading = activeRef.current === data.channelId && document.visibilityState === "visible";
        if (reading) return;
        const room = channelsRef.current.find((c) => c.id === data.channelId);
        // counted either way; rung by what the room is set to, and not at
        // all while this person asked for quiet
        const hushed = data.quiet || room?.notify === "nothing" || (Boolean(room?.muted) && !data.mention);
        if (!hushed) ring();
        if (!hushed && (data.mention || room?.kind === "dm") && document.visibilityState !== "visible") {
          tell(
            room?.kind === "dm" ? t("{name} wrote to you", { name: room.peerName }) : t("You were mentioned in #{room}", { room: room?.name ?? t("a room") }),
            `piazza-${data.channelId}`,
            `/w/${slug}/c/${data.channelId}`,
          );
        }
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
      if (event === "presence") {
        setOnline(data.online ?? []);
        setAway(data.away ?? []);
      }
      if (event === "changed") refresh();
    });
    // Here, as this page: looked at and touched lately, or looked at and
    // left alone for a while, or put away - said at once, so that what is
    // for this person goes to their pocket the moment they leave
    const tab = tabName();
    let touched = Date.now();
    let saidIdle = false;
    const say = (body: { tab: string; idle?: boolean; gone?: boolean }, last = false) =>
      apiFetch(`/api/w/${slug}/presence`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), keepalive: last }).catch(() => null);
    const beat = async () => {
      if (document.visibilityState !== "visible") return;
      saidIdle = Date.now() - touched > IDLE_AFTER;
      const res = await say({ tab, idle: saidIdle });
      if (res?.ok && !gone) {
        const now = (await res.json()) as Presence;
        setOnline(now.online ?? []);
        setAway(now.away ?? []);
      }
    };
    const seen = () => {
      if (document.visibilityState === "visible") {
        touched = Date.now();
        beat();
      } else void say({ tab, gone: true }, true);
    };
    const leaving = () => void say({ tab, gone: true }, true);
    const touch = () => {
      touched = Date.now();
      // back after a while: said now, not at the next beat
      if (saidIdle) beat();
    };
    beat();
    const timer = setInterval(beat, BEAT);
    document.addEventListener("visibilitychange", seen);
    window.addEventListener("pagehide", leaving);
    const moves = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    for (const move of moves) window.addEventListener(move, touch, { passive: true });
    return () => {
      gone = true;
      mine.close();
      everyone.close();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", seen);
      window.removeEventListener("pagehide", leaving);
      for (const move of moves) window.removeEventListener(move, touch);
      // the frame is left for a page outside it: this page is no longer here
      void say({ tab, gone: true }, true);
    };
  }, [slug, view.workspace.id, me.userId]);

  const here = useMemo(() => new Set(online), [online]);
  const idle = useMemo(() => new Set(away), [away]);
  const villagers = useMemo(
    () => members.map((m) => ({ id: m.id, name: m.displayName, online: here.has(m.id) })),
    [members, here],
  );
  const live = channels.filter((c) => !c.archived);
  const canTalk = view.workspace.role !== "guest";
  const self = members.find((m) => m.id === me.userId);
  const shown = card ? members.find((m) => m.id === card) : undefined;
  const dmWith = new Map(channels.filter((c) => c.kind === "dm").map((c) => [c.peerId, c]));

  // on a phone the app is as tall as what the keyboard leaves of the screen
  useVisualViewport();

  return (
    <ProfileContext.Provider value={setCard}>
    <SectionsContext.Provider value={sections}>
    <div className={open ? "shell nav-open" : "shell"}>
      <SkipLink />
      <header className="horizon">
        <Sky />
        <Skyline people={villagers} ringing={ringing} />
        <div className="horizon-title">
          <button type="button" ref={toggle} className="ghost nav-toggle" onClick={() => setOpen(!open)} aria-label={t("Rooms and people")} aria-expanded={open}>
            <Icon name={open ? "close" : "menu"} />
          </button>
          <a href={href("/w/[slug]", { slug })} className="inscription">
            {view.workspace.name}
          </a>
          <span className="headcount">
            <span className="lamp lit" /> {t("{n} in the square", { n: villagers.filter((v) => v.online).length })}
          </span>
        </div>
      </header>

      <nav className="portico" aria-label={t("Workspace")} ref={drawer}>
        <button type="button" className="ghost portico-close" onClick={() => setOpen(false)} aria-label={t("Close")} title={t("Close")}>
          <Icon name="close" />
        </button>
        <form method="get" action={`/w/${slug}/search`} className="search" role="search">
          <Icon name="search" size={16} />
          <input name="q" type="search" placeholder={t("Search the square")} aria-label={t("Search messages")} minLength={2} required />
        </form>
        <button type="button" className="row jump" onClick={() => (setOpen(false), setSwitching(true))}>
          <Icon name="arrow" size={16} /> <span className="row-name">{t("Go to…")}</span> <kbd>Ctrl K</kbd>
        </button>
        <button type="button" className="row jump" onClick={() => (setOpen(false), setKeys(true))}>
          <Icon name="gear" size={16} /> <span className="row-name">{t("Keys")}</span> <kbd>?</kbd>
        </button>

        <div className="portico-links">
          <a href={href("/w/[slug]/rooms", { slug })} className={active === "rooms" ? "row current" : "row"} aria-current={active === "rooms" ? "page" : undefined}>
            <Icon name="door" size={16} /> {t("All rooms")}
          </a>
          <a href={href("/w/[slug]/inbox", { slug })} className={active === "inbox" ? "row current" : "row"} aria-current={active === "inbox" ? "page" : undefined}>
            <Icon name="bell" size={16} /> {t("Waiting for you")}
            {named > 0 && <span className="badge mention">{named}</span>}
          </a>
          <a href={href("/w/[slug]/threads", { slug })} className={active === "threads" ? "row current" : threads.unread > 0 ? "row unread" : "row"} aria-current={active === "threads" ? "page" : undefined}>
            <Icon name="reply" size={16} /> {t("Threads")}
            {threads.unread > 0 && <span className="badge">{threads.unread > 99 ? "99+" : threads.unread}</span>}
          </a>
          <a href={href("/w/[slug]/saved", { slug })} className={active === "saved" ? "row current" : "row"} aria-current={active === "saved" ? "page" : undefined}>
            <Icon name="bookmark" size={16} /> {t("Kept for later")}
          </a>
          <a href={href("/w/[slug]/later", { slug })} className={active === "later" ? "row current" : "row"} aria-current={active === "later" ? "page" : undefined}>
            <Icon name="clock" size={16} /> {t("Later")}
            {rung > 0 && <span className="badge mention">{rung}</span>}
          </a>
          <a href={href("/w/[slug]/files", { slug })} className={active === "files" ? "row current" : "row"} aria-current={active === "files" ? "page" : undefined}>
            <Icon name="file" size={16} /> {t("Files")}
          </a>
          <a href={href("/w/[slug]/people", { slug })} className={active === "people" ? "row current" : "row"} aria-current={active === "people" ? "page" : undefined}>
            <Icon name="people" size={16} /> {t("People")}
          </a>
          {view.can.seeStatistics && (
            <a href={href("/w/[slug]/statistics", { slug })} className={active === "statistics" ? "row current" : "row"} aria-current={active === "statistics" ? "page" : undefined}>
              <Icon name="poll" size={16} /> {t("Statistics")}
            </a>
          )}
          {/* the admins', a role's that handles them, and a room's moderators' */}
          {(view.can.handleReports || (view.moderates ?? []).length > 0 || view.can.moderateRooms) && view.reports && (
            <a href={href("/w/[slug]/reports", { slug })} className={active === "reports" ? "row current" : "row"} aria-current={active === "reports" ? "page" : undefined}>
              <Icon name="warn" size={16} /> {t("Reports")}
              {view.reportsOpen > 0 && <span className="badge mention">{view.reportsOpen}</span>}
            </a>
          )}
          {view.personalTokens && view.workspace.role !== "guest" && !me.demo && (
            <a href={href("/w/[slug]/tokens", { slug })} className={active === "tokens" ? "row current" : "row"} aria-current={active === "tokens" ? "page" : undefined}>
              <Icon name="lock" size={16} /> {t("Your tokens")}
            </a>
          )}
          {view.workspace.role === "owner" || view.workspace.role === "admin" ? (
            <a href={href("/w/[slug]/settings", { slug })} className={active === "settings" ? "row current" : "row"} aria-current={active === "settings" ? "page" : undefined}>
              <Icon name="gear" size={16} /> {t("Workspace settings")}
            </a>
          ) : (
            // what of that page a member may be let do: the emoji, and what a
            // role of the workspace's own adds
            (view.can.manageIntegrations || view.can.readRecord ? (
              <a href={href("/w/[slug]/settings", { slug })} className={active === "settings" ? "row current" : "row"} aria-current={active === "settings" ? "page" : undefined}>
                <Icon name="gear" size={16} /> {t("Workspace settings")}
              </a>
            ) : (
              view.can.addEmoji && (
                <a href={href("/w/[slug]/settings", { slug })} className={active === "settings" ? "row current" : "row"} aria-current={active === "settings" ? "page" : undefined}>
                  <Icon name="smile" size={16} /> {t("Workspace emoji")}
                </a>
              )
            ))
          )}
        </div>

        {anything && (
          <button type="button" className="row read-all" onClick={readAll} disabled={readingAll}>
            <Icon name="check" size={16} /> <span className="row-name">{t("Mark every room read")}</span> <kbd>Shift Esc</kbd>
          </button>
        )}
        <RoomLists slug={slug} live={live} sections={sections} setSections={setSections} active={active} online={here} away={idle} />
        {live.length === 0 && <p className="quiet pad">{t("No room is open to you yet. An admin can add you to one.")}</p>}

        <section>
          <h2>{t("In the square")}</h2>
          <ul>
            {members
              .filter((m) => m.id !== me.userId)
              .sort((a, b) => Number(here.has(b.id)) - Number(here.has(a.id)))
              .map((m) => (
                <li key={m.id}>
                  <button type="button" className="row person" onClick={() => setCard(m.id)}>
                    <Tile id={m.id} name={m.displayName} src={m.avatar} size="sm" online={here.has(m.id)} away={idle.has(m.id)} />
                    <span className="row-name">
                      {m.displayName}
                      {m.statusEmoji && <span className="status-glyph" title={m.statusText}> {m.statusEmoji}</span>}
                    </span>
                    {m.role !== "member" && <span className={`role role-${m.role}`}>{t(m.role)}</span>}
                  </button>
                </li>
              ))}
          </ul>
          {members.length < 2 && (
            <p className="quiet pad">
              {parts(t("Nobody else yet. {link}."), { link: <a href={href("/w/[slug]/people", { slug })}>{t("Invite someone")}</a> })}
            </p>
          )}
        </section>

        <footer className="portico-foot">
          <a className="me" href={me.demo ? undefined : "/settings"} title={me.demo ? undefined : t("Your profile and settings")}>
            <Tile id={me.userId} name={self?.displayName ?? me.displayName} src={self?.avatar} online />
            <span className="row-name">
              {self?.displayName ?? me.displayName}
              <small>
                {self?.statusEmoji} {self?.statusText || t(view.workspace.role)}
              </small>
            </span>
            <Icon name="gear" size={16} />
          </a>
          <div className="foot-actions">
            <PhaseSwitch />
            {/* a visitor of the demo has no other workspace, and no account to keep */}
            {!me.demo && (
              <a href="/app" className="ghost" title={t("All your workspaces")}>
                <Icon name="arrow" size={16} />
                <span>{t("workspaces")}</span>
              </a>
            )}
            <button type="button" className="ghost" onClick={logout}>
              {t("log out")}
            </button>
          </div>
        </footer>
      </nav>

      <div className="scrim" onClick={() => setOpen(false)} />
      <div className="stage" id="content" tabIndex={-1}>
        {me.demo && (
          // a visitor of the demo is told, on every page, what it is (api/demo.go)
          <p className="demo-banner" role="note">
            <Icon name="clock" size={16} />
            <span>{t("This is a demo: it is wiped every night. Do not write anything private.")}</span>
            <a href="/#host">{t("Host your own")}</a>
          </p>
        )}
        {view.voice && <VoiceBar members={members} meId={me.userId} />}
        {children}
      </div>
      {view.voice && <VoiceDock members={members} meId={me.userId} max={view.voiceMax} />}
      {shown && (
        <ProfileCard
          person={shown}
          slug={slug}
          online={shown.id === me.userId || here.has(shown.id)}
          away={shown.id !== me.userId && idle.has(shown.id)}
          self={shown.id === me.userId}
          canTalk={canTalk}
          dmHref={dmWith.has(shown.id) ? `/w/${slug}/c/${dmWith.get(shown.id)!.id}` : undefined}
          onClose={() => setCard(0)}
        />
      )}
      {switching && <Switcher slug={slug} channels={channels} onClose={() => setSwitching(false)} />}
      {keys && <Shortcuts onClose={() => setKeys(false)} />}
    </div>
    </SectionsContext.Provider>
    </ProfileContext.Provider>
  );
}
