import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { apiFetch, CsrfField, subscribe } from "borgo-framework";
import { MessageMore } from "@/components/MessageMore";
import { PollView } from "@/components/Poll";
import { highlight } from "@/lib/highlight";
import type { Attachment, ChannelDetail, Message, MessageList, Person, Thread } from "@/.borgo/api-types";
import { Icon, Tile } from "@/components/bits";
import { Composer } from "@/components/Composer";
import { EmojiPicker, useHeldFocus, usePopover } from "@/components/EmojiPicker";
import { useFrame, useProfile } from "@/components/Shell";
import { VoiceLine } from "@/components/Voice";
import { noteRoom, readRoom } from "@/lib/voice";
import { QUICK, rememberEmoji } from "@/lib/emoji";
import { CALLS, clockTime, dateTime, dayKey, dayLabel, fileSize, plain, rich, useHydrated, type Inline } from "@/lib/format";
import { useT } from "@/lib/i18n";

const GROUP_WITHIN = 5 * 60_000;
const TYPING_FOR = 4500;
const INLINE = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
// What a browser plays by itself. The type is the one the server read from
// the file's own bytes, not the one its name claims. A recording is listened
// to where it was posted; the file is still there to take away.
const VIDEO = new Set(["video/mp4", "video/webm"]);
const AUDIO = new Set(["audio/mpeg", "audio/wave", "audio/wav", "audio/x-wav", "audio/aiff", "audio/midi", "application/ogg"]);

const merge = (list: Message[], more: Message[]) => {
  const known = new Set(list.map((m) => m.id));
  const fresh = more.filter((m) => !known.has(m.id));
  return fresh.length ? [...list, ...fresh].sort((a, b) => a.id - b.id) : list;
};

function Spans({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((part, i) => {
        switch (part.kind) {
          case "bold":
            return <strong key={i}>{part.text}</strong>;
          case "italic":
            return <em key={i}>{part.text}</em>;
          case "strike":
            return <s key={i}>{part.text}</s>;
          case "code":
            return <code key={i}>{part.text}</code>;
          case "link":
            return (
              <a key={i} href={part.text} target="_blank" rel="noopener noreferrer nofollow">
                {part.text}
              </a>
            );
          case "emoji":
            return <img key={i} className="emoji" src={part.text} alt={part.label ?? ""} title={part.label} loading="lazy" />;
          case "mention":
            return (
              <span key={i} className={part.me ? "mention me" : "mention"}>
                {part.text}
              </span>
            );
          default:
            return part.text;
        }
      })}
    </>
  );
}

function Body({ message, usernames, me }: { message: Message; usernames: Set<string>; me: string }) {
  const t = useT();
  const { view } = useFrame();
  const pictures = useMemo(() => new Map((view.emoji ?? []).map((e) => [e.name, e.url])), [view.emoji]);
  // a call from somebody who may not call the room is the plain words it is
  const named = useMemo(() => (message.callRefused ? new Set([...usernames].filter((name) => !CALLS.has(name))) : usernames), [message.callRefused, usernames]);
  const blocks = rich(message.body, named, me, pictures);
  return (
    <div className="body">
      {blocks.map((block, i) =>
        block.kind === "code" ? (
          <pre key={i} data-lang={block.lang || undefined}>
            <code>
              {highlight(block.text, block.lang ?? "").map((piece, j) =>
                piece.kind === "plain" ? piece.text : (
                  <span key={j} className={`tok-${piece.kind}`}>
                    {piece.text}
                  </span>
                ),
              )}
            </code>
          </pre>
        ) : block.kind === "heading" ? (
          <p key={i} className={`heading h${block.level}`} role="heading" aria-level={(block.level ?? 1) + 2}>
            <Spans parts={block.inline} />
          </p>
        ) : block.kind === "list" ? (
          block.ordered ? (
            <ol key={i}>
              {(block.items ?? []).map((item, j) => (
                <li key={j}>
                  <Spans parts={item} />
                </li>
              ))}
            </ol>
          ) : (
            <ul key={i}>
              {(block.items ?? []).map((item, j) => (
                <li key={j}>
                  <Spans parts={item} />
                </li>
              ))}
            </ul>
          )
        ) : block.kind === "quote" ? (
          <blockquote key={i}>
            <Spans parts={block.inline} />
          </blockquote>
        ) : (
          <p key={i}>
            <Spans parts={block.inline} />
            {i === blocks.length - 1 && message.editedAt && <span className="edited"> {t("(edited)")}</span>}
          </p>
        ),
      )}
    </div>
  );
}

type Shared = {
  base: string;
  local: boolean;
  usernames: Set<string>;
  names: Map<number, string>;
  meId: number;
  meName: string;
  locked: boolean;
  canPin: boolean;
  canManage: boolean;
  onReply: (message: Message) => void;
  onProfile: (userId: number) => void;
  onJump: (id: number) => void;
  onThread: (id: number) => void;
  onZoom: (picture: Attachment) => void;
  // the message the composer asked to edit with the up arrow, and when
  edit: { id: number; tick: number };
  // on a phone there is no hover: the message last touched shows its tools
  touched: number;
  onTouch: (id: number) => void;
  // what the reader kept for later, among the messages on the page
  saved: Set<number>;
  onSaved: (id: number, saved: boolean) => void;
};

function MessageItem({ message, compact, flash, shared }: { message: Message; compact: boolean; flash: boolean; shared: Shared }) {
  const t = useT();
  const { base, local, meId, locked } = shared;
  const mine = message.userId === meId;
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(message.body);
  const [picking, setPicking] = useState(false);
  const [sure, setSure] = useState(false);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  const at = `${base}/messages/${message.id}`;
  const kept = shared.saved.has(message.id);
  useEffect(() => {
    if (shared.edit.id === message.id && shared.edit.tick > 0) {
      setText(message.body);
      setEditing(true);
    }
  }, [shared.edit.tick]);

  const call = async (path: string, method: string, body?: unknown) => {
    try {
      const res = await apiFetch(path, {
        method,
        headers: body === undefined ? undefined : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!res.ok) setError((await res.json().catch(() => null))?.error ?? t("that did not work"));
      else setError("");
      return res.ok;
    } catch {
      setError(t("the connection dropped"));
      return false;
    }
  };
  const react = (emoji: string) => {
    setPicking(false);
    rememberEmoji(emoji);
    call(`${at}/reactions`, "POST", { emoji });
  };
  const save = async () => {
    if (text.trim() === message.body) return setEditing(false);
    if (await call(at, "PATCH", { body: text })) setEditing(false);
  };
  const who = () => shared.onProfile(message.userId);

  return (
    <li
      id={`m-${message.id}`}
      className={`message${compact ? " compact" : ""}${mine ? " mine" : ""}${flash ? " flash" : ""}${message.pinned ? " pinned" : ""}${shared.touched === message.id ? " touched" : ""}`}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("a, button, textarea, input, form")) return;
        shared.onTouch(shared.touched === message.id ? 0 : message.id);
      }}
    >
      <div className="gutter">
        {compact ? (
          <time dateTime={message.createdAt}>{clockTime(message.createdAt, local)}</time>
        ) : (
          <button type="button" className="face" onClick={who} aria-label={t("{name}'s profile", { name: message.displayName })}>
            <Tile id={message.userId} name={message.displayName} src={message.avatar} />
          </button>
        )}
      </div>
      <div className="said">
        {message.pinned && (
          <p className="pin-note">
            <Icon name="pin" size={13} /> {t("pinned")}
          </p>
        )}
        {kept && (
          <p className="pin-note">
            <Icon name="bookmark" size={13} /> {t("kept for later")}
          </p>
        )}
        {message.replyTo && (
          <button type="button" className="quote" onClick={() => shared.onJump(message.replyTo!.id)}>
            <Icon name="reply" size={14} />
            <strong>{message.replyTo.displayName}</strong>
            <span>{plain(message.replyTo.body) || t("a file")}</span>
          </button>
        )}
        {!compact && (
          <p className="byline">
            <button type="button" className="name" onClick={who}>
              {message.displayName}
            </button>
            <time dateTime={message.createdAt} title={dateTime(message.createdAt, local)}>
              {clockTime(message.createdAt, local)}
            </time>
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
              aria-label={t("Edit message")}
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
              {t("Save")}
            </button>
            <button type="button" className="ghost" onClick={() => setEditing(false)}>
              {t("cancel")}
            </button>
          </form>
        ) : (
          message.body && <Body message={message} usernames={shared.usernames} me={shared.meName} />
        )}
        {message.voice && <VoiceLine note={message.voice} />}
        {message.poll && <PollView base={base} message={message} meId={meId} names={shared.names} locked={locked} mayClose={mine || shared.canManage} />}
        {(message.previews ?? []).map((p) => (
          <a key={p.url} className="preview" href={p.url} target="_blank" rel="noopener noreferrer nofollow">
            <span className="quiet">{p.site}</span>
            <strong>{p.title}</strong>
            {p.description && <span>{p.description}</span>}
          </a>
        ))}
        {message.forward && (
          <blockquote className="carried">
            <p className="quiet">
              <Icon name="arrow" size={13} /> {t("{author}, in {room}", { author: message.forward.author, room: message.forward.room })}
            </p>
            <p>{message.forward.body}</p>
          </blockquote>
        )}
        {(message.attachments ?? []).length > 0 && (
          <ul className="files">
            {(message.attachments ?? []).map((a) =>
              INLINE.has(a.mime) ? (
                <li key={a.id} className="picture">
                  <a
                    href={a.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      // a plain click looks closer in place; a modified one keeps its meaning
                      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
                      e.preventDefault();
                      shared.onZoom(a);
                    }}
                  >
                    <img src={a.url} alt={a.filename} loading="lazy" />
                  </a>
                </li>
              ) : VIDEO.has(a.mime) || AUDIO.has(a.mime) ? (
                <li key={a.id} className="media">
                  {VIDEO.has(a.mime) ? (
                    <video src={a.url} controls preload="metadata" aria-label={a.filename} />
                  ) : (
                    <audio src={a.url} controls preload="metadata" aria-label={a.filename} />
                  )}
                  <a href={a.url} className="media-name" download={a.filename}>
                    <Icon name="file" size={15} /> {a.filename} <span className="quiet">{fileSize(a.bytes)}</span>
                  </a>
                </li>
              ) : a.mime === "application/pdf" ? (
                <li key={a.id} className="document">
                  <a href={a.url} className="file" download={a.filename}>
                    <Icon name="file" size={22} />
                    <span className="file-name">{a.filename}</span>
                    <span className="quiet">{fileSize(a.bytes)}</span>
                  </a>
                  <button type="button" className="ghost" onClick={() => shared.onZoom(a)}>
                    {t("read here")}
                  </button>
                </li>
              ) : (
                <li key={a.id}>
                  <a href={a.url} className="file" download={a.filename}>
                    <Icon name="file" size={22} />
                    <span className="file-name">{a.filename}</span>
                    <span className="quiet">{fileSize(a.bytes)}</span>
                  </a>
                </li>
              ),
            )}
          </ul>
        )}
        {message.answers > 0 && (
          <button type="button" className="answers" onClick={() => shared.onThread(message.id)}>
            <Icon name="reply" size={14} /> {message.answers === 1 ? t("1 answer") : t("{n} answers", { n: message.answers })}
          </button>
        )}
        {(message.reactions ?? []).length > 0 && (
          <ul className="reactions">
            {(message.reactions ?? []).map((r) => {
              const by = r.userIds ?? [];
              return (
                <li key={r.emoji}>
                  <button
                    type="button"
                    className={by.includes(meId) ? "reaction mine" : "reaction"}
                    onClick={() => react(r.emoji)}
                    disabled={locked}
                    title={by.map((id) => shared.names.get(id) ?? t("someone")).join(", ")}
                    aria-label={`${r.emoji}, ${by.length}`}
                  >
                    <span className="glyph">{r.emoji}</span> {by.length}
                  </button>
                </li>
              );
            })}
            {!locked && (
              <li>
                <button type="button" className="reaction add" onClick={() => setPicking(true)} aria-label={t("Add a reaction")}>
                  <Icon name="smile" size={15} />
                </button>
              </li>
            )}
          </ul>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
      {!editing && !locked && (
        <button
          type="button"
          className="tools-key"
          aria-label={t("Tools for {name}'s message", { name: message.displayName })}
          aria-expanded={shared.touched === message.id}
          onClick={() => shared.onTouch(shared.touched === message.id ? 0 : message.id)}
        >
          <Icon name="more" size={16} />
        </button>
      )}
      {!editing && !locked && (
        <div className={picking || more ? "tools open" : "tools"}>
          {QUICK.slice(0, 3).map((glyph) => (
            <button key={glyph} type="button" className="ghost glyph" onClick={() => react(glyph)} aria-label={t("React {emoji}", { emoji: glyph })}>
              {glyph}
            </button>
          ))}
          <button type="button" className="ghost" onClick={() => setPicking(!picking)} aria-label={t("React")} title={t("More reactions")}>
            <Icon name="smile" />
          </button>
          <button type="button" className="ghost" onClick={() => shared.onReply(message)} aria-label={t("Answer")} title={t("Answer")}>
            <Icon name="reply" />
          </button>
          {shared.canPin && (
            <button type="button" className="ghost" onClick={() => call(`${at}/pin`, "POST", { pinned: !message.pinned })} aria-label={message.pinned ? t("Unpin") : t("Pin")} title={message.pinned ? t("Unpin") : t("Pin")}>
              <Icon name="pin" />
            </button>
          )}
          {mine && (
            <button
              type="button"
              className="ghost"
              onClick={() => {
                setText(message.body);
                setEditing(true);
              }}
              aria-label={t("Edit")}
              title={t("Edit")}
            >
              <Icon name="pencil" />
            </button>
          )}
          {(mine || shared.canManage) &&
            (sure ? (
              <button type="button" className="ghost danger" onClick={() => call(at, "DELETE")} onBlur={() => setSure(false)}>
                {t("delete it")}
              </button>
            ) : (
              <button type="button" className="ghost" onClick={() => setSure(true)} aria-label={t("Delete")} title={t("Delete")}>
                <Icon name="trash" />
              </button>
            ))}
          <button type="button" className="ghost" onClick={() => setMore(!more)} aria-label={t("More")} title={t("More")} aria-expanded={more}>
            <Icon name="more" />
          </button>
          {picking && <EmojiPicker align="right" onPick={react} onClose={() => setPicking(false)} />}
          {more && <MessageMore base={base} message={message} saved={kept} local={local} onSaved={shared.onSaved} onClose={() => setMore(false)} />}
        </div>
      )}
    </li>
  );
}

function Pins({ base, local, onJump, onClose }: { base: string; local: boolean; onJump: (id: number) => void; onClose: () => void }) {
  const t = useT();
  const ref = usePopover(onClose);
  const [pins, setPins] = useState<Message[] | null>(null);
  useEffect(() => {
    fetch(`${base}/pins`)
      .then((res) => (res.ok ? res.json() : { messages: [] }))
      .then((list: MessageList) => setPins(list.messages ?? []))
      .catch(() => setPins([]));
  }, [base]);
  return (
    <div className="popover pins" ref={ref} role="dialog" aria-label={t("Pinned messages")}>
      <h2>{t("Pinned")}</h2>
      {pins === null ? (
        <p className="quiet">{t("looking…")}</p>
      ) : pins.length === 0 ? (
        <p className="quiet">{t("Nothing is pinned here yet. Pin a message to keep it at hand for everybody.")}</p>
      ) : (
        <ul>
          {pins.map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => (onJump(m.id), onClose())}>
                <Tile id={m.userId} name={m.displayName} src={m.avatar} size="sm" />
                <span>
                  <strong>{m.displayName}</strong> <small>{dateTime(m.createdAt, local)}</small>
                  <br />
                  {plain(m.body).slice(0, 140) || t("a file")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Messages said since the page was read: merged in, and each one that
// answers a message on the page is counted under it. Only for what is new -
// an older page, or a window into the past, brings answers the counts
// already include. A message that arrives twice (its own post's answer and
// the socket's word of it) is counted once.
function arrive(list: Message[], incoming: Message[]): Message[] {
  const known = new Set(list.map((m) => m.id));
  const more = new Map<number, number>();
  for (const m of incoming) {
    if (m.replyTo && !known.has(m.id)) more.set(m.replyTo.id, (more.get(m.replyTo.id) ?? 0) + 1);
  }
  const merged = merge(list, incoming);
  return more.size === 0 ? merged : merged.map((m) => (more.has(m.id) && known.has(m.id) ? { ...m, answers: m.answers + more.get(m.id)! } : m));
}

// A thread: the message a conversation started from and everything that
// answered it, gathered from the room where it was all said. Reading it here
// does not move the room; a line taken from it does.
function ThreadPanel({
  base,
  id,
  local,
  locked,
  onJump,
  onAnswer,
  onClose,
}: {
  base: string;
  id: number;
  local: boolean;
  locked: boolean;
  onJump: (id: number) => void;
  onAnswer: (message: Message) => void;
  onClose: () => void;
}) {
  const t = useT();
  const ref = usePopover(onClose);
  const [thread, setThread] = useState<Thread | null>(null);
  const [gone, setGone] = useState(false);
  const follow = async (following: boolean) => {
    const res = await apiFetch(`${base}/messages/${id}/follow`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ following }),
    }).catch(() => null);
    if (res?.ok) setThread((t) => (t ? { ...t, following } : t));
  };
  useEffect(() => {
    setThread(null);
    setGone(false);
    fetch(`${base}/messages/${id}/thread`)
      .then((res) => (res.ok ? res.json() : Promise.reject(res.status)))
      .then((found: Thread) => setThread(found))
      .catch(() => setGone(true));
  }, [base, id]);
  const line = (m: Message, first: boolean) => (
    <li key={m.id} className={first ? "thread-root" : undefined}>
      <button type="button" onClick={() => (onJump(m.id), onClose())}>
        <Tile id={m.userId} name={m.displayName} src={m.avatar} size="sm" />
        <span>
          <strong>{m.displayName}</strong> <small>{dateTime(m.createdAt, local)}</small>
          <br />
          {plain(m.body).slice(0, 280) || t("a file")}
        </span>
      </button>
    </li>
  );
  return (
    <div className="popover pins thread" ref={ref} role="dialog" aria-label={t("Thread")}>
      <h2>{t("Thread")}</h2>
      {gone ? (
        <p className="quiet">{t("This conversation is no longer here.")}</p>
      ) : thread === null ? (
        <p className="quiet">{t("looking…")}</p>
      ) : (
        <>
          <ul>
            {line(thread.root, true)}
            {(thread.answers ?? []).map((m) => line(m, false))}
          </ul>
          {thread.hasMore && <p className="quiet">{t("The thread goes on: the rest is in the room.")}</p>}
          <p className="quiet">
            {thread.following ? t("You hear of new answers here.") : t("New answers here do not reach you.")}{" "}
            <button type="button" className="ghost" onClick={() => follow(!thread.following)}>
              {thread.following ? t("stop following") : t("follow it")}
            </button>
          </p>
          {!locked && (
            <p>
              <button type="button" className="button small" onClick={() => (onAnswer(thread.root), onClose())}>
                {t("Answer in this thread")}
              </button>
            </p>
          )}
        </>
      )}
    </div>
  );
}

// the two words that call a whole room, offered beside its people: the api
// reads them in a message as it always has. Ids below zero, so they are
// nobody's
const CALL_PEOPLE: Person[] = [
  { id: -1, username: "channel", displayName: "Everyone in this room", avatar: "", role: "member", statusEmoji: "", statusText: "", bio: "", timezone: "", bot: false },
  { id: -2, username: "here", displayName: "Everyone here right now", avatar: "", role: "member", statusEmoji: "", statusText: "", bio: "", timezone: "", bot: false },
];

// a picture, or a pdf, closer: Escape or a click anywhere around it puts it back
function Lightbox({ picture, onClose }: { picture: Attachment; onClose: () => void }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  useHeldFocus(box);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="lightbox" role="dialog" aria-modal="true" ref={box} aria-label={picture.filename} onClick={(e) => e.target === e.currentTarget && onClose()}>
      {picture.mime === "application/pdf" ? (
        <iframe src={`${picture.url}?preview`} title={picture.filename} />
      ) : (
        <img src={picture.url} alt={picture.filename} />
      )}
      <p>
        <span className="file-name">{picture.filename}</span> <span>{fileSize(picture.bytes)}</span>
        <a href={picture.url} download={picture.filename} className="ghost">
          <Icon name="download" size={16} /> {t("download")}
        </a>
        <button type="button" className="ghost" onClick={onClose} autoFocus>
          <Icon name="close" size={16} /> {t("close")}
        </button>
      </p>
    </div>
  );
}

export function Room({
  slug,
  detail,
  initial,
  initialHasMore,
  initialSaved,
  unread,
  readers,
  role,
  canWrite,
  me,
  maxUploadMb,
  inviteHref,
}: {
  slug: string;
  detail: ChannelDetail;
  initial: Message[];
  initialHasMore: boolean;
  initialSaved: number[];
  unread: number;
  readers: Person[];
  role: string;
  // false in a room of announcements, for whoever only reads it
  canWrite: boolean;
  me: { userId: number; username: string };
  maxUploadMb: number;
  // set when the reader is alone here and may invite: the room says how
  inviteHref?: string;
}) {
  const t = useT();
  const onProfile = useProfile();
  const { channel } = detail;
  const base = `/api/w/${slug}/channels/${channel.id}`;
  const local = useHydrated();
  const [messages, setMessages] = useState(initial);
  const [hasMore, setHasMore] = useState(initialHasMore);
  // the page is a window into the room's past: it was landed on from a search
  // hit, a pin or a quoted answer, and does not reach what is said now
  const [hasNewer, setHasNewer] = useState(false);
  const [loading, setLoading] = useState(false);
  const [typing, setTyping] = useState<Record<number, { name: string; until: number }>>({});
  const [flash, setFlash] = useState(0);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [showPins, setShowPins] = useState(false);
  const [thread, setThread] = useState(0);
  const [offline, setOffline] = useState(false);
  const [below, setBelow] = useState(0);
  const [away, setAway] = useState(false);
  const [zoom, setZoom] = useState<Attachment | null>(null);
  const [saved, setSaved] = useState(() => new Set(initialSaved));
  const [edit, setEdit] = useState({ id: 0, tick: 0 });
  const [touched, setTouched] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const keep = useRef<number | null>(null);
  const latest = useRef(0);
  latest.current = messages.length ? messages[messages.length - 1].id : 0;
  const past = useRef(false);
  past.current = hasNewer;
  const landing = useRef(0);
  const goLatest = useRef(() => {});

  // the line above what was said since the last visit: fixed at arrival
  const firstNew = useMemo(() => {
    const others = initial.filter((m) => m.userId !== me.userId);
    return unread > 0 && others.length > 0 ? others[Math.max(0, others.length - unread)].id : 0;
  }, []);

  // a guest's @channel calls nobody, and is shown as the plain words it is
  const { view } = useFrame();
  // what a message may name: the room's people, the two words that call it, and the workspace's groups
  const usernames = useMemo(
    () => new Set([...readers.map((p) => p.username), ...(role === "guest" ? [] : CALLS), ...(view.groups ?? []).map((g) => g.handle)]),
    [readers, role, view.groups],
  );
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
      // in the past there is nothing to catch up from: "after the last
      // message here" is the rest of the room, not what was missed
      if (catching || gone || past.current) return;
      catching = true;
      try {
        for (let round = 0; round < 6; round++) {
          const res = await fetch(`${base}/messages?limit=200${latest.current ? `&after=${latest.current}` : ""}`);
          if (!res.ok || gone) break;
          const page: MessageList = await res.json();
          const more = page.messages ?? [];
          if (more.length === 0) break;
          latest.current = more[more.length - 1].id;
          setMessages((list) => arrive(list, more));
          markRead();
          if (more.length < 200) break;
        }
      } catch {
      } finally {
        catching = false;
      }
    };
    // read from outside, a room is a page: what is said in it as it is said
    // is for the people in it, and the api would refuse the topic
    const listen: typeof subscribe = channel.left ? () => ({ close() {} }) as ReturnType<typeof subscribe> : subscribe;
    const room = listen(`channel:${channel.id}`, (event, data) => {
      if (event === "message") {
        if (past.current) {
          // appended here it would sit after a gap the page does not hold.
          // Somebody else's is counted; your own takes you to where it is
          if (data.userId === me.userId) goLatest.current();
          else setBelow((n) => n + 1);
          return;
        }
        setMessages((list) => arrive(list, [data]));
        setTyping(({ [data.userId]: _, ...rest }) => rest);
        if (!pinned.current && data.userId !== me.userId) setBelow((n) => n + 1);
        markRead();
      } else if (event === "message-edited") {
        setMessages((list) => list.map((m) => (m.id === data.id ? data : m)));
      } else if (event === "message-deleted") {
        setMessages((list) => {
          const answered = list.find((m) => m.id === data.id)?.replyTo?.id;
          const rest = list.filter((m) => m.id !== data.id);
          return answered ? rest.map((m) => (m.id === answered ? { ...m, answers: Math.max(0, m.answers - 1) } : m)) : rest;
        });
      } else if (event === "message-reactions") {
        setMessages((list) => list.map((m) => (m.id === data.id ? { ...m, reactions: data.reactions } : m)));
      } else if (event === "voice") {
        // a call began here, somebody joined it, it ended
        noteRoom(data);
      } else if (event === "typing") {
        if (data.userId !== me.userId) setTyping((now) => ({ ...now, [data.userId]: { name: data.displayName, until: Date.now() + TYPING_FOR } }));
      } else {
        // the relay's own count: it arrives each time the socket (re)joins
        catchUp();
      }
    }, {
      // While the socket was down, messages on the page may have been
      // edited, deleted or reacted to, and no event will say so now: the
      // page it shows is read again and laid over what is here. What was
      // said meanwhile is catchUp's, which runs beside this.
      onOpen: ({ reconnected }) => {
        if (reconnected) reread();
        // and whether a call is on here: one may have ended with the server
        if (reconnected) readRoom(slug, channel.id);
      },
    });
    const reread = async () => {
      if (gone || past.current) return;
      const res = await fetch(`${base}/messages`).catch(() => null);
      if (!res?.ok || gone || past.current) return;
      const fresh = ((await res.json()) as MessageList).messages ?? [];
      if (fresh.length === 0) return;
      // older than this page: untouched. Within it: as the server has it now
      setMessages((list) => merge(list.filter((m) => m.id < fresh[0].id), fresh));
    };
    const wire = () => setOffline(!navigator.onLine);
    wire();
    window.addEventListener("online", wire);
    window.addEventListener("offline", wire);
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
      window.removeEventListener("online", wire);
      window.removeEventListener("offline", wire);
    };
  }, [base, channel.id, me.userId]);

  const show = (id: number, smooth: boolean) => {
    const target = document.getElementById(`m-${id}`);
    if (!target) return false;
    pinned.current = false;
    target.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" });
    setFlash(id);
    setTimeout(() => setFlash((now) => (now === id ? 0 : now)), 2600);
    return true;
  };
  // a message that is not on the page - older than what was loaded - is
  // fetched with what surrounds it, and the page becomes that window. One
  // that has since been deleted is nowhere to land, and nothing moves
  async function land(id: number) {
    if (loading) return;
    setLoading(true);
    try {
      const res = await fetch(`${base}/messages?around=${id}`);
      if (!res.ok) return;
      const page: MessageList = await res.json();
      const found = page.messages ?? [];
      if (!found.some((m) => m.id === id)) return;
      pinned.current = false;
      landing.current = id;
      setMessages(found);
      setHasMore(page.hasMore);
      setHasNewer(page.hasNewer);
    } catch {
    } finally {
      setLoading(false);
    }
  }
  const jump = (id: number) => {
    if (show(id, true)) return true;
    land(id);
    return false;
  };
  const toLatest = async () => {
    setBelow(0);
    if (!past.current) {
      const el = scroller.current;
      if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
      return;
    }
    try {
      const res = await fetch(`${base}/messages`);
      if (!res.ok) return;
      const page: MessageList = await res.json();
      pinned.current = true;
      setMessages(page.messages ?? []);
      setHasMore(page.hasMore);
      setHasNewer(false);
    } catch {}
  };
  goLatest.current = toLatest;

  // arriving from a search hit lands on the message; with unread ones, on the
  // line above them; otherwise on the newest
  useEffect(() => {
    const wanted = /^#m-(\d+)$/.exec(location.hash);
    if (wanted && jump(Number(wanted[1]))) return;
    const line = firstNew ? document.getElementById("new-line") : null;
    if (line) {
      pinned.current = false;
      line.scrollIntoView({ block: "center" });
    } else if (scroller.current) {
      scroller.current.scrollTop = scroller.current.scrollHeight;
    }
  }, []);

  // a link to a message in the room already open changes the hash and
  // nothing else: no page loads, so nothing above runs again
  const jumpRef = useRef(jump);
  jumpRef.current = jump;
  useEffect(() => {
    const onHash = () => {
      const wanted = /^#m-(\d+)$/.exec(location.hash);
      if (wanted) jumpRef.current(Number(wanted[1]));
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (landing.current) {
      const id = landing.current;
      landing.current = 0;
      show(id, false);
    } else if (keep.current !== null) {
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
    } catch {
    } finally {
      setLoading(false);
    }
  }

  async function later() {
    if (loading || messages.length === 0) return;
    setLoading(true);
    try {
      const res = await fetch(`${base}/messages?after=${messages[messages.length - 1].id}`);
      if (res.ok) {
        const page: MessageList = await res.json();
        setMessages((list) => merge(list, page.messages ?? []));
        setHasNewer(page.hasNewer);
      }
    } catch {
    } finally {
      setLoading(false);
    }
  }

  const writers = Object.values(typing).map((t) => t.name);
  const title = channel.kind === "dm" ? channel.peerName : channel.name;
  const shared: Shared = {
    base,
    local,
    usernames,
    names,
    meId: me.userId,
    meName: me.username,
    locked: channel.archived || channel.left,
    canPin: detail.canPin,
    canManage: detail.canManage,
    onReply: setReplyingTo,
    onProfile,
    onJump: jump,
    onThread: setThread,
    onZoom: setZoom,
    edit,
    touched,
    onTouch: setTouched,
    saved,
    onSaved: (id, on) =>
      setSaved((kept) => {
        const next = new Set(kept);
        if (on) next.add(id);
        else next.delete(id);
        return next;
      }),
  };
  // the up arrow in an empty composer reaches for the last thing you said
  const editLast = () => {
    const last = [...messages].reverse().find((m) => m.userId === me.userId && m.body);
    if (!last || channel.archived) return false;
    setEdit((now) => ({ id: last.id, tick: now.tick + 1 }));
    return true;
  };

  return (
    <>
      {offline && (
        <p className="offline" role="status">
          {t("No connection. What is said here will not reach you, and what you write will not be sent, until the connection is back.")}
        </p>
      )}
      <div className="room-tools">
        <button type="button" className="ghost" onClick={() => setShowPins(!showPins)} aria-expanded={showPins} aria-label={t("Pinned messages")}>
          <Icon name="pin" size={16} /> <span className="wide-only">{t("Pinned")}</span>
        </button>
        {showPins && <Pins base={base} local={local} onJump={jump} onClose={() => setShowPins(false)} />}
        {thread > 0 && (
          <ThreadPanel base={base} id={thread} local={local} locked={channel.archived || channel.left} onJump={jump} onAnswer={setReplyingTo} onClose={() => setThread(0)} />
        )}
      </div>
      <div
        className="messages"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
          pinned.current = gap < 80;
          setAway(gap > 500);
          if (pinned.current) setBelow(0);
        }}
      >
        {hasMore ? (
          <button type="button" className="ghost earlier" onClick={earlier} disabled={loading}>
            <Icon name="up" size={15} /> {loading ? t("fetching…") : t("earlier messages")}
          </button>
        ) : (
          <div className="beginning">
            <h2>{channel.kind === "dm" ? t("You and {name}", { name: title }) : `#${title}`}</h2>
            <p>
              {channel.kind === "dm"
                ? t("This is where the two of you talk. Nobody else reads it.")
                : channel.kind === "private"
                  ? t("A room with a door: only the people added to it read what is said here.")
                  : t("The room begins here.")}
            </p>
            {inviteHref && (
              <p className="first-steps">
                {t("It is quiet because nobody else is here yet.")}{" "}
                <a className="button small" href={inviteHref}>
                  {t("Invite somebody")}
                </a>
              </p>
            )}
          </div>
        )}
        {/* said aloud as it arrives; an older page being read in is not news */}
        <ol role="log" aria-live={loading ? "off" : "polite"} aria-busy={loading} aria-label={t("Messages in {room}", { room: title })}>
          {messages.map((m, i) => {
            const prev = messages[i - 1];
            const newDay = !prev || dayKey(prev.createdAt, local) !== dayKey(m.createdAt, local);
            const fresh = m.id === firstNew;
            const compact =
              !newDay &&
              !fresh &&
              !m.replyTo &&
              prev.userId === m.userId &&
              new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < GROUP_WITHIN;
            return [
              newDay && (
                <li key={`day-${m.id}`} className="day" role="separator">
                  <span>{dayLabel(m.createdAt, local)}</span>
                </li>
              ),
              fresh && (
                <li key="new-line" id="new-line" className="day new-line" role="separator">
                  <span>{t("new since you were here")}</span>
                </li>
              ),
              <MessageItem key={m.id} message={m} compact={compact} flash={flash === m.id} shared={shared} />,
            ];
          })}
        </ol>
        {hasNewer && (
          <button type="button" className="ghost earlier" onClick={later} disabled={loading}>
            <Icon name="down" size={15} /> {loading ? t("fetching…") : t("later messages")}
          </button>
        )}
      </div>
      {/* the foot of the room: the way back to the latest message stands on
          it, above whatever height the field below has grown to */}
      <div className="room-foot">
      {(away || below > 0 || hasNewer) && (
        <button type="button" className="to-latest" onClick={toLatest}>
          <Icon name="down" size={16} /> {below > 0 ? t("{n} new", { n: below }) : t("latest")}
        </button>
      )}
      <p className="typing" aria-live="polite">
        {writers.length === 0
          ? " "
          : writers.length === 1
            ? t("{name} is writing…", { name: writers[0] })
            : writers.length === 2
              ? t("{first} and {second} are writing…", { first: writers[0], second: writers[1] })
              : t("several people are writing…")}
      </p>
      {zoom && <Lightbox picture={zoom} onClose={() => setZoom(null)} />}
      {channel.archived ? (
        <p className="archived-note">
          <Icon name="archive" size={16} /> {t("This room is archived: it can be read, and nothing more is said in it.")}
        </p>
      ) : channel.left ? (
        <form method="post" className="archived-note join-note">
          <CsrfField />
          <input type="hidden" name="intent" value="join" />
          <span>
            <Icon name="door" size={16} /> {t("You are not in this room. It is public, so you can read it; join to write in it, and to have it on your list.")}
          </span>
          <button type="submit" className="button small">
            {t("Join {room}", { room: title })}
          </button>
        </form>
      ) : !canWrite ? (
        <p className="archived-note">
          <Icon name="shield" size={16} /> {t("A room of announcements: its admins write here, and everybody reads and reacts.")}
        </p>
      ) : (
        <Composer
          base={base}
          draftKey={`piazza-draft-${channel.id}`}
          placeholder={channel.kind === "dm" ? t("Write to {name}", { name: title }) : t("Say something in #{room}", { room: title })}
          people={[
            ...readers.filter((p) => p.id !== me.userId),
            // offered only to whoever the workspace, and this room, let call it
            ...(channel.kind === "dm" || !detail.canCall ? [] : CALL_PEOPLE.map((p) => ({ ...p, displayName: t(p.displayName) }))),
            ...(channel.kind === "dm"
              ? []
              : (view.groups ?? []).map((g) => ({ ...CALL_PEOPLE[0], id: -100 - g.id, username: g.handle, displayName: `${g.name} (${(g.userIds ?? []).length})` }))),
          ]}
          maxUploadMb={maxUploadMb}
          onEditLast={editLast}
          replyingTo={replyingTo}
          onCancelReply={() => setReplyingTo(null)}
          onSent={(message) => {
            pinned.current = true;
            setBelow(0);
            setMessages((list) => arrive(list, [message]));
          }}
        />
      )}
      </div>
    </>
  );
}
