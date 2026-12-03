import { useEffect, useRef, useState } from "react";
import { apiFetch } from "borgo-framework";
import type { Attachment, Message, Person } from "@/.borgo/api-types";
import { Icon, Tile } from "@/components/bits";
import { fileSize } from "@/lib/format";

const TYPING_EVERY = 3000;
const MAX_FILES = 10;

type Suggest = { from: number; query: string; pick: number };

export function Composer({
  base,
  placeholder,
  people,
  onSent,
}: {
  base: string;
  placeholder: string;
  people: Person[];
  onSent: (message: Message) => void;
}) {
  const [draft, setDraft] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [suggest, setSuggest] = useState<Suggest | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const lastTyping = useRef(0);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [draft]);

  const matches = suggest
    ? people.filter((p) => p.username.startsWith(suggest.query) || p.displayName.toLowerCase().startsWith(suggest.query)).slice(0, 6)
    : [];

  function track(value: string, caret: number) {
    const before = value.slice(0, caret);
    const found = /(^|[^a-z0-9._@-])@([a-z0-9._-]{0,30})$/i.exec(before);
    setSuggest(found ? { from: caret - found[2].length - 1, query: found[2].toLowerCase(), pick: 0 } : null);
  }

  function complete(person: Person) {
    if (!suggest || !area.current) return;
    const caret = area.current.selectionStart;
    const next = `${draft.slice(0, suggest.from)}@${person.username} ${draft.slice(caret)}`;
    const at = suggest.from + person.username.length + 2;
    setDraft(next);
    setSuggest(null);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(at, at);
    });
  }

  async function upload(list: File[]) {
    const room = MAX_FILES - files.length;
    if (list.length > room) setError(`up to ${MAX_FILES} files on a message`);
    for (const file of list.slice(0, Math.max(0, room))) {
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
          setError(`${file.name} is over the 25 MB a file may weigh`);
        } else {
          const detail = await res.json().catch(() => null);
          setError(detail?.error ?? `${file.name} could not be uploaded`);
        }
      } catch {
        setError(`${file.name} could not be uploaded: the connection dropped`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }

  async function discard(file: Attachment) {
    setFiles((now) => now.filter((f) => f.id !== file.id));
    await apiFetch(file.url, { method: "DELETE" });
  }

  async function send() {
    const body = draft.trim();
    if ((!body && files.length === 0) || sending || uploading > 0) return;
    setSending(true);
    try {
      const res = await apiFetch(`${base}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body, attachments: files.map((f) => f.id) }),
      });
      if (res.ok) {
        onSent(await res.json());
        setDraft("");
        setFiles([]);
        setError("");
      } else {
        const detail = await res.json().catch(() => null);
        setError(detail?.error ?? "that could not be sent");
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
      {suggest && matches.length > 0 && (
        <ul className="suggest" role="listbox" aria-label="People to mention">
          {matches.map((p, i) => (
            <li key={p.id} role="option" aria-selected={i === suggest.pick}>
              <button type="button" className={i === suggest.pick ? "picked" : undefined} onMouseDown={(e) => (e.preventDefault(), complete(p))}>
                <Tile id={p.id} name={p.displayName} size="sm" />
                <span>{p.displayName}</span>
                <span className="quiet">@{p.username}</span>
              </button>
            </li>
          ))}
        </ul>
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
      <div className="composer-row">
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
        <button type="button" className="ghost" onClick={() => picker.current?.click()} aria-label="Attach files" title="Attach files, or paste or drop them">
          <Icon name="clip" />
        </button>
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
        <button type="submit" className="button send" disabled={sending || uploading > 0 || (!draft.trim() && files.length === 0)} aria-label="Send">
          <Icon name="send" />
        </button>
      </div>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : (
        <p className="hint">
          <kbd>Enter</kbd> sends, <kbd>Shift</kbd>+<kbd>Enter</kbd> breaks the line, <kbd>@</kbd> calls somebody
        </p>
      )}
    </form>
  );
}
