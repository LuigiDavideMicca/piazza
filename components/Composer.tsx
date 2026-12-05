import { useEffect, useRef, useState } from "react";
import { apiFetch } from "borgo-framework";
import type { Attachment, Gif, Message, Person } from "@/.borgo/api-types";
import { Icon, Tile } from "@/components/bits";
import { EmojiPicker } from "@/components/EmojiPicker";
import { AskPanel, LaterPanel } from "@/components/ComposerPanels";
import { GifPicker } from "@/components/GifPicker";
import { fileSize, plain } from "@/lib/format";
import { useFrame } from "@/components/Shell";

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
}) {
  const [draft, setDraft] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const { view } = useFrame();
  const [suggest, setSuggest] = useState<Suggest | null>(null);
  const [panel, setPanel] = useState<"" | "emoji" | "gif" | "ask" | "later">("");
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
    if (list.length > room) setError(`up to ${MAX_FILES} files on a message`);
    for (const file of list.slice(0, Math.max(0, room))) {
      // refused here, before the bytes travel only to be turned away
      if (file.size > maxUploadMb * 1024 * 1024) {
        setError(`${file.name} is over the ${maxUploadMb} MB a file may weigh`);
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
          setError(`${file.name} is over the ${maxUploadMb} MB a file may weigh`);
        } else {
          setError((await res.json().catch(() => null))?.error ?? `${file.name} could not be uploaded`);
        }
      } catch {
        setError(`${file.name} could not be uploaded: the connection dropped`);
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
      setError("that gif could not be fetched");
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
        body: JSON.stringify({ body, attachments: files.map((f) => f.id), replyTo: replyingTo?.id ?? 0 }),
      });
      if (res.ok) {
        onSent(await res.json());
        // what was typed while this one was on its way is the start of the
        // next message, not something to clear with the one that was sent
        setDraft((now) => (now === sent ? "" : now.startsWith(sent) ? now.slice(sent.length).trimStart() : now));
        setFiles([]);
        setError("");
        onCancelReply();
      } else {
        setError((await res.json().catch(() => null))?.error ?? "that could not be sent");
      }
    } catch {
      setError("that could not be sent: the connection dropped");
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
    if (e.target.value.trim() && now - lastTyping.current > TYPING_EVERY) {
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
        <ul className="popover suggest" role="listbox" aria-label="People to mention">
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
            Answering <strong>{replyingTo.displayName}</strong>: {plain(replyingTo.body).slice(0, 90) || "a file"}
          </span>
          <button type="button" className="ghost" onClick={onCancelReply} aria-label="Stop answering">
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
              <button type="button" className="ghost" onClick={() => discard(f)} aria-label={`Remove ${f.filename}`}>
                <Icon name="close" size={14} />
              </button>
            </li>
          ))}
          {uploading > 0 && <li className="quiet">uploading…</li>}
        </ul>
      )}
      <textarea
        ref={area}
        rows={1}
        value={draft}
        placeholder={placeholder}
        aria-label="Message"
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
        <button type="button" className="ghost tool" onClick={() => picker.current?.click()} aria-label="Attach files" title="Attach files, or paste or drop them">
          <Icon name="clip" />
        </button>
        <button type="button" className="ghost tool" onClick={() => setPanel(panel === "emoji" ? "" : "emoji")} aria-label="Emoji" aria-expanded={panel === "emoji"}>
          <Icon name="smile" />
        </button>
        <button type="button" className="ghost tool gif-button" onClick={() => setPanel(panel === "gif" ? "" : "gif")} aria-label="Gif" aria-expanded={panel === "gif"}>
          GIF
        </button>
        <button type="button" className="ghost tool" onClick={() => setPanel(panel === "ask" ? "" : "ask")} aria-label="Ask the room" title="Ask the room a question with choices" aria-expanded={panel === "ask"}>
          <Icon name="poll" />
        </button>
        <button type="button" className="ghost tool" onClick={() => setPanel(panel === "later" ? "" : "later")} aria-label="Send later" title="Send what is written at a time you choose" aria-expanded={panel === "later"}>
          <Icon name="clock" />
        </button>
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : (
          <p className="hint">
            <kbd>Enter</kbd> sends · <kbd>Shift</kbd>+<kbd>Enter</kbd> new line · <kbd>↑</kbd> edits your last · <code>**bold**</code> <code>*italic*</code>{" "}
            <code>`code`</code>
          </p>
        )}
        <button type="submit" className="button send" disabled={sending || uploading > 0 || (!draft.trim() && files.length === 0)} aria-label="Send">
          <Icon name="send" />
        </button>
      </div>
    </form>
  );
}
