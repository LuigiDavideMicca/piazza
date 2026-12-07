import { useEffect, useRef, useState } from "react";
import { apiFetch } from "borgo-framework";
import type { Attachment, Gif, Message, Person } from "@/.borgo/api-types";
import { Icon, Tile } from "@/components/bits";
import { EmojiPicker } from "@/components/EmojiPicker";
import { AskPanel, LaterPanel } from "@/components/ComposerPanels";
import { GifPicker } from "@/components/GifPicker";
import { fileSize, plain } from "@/lib/format";
import { parts, refused, useT } from "@/lib/i18n";
import { useFrame } from "@/components/Shell";
import { byTouch } from "@/lib/viewport";

const TYPING_EVERY = 3000;
const MAX_FILES = 10;

type Suggest = { from: number; query: string; pick: number };

export function Composer({
  base,
  draftKey,
  placeholder,
  people,
  maxUploadMb,
  onEditLast,
  replyingTo,
  onCancelReply,
  onSent,
  thread = 0,
}: {
  base: string;
  draftKey: string;
  placeholder: string;
  people: Person[];
  maxUploadMb: number;
  // true when there was a message of the writer's own to edit
  onEditLast: () => boolean;
  replyingTo: Message | null;
  onCancelReply: () => void;
  onSent: (message: Message) => void;
  // the field of a thread: the message it hangs under. What is written is
  // an answer there, and goes to the room as well only if its author says so
  thread?: number;
}) {
  const t = useT();
  const [draft, setDraft] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  // said quietly, where the hint is: nothing went wrong, something is to be known
  const [notice, setNotice] = useState("");
  const [dragging, setDragging] = useState(false);
  const { view } = useFrame();
  const [suggest, setSuggest] = useState<Suggest | null>(null);
  const [panel, setPanel] = useState<"" | "emoji" | "gif" | "ask" | "later">("");
  const [alsoInRoom, setAlsoInRoom] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const lastTyping = useRef(0);

  // what was half written in this room is still there on the way back
  useEffect(() => {
    try {
      setDraft(localStorage.getItem(draftKey) ?? "");
    } catch {}
  }, [draftKey]);
  useEffect(() => {
    try {
      if (draft) localStorage.setItem(draftKey, draft);
      else localStorage.removeItem(draftKey);
    } catch {}
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [draft, draftKey]);

  useEffect(() => {
    if (replyingTo) area.current?.focus();
  }, [replyingTo]);
  // a thread is opened to be answered in. Under a finger the field is not
  // given the focus unasked: it would bring the keyboard up over the thread
  useEffect(() => {
    if (thread && !byTouch()) area.current?.focus();
  }, [thread]);

  const matches = suggest
    ? people.filter((p) => p.username.startsWith(suggest.query) || p.displayName.toLowerCase().startsWith(suggest.query)).slice(0, 6)
    : [];

  function track(value: string, caret: number) {
    const found = /(^|[^a-z0-9._@-])@([a-z0-9._-]{0,30})$/i.exec(value.slice(0, caret));
    setSuggest(found ? { from: caret - found[2].length - 1, query: found[2].toLowerCase(), pick: 0 } : null);
  }

  function insert(text: string, from?: number) {
    const el = area.current;
    const end = el?.selectionStart ?? draft.length;
    const start = from ?? end;
    const next = draft.slice(0, start) + text + draft.slice(end);
    setDraft(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + text.length, start + text.length);
    });
  }

  function complete(person: Person) {
    if (!suggest) return;
    insert(`@${person.username} `, suggest.from);
    setSuggest(null);
  }

  async function upload(list: File[]) {
    const room = MAX_FILES - files.length;
    if (list.length > room) setError(t("up to {n} files on a message", { n: MAX_FILES }));
    for (const file of list.slice(0, Math.max(0, room))) {
      // refused here, before the bytes travel only to be turned away
      if (file.size > maxUploadMb * 1024 * 1024) {
        setError(t("{file} is over the {mb} MB a file may weigh", { file: file.name, mb: maxUploadMb }));
        continue;
      }
      setUploading((n) => n + 1);
      try {
        const form = new FormData();
        form.append("file", file, file.name || "pasted.png");
        const res = await apiFetch(`${base}/attachments`, { method: "POST", body: form });
        if (res.ok) {
          const stored: Attachment = await res.json();
          setFiles((now) => [...now, stored]);
          setError("");
        } else if (res.status === 413) {
          setError(t("{file} is over the {mb} MB a file may weigh", { file: file.name, mb: maxUploadMb }));
        } else {
          setError((await res.json().catch(() => null))?.error ?? t("{file} could not be uploaded", { file: file.name }));
        }
      } catch {
        setError(t("{file} could not be uploaded: the connection dropped", { file: file.name }));
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }

  // a picked gif is fetched through this app and sent as a file of its own:
  // the message never points at somebody else's server
  async function attachGif(gif: Gif) {
    setPanel("");
    setUploading((n) => n + 1);
    try {
      const res = await fetch(gif.full);
      if (!res.ok) throw new Error();
      const name = `${(gif.title || "gif").replace(/[^a-z0-9]+/gi, "-").slice(0, 40) || "gif"}.gif`;
      await upload([new File([await res.blob()], name, { type: "image/gif" })]);
    } catch {
      setError(t("that gif could not be fetched"));
    } finally {
      setUploading((n) => n - 1);
    }
  }

  async function discard(file: Attachment) {
    setFiles((now) => now.filter((f) => f.id !== file.id));
    await apiFetch(file.url, { method: "DELETE" }).catch(() => {});
  }

  async function send() {
    const body = draft.trim();
    if ((!body && files.length === 0) || sending || uploading > 0) return;
    const sent = draft;
    setSending(true);
    try {
      const res = await apiFetch(`${base}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body, attachments: files.map((f) => f.id), replyTo: replyingTo?.id ?? thread, alsoInRoom: thread > 0 && alsoInRoom }),
      });
      if (res.ok) {
        const message: Message = await res.json();
        onSent(message);
        // it was sent, and its call rang nobody: only its author is told
        setNotice(message.callRefused ? t("Sent. @channel and @here are for the admins here: in your message they are plain words, and rang nobody.") : "");
        // what was typed while this one was on its way is the start of the
        // next message, not something to clear with the one that was sent
        setDraft((now) => (now === sent ? "" : now.startsWith(sent) ? now.slice(sent.length).trimStart() : now));
        setFiles([]);
        setError("");
        // said in the room once, because it was asked for once
        setAlsoInRoom(false);
        onCancelReply();
      } else {
        setError((await res.json().catch(() => null))?.error ?? t("that could not be sent"));
      }
    } catch {
      setError(t("that could not be sent: the connection dropped"));
    } finally {
      setSending(false);
      area.current?.focus();
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (suggest && matches.length > 0) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : matches.length - 1;
        setSuggest({ ...suggest, pick: (suggest.pick + step) % matches.length });
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        complete(matches[suggest.pick]);
        return;
      }
      if (e.key === "Escape") {
        setSuggest(null);
        return;
      }
    }
    if (e.key === "Escape" && replyingTo) onCancelReply();
    if (e.key === "ArrowUp" && !draft && !e.shiftKey && !e.altKey && onEditLast()) {
      e.preventDefault();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  }

  function onChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    setDraft(e.target.value);
    track(e.target.value, e.target.selectionStart);
    const now = Date.now();
    // who is writing is said to the room: an answer in a thread is not the room's
    if (!thread && e.target.value.trim() && now - lastTyping.current > TYPING_EVERY) {
      lastTyping.current = now;
      apiFetch(`${base}/typing`, { method: "POST" }).catch(() => {});
    }
  }

  return (
    <form
      className={dragging ? "composer dragging" : "composer"}
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        upload([...e.dataTransfer.files]);
      }}
    >
      {panel === "emoji" && <EmojiPicker onPick={(glyph) => insert(glyph)} onClose={() => setPanel("")} ours={view.emoji ?? []} />}
      {panel === "gif" && <GifPicker onPick={attachGif} onClose={() => setPanel("")} />}
      {panel === "ask" && <AskPanel base={base} onAsked={() => setPanel("")} onClose={() => setPanel("")} />}
      {panel === "later" && (
        <LaterPanel
          base={base}
          draft={draft}
          onClose={() => setPanel("")}
          onSent={() => {
            setPanel("");
            setDraft("");
          }}
        />
      )}
      {suggest && matches.length > 0 && (
        <ul className="popover suggest" role="listbox" aria-label={t("People to mention")}>
          {matches.map((p, i) => (
            <li key={p.id} role="option" aria-selected={i === suggest.pick}>
              <button type="button" className={i === suggest.pick ? "picked" : undefined} onMouseDown={(e) => (e.preventDefault(), complete(p))}>
                <Tile id={p.id} name={p.displayName} src={p.avatar} size="sm" />
                <span>{p.displayName}</span>
                <span className="quiet">@{p.username}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {replyingTo && (
        <div className="replying">
          <Icon name="reply" size={16} />
          <span>
            {parts(t("Answering {name}:"), { name: <strong>{replyingTo.displayName}</strong> })} {plain(replyingTo.body).slice(0, 90) || t("a file")}
          </span>
          <button type="button" className="ghost" onClick={onCancelReply} aria-label={t("Stop answering")}>
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
      {(files.length > 0 || uploading > 0) && (
        <ul className="pending">
          {files.map((f) => (
            <li key={f.id}>
              {f.mime.startsWith("image/") ? <img src={f.url} alt="" /> : <Icon name="file" />}
              <span className="file-name">{f.filename}</span>
              <span className="quiet">{fileSize(f.bytes)}</span>
              <button type="button" className="ghost" onClick={() => discard(f)} aria-label={t("Remove {file}", { file: f.filename })}>
                <Icon name="close" size={14} />
              </button>
            </li>
          ))}
          {uploading > 0 && <li className="quiet">{t("uploading…")}</li>}
        </ul>
      )}
      <textarea
        ref={area}
        rows={1}
        value={draft}
        placeholder={placeholder}
        aria-label={t("Message")}
        maxLength={8000}
        onChange={onChange}
        onKeyDown={onKeyDown}
        onBlur={() => setSuggest(null)}
        onPaste={(e) => {
          const pasted = [...e.clipboardData.files];
          if (pasted.length > 0) {
            e.preventDefault();
            upload(pasted);
          }
        }}
      />
      <div className="composer-bar">
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            upload([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
        <button type="button" className="ghost tool" onClick={() => picker.current?.click()} aria-label={t("Attach files")} title={t("Attach files, or paste or drop them")}>
          <Icon name="clip" />
        </button>
        <button type="button" className="ghost tool" onClick={() => setPanel(panel === "emoji" ? "" : "emoji")} aria-label={t("Emoji")} aria-expanded={panel === "emoji"}>
          <Icon name="smile" />
        </button>
        <button type="button" className="ghost tool gif-button" onClick={() => setPanel(panel === "gif" ? "" : "gif")} aria-label={t("Gif")} aria-expanded={panel === "gif"}>
          GIF
        </button>
        {/* a question is asked of the room, and what is sent later is said in it */}
        {!thread && (
          <button type="button" className="ghost tool" onClick={() => setPanel(panel === "ask" ? "" : "ask")} aria-label={t("Ask the room")} title={t("Ask the room a question with choices")} aria-expanded={panel === "ask"}>
            <Icon name="poll" />
          </button>
        )}
        {!thread && (
          <button type="button" className="ghost tool" onClick={() => setPanel(panel === "later" ? "" : "later")} aria-label={t("Send later")} title={t("Send what is written at a time you choose")} aria-expanded={panel === "later"}>
            <Icon name="clock" />
          </button>
        )}
        {thread > 0 && (
          <label className="also-in-room">
            <input type="checkbox" checked={alsoInRoom} onChange={(e) => setAlsoInRoom(e.target.checked)} /> {t("also say it in the room")}
          </label>
        )}
        {error ? (
          <p className="error" role="alert">
            {refused(t, error)}
          </p>
        ) : notice ? (
          <p className="hint notice-quiet" role="status">
            {notice}
          </p>
        ) : (
          <p className="hint">
            {parts(t("{enter} sends · {shift}+{enter} new line · {up} edits your last · {bold} {italic} {code}"), {
              enter: <kbd>Enter</kbd>,
              shift: <kbd>Shift</kbd>,
              up: <kbd>↑</kbd>,
              bold: <code>**bold**</code>,
              italic: <code>*italic*</code>,
              code: <code>`code`</code>,
            })}
          </p>
        )}
        <button type="submit" className="button send" disabled={sending || uploading > 0 || (!draft.trim() && files.length === 0)} aria-label={t("Send")}>
          <Icon name="send" />
        </button>
      </div>
    </form>
  );
}
