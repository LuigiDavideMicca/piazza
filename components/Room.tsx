import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { apiFetch, CsrfField, subscribe } from "borgo-framework";
import { MessageMore } from "@/components/MessageMore";
import { RoomLinks, saveLinks } from "@/components/RoomLinks";
import { MAX_ROOM_LINKS, titleFromWords } from "@/lib/roomlinks";
import { PollView } from "@/components/Poll";
import { highlight } from "@/lib/highlight";
import type { Attachment, ChannelDetail, Message, MessageList, Person, ThreadUnread } from "@/.borgo/api-types";
import { VoicePlayer } from "@/components/VoiceMessage";
import { Icon, Tile } from "@/components/bits";
import { Composer } from "@/components/Composer";
import { EmojiPicker, useHeldFocus, usePopover } from "@/components/EmojiPicker";
import { useFrame, useProfile } from "@/components/Shell";
import { VoiceLine } from "@/components/Voice";
import { noteRoom, readRoom } from "@/lib/voice";
import { draftKey } from "@/lib/drafts";
import { ThreadPlace } from "@/components/Thread";
import { ownName, QUICK, rememberEmoji } from "@/lib/emoji";
import { CALLS, clockTime, dateTime, dayKey, dayLabel, fileSize, plain, rich, useHydrated, type Inline } from "@/lib/format";
import { refused, useT } from "@/lib/i18n";
import { Sheet } from "./Sheet";
import { glide } from "@/lib/viewport";
import { fit, held, place, restore, WINDOW, type End, type Place } from "@/lib/window";

const GROUP_WITHIN = 5 * 60_000;
const TYPING_FOR = 4500;
const INLINE = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
// What a browser plays by itself. The type is the one the server read from
// the file's own bytes, not the one its name claims. A recording is listened
// to where it was posted; the file is still there to take away.
const VIDEO = new Set(["video/mp4", "video/webm"]);
const AUDIO = new Set(["audio/mpeg", "audio/wave", "audio/wav", "audio/x-wav", "audio/aiff", "audio/midi", "application/ogg"]);

export const merge = (list: Message[], more: Message[]) => {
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
        ) : block.kind === "table" ? (
          // wider than the message, it scrolls on its own and the page does not
          <div key={i} className="table-wrap" role="region" aria-label={t("A table")} tabIndex={0}>
            <table>
              <thead>
                <tr>
                  {(block.head ?? []).map((cell, j) => (
                    <th key={j} scope="col" className={block.align?.[j] ? `lean-${block.align[j]}` : undefined}>
                      <Spans parts={cell} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(block.rows ?? []).map((row, r) => (
                  <tr key={r}>
                    {row.map((cell, j) => (
                      <td key={j} className={block.align?.[j] ? `lean-${block.align[j]}` : undefined}>
                        <Spans parts={cell} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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

export type Shared = {
  // what comes before a message's number in its id on the page: the same
  // answer can be shown in the room and in its thread
  prefix: string;
  // set where the answers of one thread are shown: the message it hangs under
  inThread: number;
  // the threads under the messages on the page that wait for the reader
  waits: Map<number, number>;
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
  // opens the thread a message is in, at that message when one is given
  onThread: (id: number, at?: number) => void;
  onZoom: (picture: Attachment) => void;
  // the message the composer asked to edit with the up arrow, and when
  edit: { id: number; tick: number };
  // on a phone there is no hover: the message last touched shows its tools
  touched: number;
  onTouch: (id: number) => void;
  // what the reader kept for later, among the messages on the page
  saved: Set<number>;
  onSaved: (id: number, saved: boolean) => void;
  // puts a message among the links at the top of the room, for whoever may
  // pin there; what it answers is said under the menu
  onTopLink?: (message: Message) => Promise<string>;
};

// what the room shows of a thread under one of its messages: whose faces,
// how many answers, when the last one, and how many wait for the reader
function ThreadNote({ message, shared }: { message: Message; shared: Shared }) {
  const t = useT();
  const waits = shared.waits.get(message.id) ?? 0;
  const last = message.lastAnswerAt;
  const today = last ? dayKey(last, shared.local) === dayKey(new Date().toISOString(), shared.local) : false;
  return (
    <button type="button" className={waits > 0 ? "answers unread" : "answers"} onClick={() => shared.onThread(message.id)}>
      <span className="faces">
        {(message.faces ?? []).map((f) => (
          <Tile key={f.userId} id={f.userId} name={f.displayName} src={f.avatar} size="sm" />
        ))}
      </span>
      <strong>{message.answers === 1 ? t("1 answer") : t("{n} answers", { n: message.answers })}</strong>
      {last && <span className="last"> · {t("last at {time}", { time: today ? clockTime(last, shared.local) : dateTime(last, shared.local) })}</span>}
      {waits > 0 && <span className="badge">{t("{n} new", { n: waits })}</span>}
    </button>
  );
}

// a reaction as it is shown: the glyph, or the workspace's own picture
// by its :name:. A picture the workspace has since removed is its name,
// as it would be in a message
function ReactionGlyph({ emoji, pictures }: { emoji: string; pictures: Map<string, string> }) {
  const name = ownName(emoji);
  const url = name === null ? undefined : pictures.get(name);
  if (url) return <img className="glyph own" src={url} alt={emoji} width={18} height={18} loading="lazy" />;
  return <span className={name === null ? "glyph" : "glyph gone"}>{emoji}</span>;
}

export function MessageItem({ message, compact, flash, shared }: { message: Message; compact: boolean; flash: boolean; shared: Shared }) {
  const t = useT();
  const { base, local, meId, locked } = shared;
  const mine = message.userId === meId;
  const frame = useFrame();
  // somebody the workspace deactivated: what they wrote stays, marked
  const away = (frame.view.deactivated ?? []).includes(message.userId);
  const pictures = useMemo(() => new Map((frame.view.emoji ?? []).map((e) => [e.name, e.url])), [frame.view.emoji]);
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
  // an answer shown in the room's flow leads to its thread
  const fromThread = !shared.inThread && message.threadRoot > 0;

  // what is left of a message deleted with answers under it: their place
  if (message.deleted) {
    return (
      <li id={`${shared.prefix}${message.id}`} className={`message gone${flash ? " flash" : ""}`}>
        <div className="gutter" />
        <div className="said">
          <p className="gone-note">
            <Icon name="trash" size={14} /> {t("This message was deleted.")}
          </p>
          {!shared.inThread && message.answers > 0 && <ThreadNote message={message} shared={shared} />}
        </div>
      </li>
    );
  }

  return (
    <li
      id={`${shared.prefix}${message.id}`}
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
        {message.replyTo && message.replyTo.id !== shared.inThread && (
          <button
            type="button"
            className="quote"
            title={fromThread ? t("Open the thread") : undefined}
            onClick={() => (fromThread ? shared.onThread(message.threadRoot, message.id) : shared.onJump(message.replyTo!.id))}
          >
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
            {away && <span className="away-mark">{t("deactivated")}</span>}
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
              a.voiceMs > 0 ? (
                <li key={a.id} className="voice">
                  <VoicePlayer file={a} />
                </li>
              ) : INLINE.has(a.mime) && !a.huge ? (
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
                    <img src={shownFrom(a)} alt={a.filename} loading="lazy" decoding="async" style={pictureBox(a)} />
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
        {!shared.inThread && message.answers > 0 && <ThreadNote message={message} shared={shared} />}
        {(message.reactions ?? []).length > 0 && (
          <ul className="reactions">
            {(message.reactions ?? []).map((r) => {
              const by = r.userIds ?? [];
              return (
                <li key={r.emoji}>
                  <button
                    type="button"
                    className={by.includes(meId) ? "reaction mine" : "reaction"}
                    // one of these is yours: pressing it again takes it back
                    aria-pressed={by.includes(meId)}
                    onClick={() => react(r.emoji)}
                    disabled={locked}
                    title={by.map((id) => shared.names.get(id) ?? t("someone")).join(", ")}
                    aria-label={`${r.emoji}, ${by.length}`}
                  >
                    <ReactionGlyph emoji={r.emoji} pictures={pictures} /> {by.length}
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
            {refused(t, error)}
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
          {picking && <EmojiPicker align="right" onPick={react} onClose={() => setPicking(false)} ours={frame.view.emoji ?? []} reacting />}
          {more && (
            <MessageMore
              base={base}
              message={message}
              saved={kept}
              local={local}
              onSaved={shared.onSaved}
              onTopLink={shared.onTopLink && !message.deleted && (!message.threadRoot || message.alsoInRoom) ? () => shared.onTopLink!(message) : undefined}
              onClose={() => setMore(false)}
            />
          )}
        </div>
      )}
    </li>
  );
}

function Pins({ base, local, onJump, onClose, onLinks }: { base: string; local: boolean; onJump: (id: number) => void; onClose: () => void; onLinks?: () => void }) {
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
    <Sheet onClose={onClose}>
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
      {onLinks && (
        <button type="button" className="ghost pins-links" onClick={() => (onClose(), onLinks())}>
          <Icon name="link" size={16} /> {t("Keep a link at the top of this room")}
        </button>
      )}
    </div>
    </Sheet>
  );
}

// the two words that call a whole room, offered beside its people: the api
// reads them in a message as it always has. Ids below zero, so they are
// nobody's
const CALL_PEOPLE: Person[] = [
  { id: -1, username: "channel", displayName: "Everyone in this room", avatar: "", role: "member", statusEmoji: "", statusText: "", bio: "", timezone: "", bot: false, until: null },
  { id: -2, username: "here", displayName: "Everyone here right now", avatar: "", role: "member", statusEmoji: "", statusText: "", bio: "", timezone: "", bot: false, until: null },
];

// a room shows a picture from its small copy where there is one; a gif
// itself, which may move
const shownFrom = (a: Attachment) => (a.thumb && a.mime !== "image/gif" ? a.thumb : a.url);

// the box a picture fills, known before a byte of it arrives: as wide as it
// is shown (at most 22rem wide and 18rem tall, never wider than the
// message), and as tall as its shape says. Nothing moves when it loads
function pictureBox(a: Attachment): React.CSSProperties | undefined {
  if (!a.width || !a.height) return undefined;
  const width = Math.min(a.width, 352, (288 * a.width) / a.height);
  return { width: `${Math.round(width)}px`, aspectRatio: `${a.width} / ${a.height}`, height: "auto" };
}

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
  initialWaits,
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
  // the threads on the first page that wait for the reader
  initialWaits: ThreadUnread[];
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
  const [showPins, setShowPins] = useState(false);
  // the links at the top of the room, as the api last said them, and whether
  // they are being changed here
  const [links, setLinks] = useState(detail.links ?? []);
  const [editingLinks, setEditingLinks] = useState(false);
  const linksRef = useRef(links);
  linksRef.current = links;
  // the thread open beside the room: asked of any message of it, and at
  // that message when a link led there
  const [thread, setThread] = useState<{ id: number; at: number; tick: number } | null>(null);
  const openThread = (id: number, at = 0) => setThread((now) => ({ id, at, tick: (now?.tick ?? 0) + 1 }));
  const [waits, setWaits] = useState(() => new Map(initialWaits.map((w) => [w.rootId, w.unread])));
  // each page read says which of its threads wait: what it says replaces what was known of them
  const noteWaits = (page: MessageList) =>
    setWaits((known) => {
      const next = new Map(known);
      for (const m of page.messages ?? []) next.delete(m.id);
      for (const w of page.unread ?? []) next.set(w.rootId, w.unread);
      return next;
    });
  const [offline, setOffline] = useState(false);
  const [below, setBelow] = useState(0);
  const [away, setAway] = useState(false);
  const [zoom, setZoom] = useState<Attachment | null>(null);
  const [saved, setSaved] = useState(() => new Set(initialSaved));
  const [edit, setEdit] = useState({ id: 0, tick: 0 });
  const [touched, setTouched] = useState(0);
  // the tools of a touched message are drawn under it. For a message at the
  // foot of the room that was under the field, where no finger reaches: the
  // room moves up by what it takes to show them
  useEffect(() => {
    if (!touched) return;
    const frame = requestAnimationFrame(() => document.querySelector(`#m-${touched} .tools`)?.scrollIntoView({ block: "nearest" }));
    return () => cancelAnimationFrame(frame);
  }, [touched]);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  // where the reader stood, to stand there again once the page has changed
  // above them: an earlier page read in, the oldest messages let go
  const stood = useRef<Place | null>(null);
  // which end of the window gives way when it is too long: the newest only
  // right after an earlier page came in at its head
  const drop = useRef<End>("older");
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
          // the window may have become one into the past meanwhile, holding
          // the reader where they were: what follows is no longer its foot
          if (!res.ok || gone || past.current) break;
          const page: MessageList = await res.json();
          const more = page.messages ?? [];
          if (more.length === 0) break;
          latest.current = more[more.length - 1].id;
          setMessages((list) => merge(list, more));
          noteWaits(page);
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
    const said = (data: Message) => {
      if (past.current) {
        // appended here it would sit after a gap the page does not hold.
        // Somebody else's is counted; your own takes you to where it is
        if (data.userId === me.userId) goLatest.current();
        else setBelow((n) => n + 1);
        return;
      }
      setMessages((list) => merge(list, [data]));
      setTyping(({ [data.userId]: _, ...rest }) => rest);
      if (!pinned.current && data.userId !== me.userId) setBelow((n) => n + 1);
      markRead();
    };
    const room = listen(`channel:${channel.id}`, (event, data) => {
      if (event === "message") {
        said(data);
      } else if ((event as string) === "messages") {
        // a busy room's messages come a few at a time, in the order they
        // were said (api/fanout.go)
        for (const m of (data as unknown as { messages: Message[] }).messages ?? []) said(m);
      } else if (event === "message-edited") {
        setMessages((list) => list.map((m) => (m.id === data.id ? data : m)));
      } else if (event === "message-deleted") {
        setMessages((list) => list.filter((m) => m.id !== data.id));
      } else if (event === "thread") {
        // a thread under a message of this room moved: how many answers,
        // when the last, whose - not what was said
        setMessages((list) => list.map((m) => (m.id === data.rootId ? { ...m, answers: data.answers, lastAnswerAt: data.lastAnswerAt, faces: data.faces } : m)));
      } else if (event === "message-reactions") {
        setMessages((list) => list.map((m) => (m.id === data.id ? { ...m, reactions: data.reactions } : m)));
      } else if (event === "voice") {
        // a call began here, somebody joined it, it ended
        noteRoom(data);
      } else if (event === "links") {
        // somebody changed the links at the top of the room
        setLinks(data.links ?? []);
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
    // which threads wait for this reader is said to them alone, on the
    // sidebar's socket (Shell), which passes it on here
    const own = (e: Event) => {
      const { event, data } = (e as CustomEvent<{ event: string; data: any }>).detail;
      if (event === "thread-activity" && data.channelId === channel.id) setWaits((known) => new Map(known).set(data.rootId, (known.get(data.rootId) ?? 0) + 1));
      if (event === "thread-read" && data.workspace === slug) setWaits((known) => (data.rootId ? new Map([...known].filter(([root]) => root !== data.rootId)) : new Map()));
      if (event === "read-all" && data.workspace === slug) setWaits(new Map());
    };
    window.addEventListener("piazza:own", own);
    const reread = async () => {
      if (gone || past.current) return;
      const res = await fetch(`${base}/messages`).catch(() => null);
      if (!res?.ok || gone || past.current) return;
      const page: MessageList = await res.json();
      const fresh = page.messages ?? [];
      noteWaits(page);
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
    // put back among the unread from a message's menu: the read this page
    // was about to send is not sent
    const heldUnread = (e: Event) => {
      if ((e as CustomEvent<number>).detail === channel.id) clearTimeout(reading);
    };
    window.addEventListener("piazza:unread", heldUnread);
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
      window.removeEventListener("piazza:unread", heldUnread);
      room.close();
      window.removeEventListener("piazza:own", own);
      document.removeEventListener("visibilitychange", awake);
      window.removeEventListener("online", catchUp);
      window.removeEventListener("online", wire);
      window.removeEventListener("offline", wire);
    };
  }, [base, channel.id, me.userId, slug]);

  const show = (id: number, smooth: boolean) => {
    const target = document.getElementById(`m-${id}`);
    if (!target) return false;
    pinned.current = false;
    target.scrollIntoView({ block: "center", behavior: smooth ? glide() : "auto" });
    setFlash(id);
    setTimeout(() => setFlash((now) => (now === id ? 0 : now)), 2600);
    return true;
  };
  // a message that is not on the page - older than what was loaded - is
  // fetched with what surrounds it, and the page becomes that window. One
  // that is not in the room's flow at all is an answer that stayed in its
  // thread, and the thread opens at it; if it has since been deleted, the
  // thread says so
  async function land(id: number) {
    if (loading) return;
    setLoading(true);
    try {
      const res = await fetch(`${base}/messages?around=${id}`);
      if (!res.ok) return;
      const page: MessageList = await res.json();
      const found = page.messages ?? [];
      if (!found.some((m) => m.id === id)) return openThread(id, id);
      pinned.current = false;
      landing.current = id;
      noteWaits(page);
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
      if (el) el.scrollTo({ top: el.scrollHeight, behavior: glide() });
      return;
    }
    try {
      const res = await fetch(`${base}/messages`);
      if (!res.ok) return;
      const page: MessageList = await res.json();
      pinned.current = true;
      noteWaits(page);
      setMessages(page.messages ?? []);
      setHasMore(page.hasMore);
      setHasNewer(false);
    } catch {}
  };
  goLatest.current = toLatest;

  // arriving from a search hit lands on the message; with unread ones, on the
  // line above them; otherwise on the newest. #t-<id> is the thread of a
  // message, opened where its reader left it
  useEffect(() => {
    const wanted = /^#m-(\d+)$/.exec(location.hash);
    if (wanted && jump(Number(wanted[1]))) return;
    const talk = /^#t-(\d+)$/.exec(location.hash);
    if (talk) openThread(Number(talk[1]));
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
      const talk = /^#t-(\d+)$/.exec(location.hash);
      if (talk) openThread(Number(talk[1]));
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
    } else if (stood.current) {
      restore(el, "m-", stood.current);
      stood.current = null;
    } else if (pinned.current) {
      el.scrollTop = el.scrollHeight;
    }
    // the page holds a window of the room, not all of it read so far: past
    // WINDOW messages it lets go of one end, and says there is more there.
    // Never of the message being read, edited, touched, shown or focused
    const end = drop.current;
    drop.current = "older";
    if (messages.length <= WINDOW) return;
    const here = pinned.current ? null : place(el, "m-");
    const cut = fit(messages, end, [flash, touched, here?.id ?? 0, ...held(el, "m-")].filter(Boolean));
    if (cut.list === messages) return;
    stood.current = here;
    if (cut.older) setHasMore(true);
    // a window into the past, as after a jump: what is said now is counted
    if (cut.newer) setHasNewer(true);
    setMessages(cut.list);
  }, [messages]);

  async function earlier() {
    if (loading || messages.length === 0) return;
    setLoading(true);
    try {
      const res = await fetch(`${base}/messages?before=${messages[0].id}`);
      if (res.ok) {
        const page: MessageList = await res.json();
        const el = scroller.current;
        stood.current = el ? place(el, "m-") : null;
        drop.current = "newer";
        noteWaits(page);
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
        noteWaits(page);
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
    prefix: "m-",
    inThread: 0,
    waits,
    base,
    local,
    usernames,
    names,
    meId: me.userId,
    meName: me.username,
    locked: channel.archived || channel.left,
    canPin: detail.canPin,
    // whoever keeps the room in order: its admins and its moderators
    canManage: detail.canManage || detail.canModerate,
    onTopLink: detail.canPin ? topLink : undefined,
    // an answer is written in the thread of what it answers
    onReply: (message) => openThread(message.threadRoot || message.id),
    onProfile,
    onJump: jump,
    onThread: openThread,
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
  // a message put among the links at the top, after those already there
  async function topLink(message: Message): Promise<string> {
    const now = linksRef.current;
    if (now.some((l) => l.messageId === message.id)) return t("It is at the top of this room already.");
    if (now.length >= MAX_ROOM_LINKS) return t("A room keeps ten links at its top, at most.");
    const said = await saveLinks(base, [
      ...now.map((l) => ({ title: l.title, url: l.url, messageId: l.messageId })),
      { title: titleFromWords(plain(message.body), t("A message")), url: "", messageId: message.id },
    ]);
    if (said.error) return refused(t, said.error);
    setLinks(said.links ?? []);
    return t("It is at the top of the room now.");
  }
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
          {t("No connection. What is said here will not reach you until it is back. What you write waits on this device, and is sent then.")}
        </p>
      )}
      <div className="room-tools">
        <button type="button" className="ghost" onClick={() => setShowPins(!showPins)} aria-expanded={showPins} aria-label={t("Pinned messages")}>
          <Icon name="pin" size={16} /> <span className="wide-only">{t("Pinned")}</span>
        </button>
        {showPins && <Pins base={base} local={local} onJump={jump} onClose={() => setShowPins(false)} onLinks={detail.canPin && links.length === 0 ? () => setEditingLinks(true) : undefined} />}
      </div>
      <RoomLinks
        base={base}
        links={links}
        canEdit={detail.canPin}
        editing={editingLinks}
        onEditing={setEditingLinks}
        onSaved={setLinks}
        onJump={jump}
        slug={slug}
        channelId={channel.id}
      />
      {thread && (
        <ThreadPlace
          key={thread.id}
          base={base}
          open={thread}
          room={shared}
          people={readers.filter((p) => p.id !== me.userId)}
          maxUploadMb={maxUploadMb}
          canWrite={canWrite && !channel.archived}
          live={!channel.left}
          onClose={() => setThread(null)}
        />
      )}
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
                ? channel.group
                  ? t("This is where you talk together. Nobody else reads it: somebody added later is in a new conversation, and does not read this one.")
                  : t("This is where the two of you talk. Nobody else reads it.")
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
        {/* said aloud as it arrives; an older page being read in is not news,
            and nor is a count of reactions changing. The log is around the
            list, not the list itself: a list of messages stays a list */}
        <div role="log" aria-live={loading ? "off" : "polite"} aria-relevant="additions" aria-busy={loading} aria-label={t("Messages in {room}", { room: title })}>
        <ol>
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
            // a new day, and where the new messages begin, are items of the
            // list like the messages, read in their place: a list holds
            // items and nothing else, a separator included
            return [
              newDay && (
                <li key={`day-${m.id}`} className="day">
                  <span>{dayLabel(m.createdAt, local)}</span>
                </li>
              ),
              fresh && (
                <li key="new-line" id="new-line" className="day new-line">
                  <span>{t("new since you were here")}</span>
                </li>
              ),
              <MessageItem key={m.id} message={m} compact={compact} flash={flash === m.id} shared={shared} />,
            ];
          })}
        </ol>
        </div>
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
          draftKey={draftKey(me.userId, String(channel.id))}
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
          replyingTo={null}
          onCancelReply={() => {}}
          onSent={(message) => {
            pinned.current = true;
            setBelow(0);
            setMessages((list) => merge(list, [message]));
          }}
        />
      )}
      </div>
    </>
  );
}
