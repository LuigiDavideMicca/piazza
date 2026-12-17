import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { apiFetch, subscribe } from "borgo-framework";
import type { Message, Person, Thread } from "@/.borgo/api-types";
import { Icon } from "@/components/bits";
import { Composer } from "@/components/Composer";
import { MessageItem, merge, type Shared } from "@/components/Room";
import { CALLS } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { reading } from "@/lib/threads";
import { draftKey } from "@/lib/drafts";
import { glide } from "@/lib/viewport";
import { fit, held, place as placeOf, restore, WINDOW, type End, type Place } from "@/lib/window";

const GROUP_WITHIN = 5 * 60_000;

// A thread, as a place: the message it hangs under, the answers written
// under it, and a field of its own. What is written here stays here, unless
// its author also says it in the room. Beside the room on a wide screen; on
// a phone, a sheet as tall as what the keyboard leaves of the screen.
//
// It opens where its reader left it - at the first answer they have not
// read - or at the answer a link named, and is read to its end from there:
// nothing in it waits for them after that.
export function ThreadPlace({
  base,
  open,
  room,
  people,
  maxUploadMb,
  canWrite,
  live,
  onClose,
}: {
  base: string;
  // any message of the thread, and the answer to open it at, if one was asked for
  open: { id: number; at: number; tick: number };
  // what the room shares with its messages: the thread's are shown the same way
  room: Shared;
  people: Person[];
  maxUploadMb: number;
  canWrite: boolean;
  // false when the room is read from outside: its threads are pages too,
  // and the api would refuse their topic
  live: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const [root, setRoot] = useState<Message | null>(null);
  const [answers, setAnswers] = useState<Message[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [hasNewer, setHasNewer] = useState(false);
  const [following, setFollowing] = useState(false);
  const [gone, setGone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [firstNew, setFirstNew] = useState(0);
  const [flash, setFlash] = useState(0);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [edit, setEdit] = useState({ id: 0, tick: 0 });
  const [touched, setTouched] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  // closed, the thread hands the keyboard back to whatever opened it - the
  // "answers" under a message, or its menu - and not to the top of the page
  const place = useRef<HTMLElement>(null);
  // read as the thread is first drawn, before its field can take the focus
  const [opener] = useState(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  useEffect(() => {
    const before = opener;
    const box = place.current;
    return () => {
      const now = document.activeElement;
      if (before && document.contains(before) && (!now || now === document.body || box?.contains(now))) before.focus();
    };
  }, []);
  const pinned = useRef(true);
  // where the reader stood, and which end of the window gives way: as in the room
  const stood = useRef<Place | null>(null);
  const drop = useRef<End>("older");
  // where to stand once a page is on the screen: an answer, or -1 for the end
  const landing = useRef(0);
  const past = useRef(false);
  past.current = hasNewer;
  const latest = useRef(0);
  latest.current = answers.length ? answers[answers.length - 1].id : 0;
  const rootId = root?.id ?? 0;
  const at = `${base}/messages/${open.id}/thread`;

  const take = (found: Thread, land: number) => {
    setRoot(found.root);
    setAnswers(found.answers ?? []);
    setHasMore(found.hasMore);
    setHasNewer(found.hasNewer);
    setFollowing(found.following);
    setFirstNew(found.firstUnread);
    for (const id of found.saved ?? []) room.onSaved(id, true);
    landing.current = land;
  };
  // the end of the thread, as it is now
  const toEnd = async () => {
    const res = await fetch(`${at}?before=${Number.MAX_SAFE_INTEGER}`).catch(() => null);
    if (res?.ok) take(await res.json(), -1);
  };
  useEffect(() => {
    let stale = false;
    fetch(open.at ? `${at}?around=${open.at}` : at)
      .then((res) => (res.ok ? res.json() : Promise.reject(res.status)))
      .then((found: Thread) => {
        if (stale) return;
        setGone(false);
        take(found, open.at && open.at !== found.root.id ? open.at : found.firstUnread || -1);
        if (open.at && open.at !== found.root.id) {
          setFlash(open.at);
          setTimeout(() => setFlash((now) => (now === open.at ? 0 : now)), 2600);
        }
      })
      .catch(() => !stale && setGone(true));
    return () => {
      stale = true;
    };
  }, [at, open.at, open.tick]);

  // what arrives while the thread is open, and what was missed while the
  // socket was down. Read as it arrives: the thread is before its reader's eyes
  useEffect(() => {
    if (!rootId) return;
    let closed = false;
    let marking: ReturnType<typeof setTimeout> | undefined;
    const markRead = () => {
      clearTimeout(marking);
      marking = setTimeout(() => {
        if (!closed && !past.current && document.visibilityState === "visible") apiFetch(`${base}/messages/${rootId}/thread/read`, { method: "POST" }).catch(() => {});
      }, 400);
    };
    const catchUp = async () => {
      if (closed || past.current) return;
      // with no answer on the page yet, everything is after it
      const res = await fetch(`${base}/messages/${rootId}/thread${latest.current ? `?after=${latest.current}` : ""}`).catch(() => null);
      if (!res?.ok || closed) return;
      const found: Thread = await res.json();
      setRoot(found.root);
      setAnswers((list) => merge(list, found.answers ?? []));
      setHasNewer(found.hasNewer);
      markRead();
    };
    const listen: typeof subscribe = live ? subscribe : () => ({ close() {} }) as ReturnType<typeof subscribe>;
    const wire = listen(
      `thread:${rootId}`,
      (event, data) => {
        if (event === "message") {
          // in a window into the thread's past, it would sit after a gap
          if (past.current) return;
          setAnswers((list) => merge(list, [data]));
          markRead();
        } else if (event === "message-edited") {
          if (data.id === rootId) setRoot(data);
          else setAnswers((list) => list.map((m) => (m.id === data.id ? data : m)));
        } else if (event === "message-deleted") {
          if (data.id === rootId) setGone(true);
          else setAnswers((list) => list.filter((m) => m.id !== data.id));
        } else if (event === "message-reactions") {
          if (data.id === rootId) setRoot((now) => (now ? { ...now, reactions: data.reactions } : now));
          else setAnswers((list) => list.map((m) => (m.id === data.id ? { ...m, reactions: data.reactions } : m)));
        }
      },
      {
        onOpen: ({ reconnected }) => {
          if (reconnected) catchUp();
        },
      },
    );
    const awake = () => {
      if (document.visibilityState === "visible") {
        catchUp();
        markRead();
      }
    };
    document.addEventListener("visibilitychange", awake);
    reading.root = rootId;
    return () => {
      closed = true;
      clearTimeout(marking);
      wire.close();
      document.removeEventListener("visibilitychange", awake);
      if (reading.root === rootId) reading.root = 0;
    };
  }, [base, rootId]);

  // read to its end: the page that reaches it is the moment
  useEffect(() => {
    if (rootId && !hasNewer && document.visibilityState === "visible") apiFetch(`${base}/messages/${rootId}/thread/read`, { method: "POST" }).catch(() => {});
  }, [base, rootId, hasNewer]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (landing.current) {
      const id = landing.current;
      landing.current = 0;
      const target = id > 0 ? (document.getElementById(id === firstNew ? "t-new-line" : `t-${id}`) ?? document.getElementById(`t-${id}`)) : null;
      if (target) {
        pinned.current = false;
        target.scrollIntoView({ block: "center" });
      } else {
        pinned.current = true;
        el.scrollTop = el.scrollHeight;
      }
    } else if (stood.current) {
      restore(el, "t-", stood.current);
      stood.current = null;
    } else if (pinned.current) {
      el.scrollTop = el.scrollHeight;
    }
    // a window of the thread, as the room holds one of the room
    const end = drop.current;
    drop.current = "older";
    if (answers.length <= WINDOW) return;
    const here = pinned.current ? null : placeOf(el, "t-");
    const cut = fit(answers, end, [flash, touched, here?.id ?? 0, ...held(el, "t-")].filter(Boolean));
    if (cut.list === answers) return;
    stood.current = here;
    if (cut.older) setHasMore(true);
    if (cut.newer) setHasNewer(true);
    setAnswers(cut.list);
  }, [answers, root]);

  const page = async (query: string, older: boolean) => {
    if (loading || !rootId) return;
    setLoading(true);
    try {
      const res = await fetch(`${base}/messages/${rootId}/thread?${query}`);
      if (!res.ok) return;
      const found: Thread = await res.json();
      const el = scroller.current;
      if (older && el) {
        stood.current = placeOf(el, "t-");
        drop.current = "newer";
      }
      setAnswers((list) => merge(list, found.answers ?? []));
      if (older) setHasMore(found.hasMore);
      else setHasNewer(found.hasNewer);
    } catch {
    } finally {
      setLoading(false);
    }
  };

  const follow = async (on: boolean) => {
    const res = await apiFetch(`${base}/messages/${rootId}/follow`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ following: on }),
    }).catch(() => null);
    if (res?.ok) setFollowing(on);
  };

  // what the two words that call a room are in a thread: words
  const usernames = useMemo(() => new Set([...room.usernames].filter((name) => !CALLS.has(name))), [room.usernames]);
  const shared: Shared = {
    ...room,
    prefix: "t-",
    inThread: rootId,
    usernames,
    // an answer to an answer is an answer here, quoting what it answers
    onReply: (message) => setReplyingTo(message.id === rootId ? null : message),
    onJump: (id) => {
      const target = document.getElementById(`t-${id}`);
      if (!target) {
        // an answer the window has let go of, or never held: read with what surrounds it
        fetch(`${at}?around=${id}`)
          .then((res) => (res.ok ? res.json() : Promise.reject(res.status)))
          .then((found: Thread) => {
            take(found, id);
            setFlash(id);
            setTimeout(() => setFlash((now) => (now === id ? 0 : now)), 2600);
          })
          .catch(() => {});
        return;
      }
      target.scrollIntoView({ block: "center", behavior: glide() });
      setFlash(id);
      setTimeout(() => setFlash((now) => (now === id ? 0 : now)), 2600);
    },
    onThread: () => {},
    edit,
    touched,
    onTouch: setTouched,
  };
  const editLast = () => {
    const last = [...answers].reverse().find((m) => m.userId === room.meId && m.body);
    if (!last || room.locked) return false;
    setEdit((now) => ({ id: last.id, tick: now.tick + 1 }));
    return true;
  };

  return (
    <aside
      ref={place}
      className="thread-place"
      role="dialog"
      aria-label={t("Thread")}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !(e.target as HTMLElement).closest("textarea, input, select, .popover")) onClose();
      }}
    >
      <header className="thread-head">
        <h2>{t("Thread")}</h2>
        <button type="button" className="ghost" onClick={onClose} aria-label={t("Close the thread")} title={t("Close the thread")}>
          <Icon name="close" size={18} />
        </button>
      </header>
      {gone ? (
        <p className="quiet pad">{t("This conversation is no longer here.")}</p>
      ) : root === null ? (
        <p className="quiet pad">{t("looking…")}</p>
      ) : (
        <>
          <div
            className="thread-scroll"
            ref={scroller}
            onScroll={(e) => {
              const el = e.currentTarget;
              pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            }}
          >
            <ol className="thread-root">
              <MessageItem message={root} compact={false} flash={false} shared={shared} />
            </ol>
            <p className="thread-follow quiet">
              {following ? t("You hear of new answers here.") : t("New answers here do not reach you.")}{" "}
              <button type="button" className="ghost" onClick={() => follow(!following)}>
                {following ? t("stop following") : t("follow it")}
              </button>
            </p>
            {hasMore && (
              <button type="button" className="ghost earlier" onClick={() => page(`before=${answers[0]?.id ?? 0}`, true)} disabled={loading}>
                <Icon name="up" size={15} /> {loading ? t("fetching…") : t("earlier answers")}
              </button>
            )}
            <div role="log" aria-live={loading ? "off" : "polite"} aria-relevant="additions" aria-label={t("Answers")}>
            <ol>
              {answers.map((m, i) => {
                const prev = answers[i - 1];
                const fresh = m.id === firstNew;
                const quoted = Boolean(m.replyTo && m.replyTo.id !== rootId);
                const compact =
                  Boolean(prev) && !fresh && !quoted && prev.userId === m.userId && new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < GROUP_WITHIN;
                return [
                  fresh && (
                    <li key="new-line" id="t-new-line" className="day new-line">
                      <span>{t("new since you were here")}</span>
                    </li>
                  ),
                  <MessageItem key={m.id} message={m} compact={compact} flash={flash === m.id} shared={shared} />,
                ];
              })}
            </ol>
            </div>
            {hasNewer && (
              <button type="button" className="ghost earlier" onClick={() => page(`after=${latest.current}`, false)} disabled={loading}>
                <Icon name="down" size={15} /> {loading ? t("fetching…") : t("later answers")}
              </button>
            )}
          </div>
          {canWrite && (
            <Composer
              base={base}
              draftKey={draftKey(room.meId, `thread-${rootId}`)}
              placeholder={t("Answer in this thread")}
              people={people}
              maxUploadMb={maxUploadMb}
              onEditLast={editLast}
              replyingTo={replyingTo}
              onCancelReply={() => setReplyingTo(null)}
              thread={rootId}
              onSent={(message) => {
                pinned.current = true;
                // written from a window into the thread's past: its end is where the answer is
                if (past.current) toEnd();
                else setAnswers((list) => merge(list, [message]));
              }}
            />
          )}
        </>
      )}
    </aside>
  );
}
