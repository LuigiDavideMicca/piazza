import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { apiFetch, subscribe } from "borgo-framework";
import type { ChannelDetail, Message, MessageList, Person, Reaction } from "@/.borgo/api-types";
import { Icon, Tile } from "@/components/bits";
import { Composer } from "@/components/Composer";
import { REACTIONS, clockTime, dayKey, dayLabel, fileSize, pieces, useHydrated } from "@/lib/format";

const GROUP_WITHIN = 5 * 60_000;
const TYPING_FOR = 4500;
const INLINE = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

const merge = (list: Message[], more: Message[]) => {
  const known = new Set(list.map((m) => m.id));
  const fresh = more.filter((m) => !known.has(m.id));
  return fresh.length ? [...list, ...fresh].sort((a, b) => a.id - b.id) : list;
};

function Body({ message, usernames, me }: { message: Message; usernames: Set<string>; me: string }) {
  return (
    <p className="body">
      {pieces(message.body, usernames, me).map((piece, i) =>
        piece.kind === "link" ? (
          <a key={i} href={piece.text} target="_blank" rel="noopener noreferrer nofollow">
            {piece.text}
          </a>
        ) : piece.kind === "mention" ? (
          <span key={i} className={piece.me ? "mention me" : "mention"}>
            {piece.text}
          </span>
        ) : (
          piece.text
        ),
      )}
      {message.editedAt && <span className="edited"> (edited)</span>}
    </p>
  );
}

function MessageItem({
  message,
  compact,
  mine,
  mayDelete,
  locked,
  local,
  usernames,
  meId,
  meName,
  names,
  base,
  flash,
}: {
  message: Message;
  compact: boolean;
  mine: boolean;
  mayDelete: boolean;
  locked: boolean;
  local: boolean;
  usernames: Set<string>;
  meId: number;
  meName: string;
  names: Map<number, string>;
  base: string;
  flash: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(message.body);
  const [picking, setPicking] = useState(false);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState("");
  const at = `${base}/messages/${message.id}`;

  const call = async (path: string, method: string, body?: unknown) => {
    try {
      const res = await apiFetch(path, {
        method,
        headers: body === undefined ? undefined : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!res.ok) setError((await res.json().catch(() => null))?.error ?? "that did not work");
      else setError("");
      return res.ok;
    } catch {
      setError("the connection dropped");
      return false;
    }
  };
  const react = (emoji: string) => {
    setPicking(false);
    call(`${at}/reactions`, "POST", { emoji });
  };
  const save = async () => {
    if (text.trim() === message.body) return setEditing(false);
    if (await call(at, "PATCH", { body: text })) setEditing(false);
  };

  return (
    <li id={`m-${message.id}`} className={`message${compact ? " compact" : ""}${mine ? " mine" : ""}${flash ? " flash" : ""}`}>
      <div className="gutter">
        {compact ? <time dateTime={message.createdAt}>{clockTime(message.createdAt, local)}</time> : <Tile id={message.userId} name={message.displayName} />}
      </div>
      <div className="said">
        {!compact && (
          <p className="byline">
            <strong>{message.displayName}</strong>
            <time dateTime={message.createdAt}>{clockTime(message.createdAt, local)}</time>
          </p>
        )}
        {editing ? (
          <form
            className="edit"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <textarea
              value={text}
              autoFocus
              rows={Math.min(8, text.split("\n").length + 1)}
              maxLength={8000}
              aria-label="Edit message"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setEditing(false);
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  save();
                }
              }}
            />
            <button type="submit" className="button small">
              Save
            </button>
            <button type="button" className="ghost" onClick={() => setEditing(false)}>
              cancel
            </button>
          </form>
        ) : (
          message.body && <Body message={message} usernames={usernames} me={meName} />
        )}
        {(message.attachments ?? []).length > 0 && (
          <ul className="files">
            {(message.attachments ?? []).map((a) =>
              INLINE.has(a.mime) ? (
                <li key={a.id} className="picture">
                  <a href={a.url} target="_blank" rel="noopener noreferrer">
                    <img src={a.url} alt={a.filename} loading="lazy" />
                  </a>
                </li>
              ) : (
                <li key={a.id}>
                  <a href={a.url} className="file" download={a.filename}>
                    <Icon name="file" />
                    <span className="file-name">{a.filename}</span>
                    <span className="quiet">{fileSize(a.bytes)}</span>
                  </a>
                </li>
              ),
            )}
          </ul>
        )}
        {(message.reactions ?? []).length > 0 && (
          <ul className="reactions">
            {(message.reactions ?? []).map((r: Reaction) => {
              const who = r.userIds ?? [];
              return (
                <li key={r.emoji}>
                  <button
                    type="button"
                    className={who.includes(meId) ? "reaction mine" : "reaction"}
                    onClick={() => react(r.emoji)}
                    disabled={locked}
                    title={who.map((id) => names.get(id) ?? "someone").join(", ")}
                    aria-label={`${r.emoji}, ${who.length}`}
                  >
                    <span>{REACTIONS[r.emoji] ?? r.emoji}</span> {who.length}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
      {!editing && (
        <div className={picking ? "tools open" : "tools"}>
          {picking ? (
            Object.entries(REACTIONS).map(([name, glyph]) => (
              <button key={name} type="button" className="ghost glyph" onClick={() => react(name)} aria-label={name}>
                {glyph}
              </button>
            ))
          ) : (
            <>
              {!locked && (
                <button type="button" className="ghost" onClick={() => setPicking(true)} aria-label="React">
                  <Icon name="smile" size={16} />
                </button>
              )}
              {mine && !locked && (
                <button
                  type="button"
                  className="ghost"
                  onClick={() => {
                    setText(message.body);
                    setEditing(true);
                  }}
                  aria-label="Edit"
                >
                  <Icon name="pencil" size={16} />
                </button>
              )}
              {mayDelete &&
                (sure ? (
                  <button type="button" className="ghost danger" onClick={() => call(at, "DELETE")} onBlur={() => setSure(false)}>
                    delete it
                  </button>
                ) : (
                  <button type="button" className="ghost" onClick={() => setSure(true)} aria-label="Delete">
                    <Icon name="trash" size={16} />
                  </button>
                ))}
            </>
          )}
          {picking && (
            <button type="button" className="ghost" onClick={() => setPicking(false)} aria-label="Close">
              <Icon name="close" size={14} />
            </button>
          )}
        </div>
      )}
    </li>
  );
}

export function Room({
  slug,
  detail,
  initial,
  initialHasMore,
  readers,
  me,
}: {
  slug: string;
  detail: ChannelDetail;
  initial: Message[];
  initialHasMore: boolean;
  readers: Person[];
  me: { userId: number; username: string };
}) {
  const { channel } = detail;
  const base = `/api/w/${slug}/channels/${channel.id}`;
  const local = useHydrated();
  const [messages, setMessages] = useState(initial);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loading, setLoading] = useState(false);
  const [typing, setTyping] = useState<Record<number, { name: string; until: number }>>({});
  const [flash, setFlash] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const keep = useRef<number | null>(null);
  const latest = useRef(0);
  latest.current = messages.length ? messages[messages.length - 1].id : 0;

  const usernames = useMemo(() => new Set(readers.map((p) => p.username)), [readers]);
  const names = useMemo(() => new Map(readers.map((p) => [p.id, p.displayName])), [readers]);

  useEffect(() => {
    let gone = false;
    let reading: ReturnType<typeof setTimeout> | undefined;
    const markRead = () => {
      clearTimeout(reading);
      reading = setTimeout(() => {
        if (!gone && document.visibilityState === "visible") apiFetch(`${base}/read`, { method: "POST" }).catch(() => {});
      }, 600);
    };
    // what was said while this tab slept, or while the socket was down: the
    // relay replays nothing, so the page asks for everything after its last
    let catching = false;
    const catchUp = async () => {
      if (catching || gone) return;
      catching = true;
      try {
        for (let round = 0; round < 6; round++) {
          const res = await fetch(`${base}/messages?limit=200${latest.current ? `&after=${latest.current}` : ""}`);
          if (!res.ok || gone) break;
          const page: MessageList = await res.json();
          const more = page.messages ?? [];
          if (more.length === 0) break;
          latest.current = more[more.length - 1].id;
          setMessages((list) => merge(list, more));
          markRead();
          if (more.length < 200) break;
        }
      } catch {
      } finally {
        catching = false;
      }
    };
    const room = subscribe(`channel:${channel.id}`, (event, data) => {
      if (event === "message") {
        setMessages((list) => merge(list, [data]));
        setTyping(({ [data.userId]: _, ...rest }) => rest);
        markRead();
      } else if (event === "message-edited") {
        setMessages((list) => list.map((m) => (m.id === data.id ? data : m)));
      } else if (event === "message-deleted") {
        setMessages((list) => list.filter((m) => m.id !== data.id));
      } else if (event === "message-reactions") {
        setMessages((list) => list.map((m) => (m.id === data.id ? { ...m, reactions: data.reactions } : m)));
      } else if (event === "typing") {
        if (data.userId !== me.userId) setTyping((now) => ({ ...now, [data.userId]: { name: data.displayName, until: Date.now() + TYPING_FOR } }));
      } else {
        // the relay's own count: it arrives each time the socket (re)joins
        catchUp();
      }
    });
    const awake = () => {
      if (document.visibilityState === "visible") {
        catchUp();
        markRead();
      }
    };
    document.addEventListener("visibilitychange", awake);
    window.addEventListener("online", catchUp);
    const tick = setInterval(() => {
      setTyping((now) => {
        const live = Object.entries(now).filter(([, t]) => t.until > Date.now());
        return live.length === Object.keys(now).length ? now : Object.fromEntries(live);
      });
    }, 1000);
    markRead();
    return () => {
      gone = true;
      clearTimeout(reading);
      clearInterval(tick);
      room.close();
      document.removeEventListener("visibilitychange", awake);
      window.removeEventListener("online", catchUp);
    };
  }, [base, channel.id, me.userId]);

  // arriving from a search hit lands on the message; otherwise on the newest
  useEffect(() => {
    const wanted = /^#m-(\d+)$/.exec(location.hash);
    const target = wanted && document.getElementById(`m-${wanted[1]}`);
    if (target) {
      pinned.current = false;
      target.scrollIntoView({ block: "center" });
      setFlash(Number(wanted[1]));
    } else if (scroller.current) {
      scroller.current.scrollTop = scroller.current.scrollHeight;
    }
  }, []);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (keep.current !== null) {
      el.scrollTop = el.scrollHeight - keep.current;
      keep.current = null;
    } else if (pinned.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  async function earlier() {
    if (loading || messages.length === 0) return;
    setLoading(true);
    try {
      const res = await fetch(`${base}/messages?before=${messages[0].id}`);
      if (res.ok) {
        const page: MessageList = await res.json();
        const el = scroller.current;
        if (el) keep.current = el.scrollHeight - el.scrollTop;
        setMessages((list) => merge(list, page.messages ?? []));
        setHasMore(page.hasMore);
      }
    } finally {
      setLoading(false);
    }
  }

  const writers = Object.values(typing).map((t) => t.name);
  const title = channel.kind === "dm" ? channel.peerName : channel.name;

  return (
    <>
      <div
        className="messages"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        {hasMore ? (
          <button type="button" className="ghost earlier" onClick={earlier} disabled={loading}>
            <Icon name="up" size={15} /> {loading ? "fetching…" : "earlier messages"}
          </button>
        ) : (
          <div className="beginning">
            <h2>{channel.kind === "dm" ? `You and ${title}` : `#${title}`}</h2>
            <p>
              {channel.kind === "dm"
                ? "This is where the two of you talk. Nobody else reads it."
                : channel.kind === "private"
                  ? "A room with a door: only the people added to it read what is said here."
                  : "The room begins here."}
            </p>
          </div>
        )}
        <ol role="log" aria-live="polite" aria-label={`Messages in ${title}`}>
          {messages.map((m, i) => {
            const prev = messages[i - 1];
            const newDay = !prev || dayKey(prev.createdAt, local) !== dayKey(m.createdAt, local);
            const compact =
              !newDay && prev.userId === m.userId && new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < GROUP_WITHIN;
            return [
              newDay && (
                <li key={`day-${m.id}`} className="day" role="separator">
                  <span>{dayLabel(m.createdAt, local)}</span>
                </li>
              ),
              <MessageItem
                key={m.id}
                message={m}
                compact={compact}
                mine={m.userId === me.userId}
                mayDelete={m.userId === me.userId || detail.canManage}
                locked={channel.archived}
                local={local}
                usernames={usernames}
                meId={me.userId}
                meName={me.username}
                names={names}
                base={base}
                flash={flash === m.id}
              />,
            ];
          })}
        </ol>
      </div>
      <p className="typing" aria-live="polite">
        {writers.length === 0
          ? " "
          : writers.length === 1
            ? `${writers[0]} is writing…`
            : writers.length === 2
              ? `${writers[0]} and ${writers[1]} are writing…`
              : "several people are writing…"}
      </p>
      {channel.archived ? (
        <p className="archived-note">
          <Icon name="archive" size={16} /> This room is archived: it can be read, and nothing more is said in it.
        </p>
      ) : (
        <Composer
          base={base}
          placeholder={channel.kind === "dm" ? `Write to ${title}` : `Say something in #${title}`}
          people={readers.filter((p) => p.id !== me.userId)}
          onSent={(message) => {
            pinned.current = true;
            setMessages((list) => merge(list, [message]));
          }}
        />
      )}
    </>
  );
}
