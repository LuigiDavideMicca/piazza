import { useEffect, useRef, useState } from "react";
import { apiFetch } from "borgo-framework";
import { discard as dropWaiting, flush, newKey, onOutbox, queue, sendNow, waitingIn, type Waiting } from "@/lib/outbox";
import type { Attachment, Draft, Gif, Message, Person } from "@/.borgo/api-types";
import { Icon, Tile } from "@/components/bits";
import { EmojiPicker } from "@/components/EmojiPicker";
import { AskPanel, LaterPanel } from "@/components/ComposerPanels";
import { GifPicker } from "@/components/GifPicker";
import { fileSize, plain, useHydrated } from "@/lib/format";
import { parts, refused, useT } from "@/lib/i18n";
import { useFrame } from "@/components/Shell";
import { byTouch } from "@/lib/viewport";
import { sendFile } from "@/lib/upload";
import { clock } from "@/lib/recording";
import { Recorder, VoicePlayer, type Recorded } from "@/components/VoiceMessage";
import { CommandMenu, run as runCommand, useCommands, type Entry } from "@/components/Commands";
import { asking, matching, typed } from "@/lib/commands";
import { SAVE_AFTER_MS, TAB, adopt, onDraft, readLocal, restore, writeLocal } from "@/lib/drafts";

const TYPING_EVERY = 3000;
const MAX_FILES = 10;
const PICTURES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

type Suggest = { from: number; query: string; pick: number };

// a file on its way: how much of it has gone, or what went wrong. A
// picture is shown from the phone's own copy, not fetched back
type Going = {
  key: number;
  file: File;
  sent: number;
  total: number;
  error: string;
  // what went wrong may go right a second time: the connection, the server
  again: boolean;
  preview: string;
  stop?: () => void;
  // a voice message: how long, its shape, and whether it goes as soon as
  // it is up - stopped by its button - or waits to be sent
  voice?: { ms: number; wave: string; sendNow: boolean };
};
let goingKey = 0;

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
  const [going, setGoing] = useState<Going[]>([]);
  // a gif being fetched, before it is a file on its way
  const [fetching, setFetching] = useState(0);
  // the phone's own copy of each picture already sent up, by attachment
  const [local, setLocal] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  // said quietly, where the hint is: nothing went wrong, something is to be known
  const [notice, setNotice] = useState("");
  const [dragging, setDragging] = useState(false);
  const { view, me } = useFrame();
  const hydrated = useHydrated();
  const [suggest, setSuggest] = useState<Suggest | null>(null);
  // the commands a slash at the start of the field opens: the one picked,
  // and whether Escape put the menu away for what is typed now
  const commands = useCommands(base, thread);
  const [commandPick, setCommandPick] = useState(0);
  const [commandsShut, setCommandsShut] = useState(false);
  const [panel, setPanel] = useState<"" | "emoji" | "gif" | "ask" | "later">("");
  // a voice message being said: the field gives its place to the recorder
  const [recording, setRecording] = useState(false);
  // asked of the browser once the page is in it: the server draws no microphone
  const [canRecord, setCanRecord] = useState(false);
  useEffect(() => setCanRecord(typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia), []);
  const mayRecord = view.voiceMessages && canRecord;
  const [alsoInRoom, setAlsoInRoom] = useState(false);
  // what was written here without a connection and waits to be sent
  // (lib/outbox.ts); and the key of the message being sent, kept while the
  // same words are tried again, so that the server says them once
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const trying = useRef<{ what: string; key: string } | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const lastTyping = useRef(0);

  // What was half written here is still there on the way back: from this
  // browser at once, then from the server, which has what was written on
  // the person's other devices (lib/drafts.ts). Unless they keep their
  // drafts on this device only, in their settings
  const [onlyHere, setOnlyHere] = useState(view.draftsLocal);
  useEffect(() => setOnlyHere(view.draftsLocal), [view.draftsLocal]);
  const onlyHereRef = useRef(onlyHere);
  onlyHereRef.current = onlyHere;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  // what the server holds, as far as this tab knows; whether it has been
  // asked yet; when a key was last pressed here
  const synced = useRef("");
  const ready = useRef(false);
  const typedAt = useRef(0);
  const saving = useRef<ReturnType<typeof setTimeout>>(undefined);
  const roomId = Number(/\/channels\/(\d+)/.exec(base)?.[1] ?? 0);

  async function save(text: string, keepalive = false) {
    clearTimeout(saving.current);
    if (onlyHereRef.current || !ready.current || text === synced.current) return;
    const res = await apiFetch(`${base}/draft`, {
      method: "PUT",
      keepalive,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ thread, body: text, tab: TAB }),
    }).catch(() => null);
    // not kept: tried again at the next change
    if (!res?.ok) return;
    synced.current = text;
    // typed on, or sent, while it was on its way: the field as it is now goes too
    if (draftRef.current !== text) saving.current = setTimeout(() => save(draftRef.current), SAVE_AFTER_MS);
  }

  useEffect(() => {
    let gone = false;
    const local = readLocal(draftKey);
    setDraft(local.text);
    synced.current = "";
    ready.current = false;
    if (view.draftsLocal) return;
    const opened = Date.now();
    apiFetch(`${base}/draft${thread ? `?thread=${thread}` : ""}`)
      .then((res) => (res.ok ? (res.json() as Promise<Draft>) : null))
      .then((remote) => {
        if (gone) return;
        ready.current = true;
        if (!remote) return;
        synced.current = remote.body;
        // typing started before the answer came: what is typed stands
        if (typedAt.current > opened) return void save(draftRef.current);
        const { text, push } = restore(local, remote);
        setDraft(text);
        if (push) save(text);
      })
      .catch(() => {
        ready.current = true;
      });
    // what waits to go, goes as the field does
    const leave = () => {
      if (draftRef.current !== synced.current) save(draftRef.current, true);
    };
    window.addEventListener("pagehide", leave);
    return () => {
      gone = true;
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [draftKey]);

  // the same draft, changed on another device or in another tab
  useEffect(() => {
    return onDraft((event, data) => {
      if (event === "drafts") {
        setOnlyHere(Boolean(data.local));
        onlyHereRef.current = Boolean(data.local);
        synced.current = "";
        if (!data.local) save(draftRef.current);
        return;
      }
      if (event !== "draft" || data.workspace !== view.workspace.slug || data.channelId !== roomId || data.thread !== thread || data.tab === TAB) return;
      const body: string = data.body ?? "";
      const take = adopt({ draft: draftRef.current, synced: synced.current, typedAt: typedAt.current, focused: document.activeElement === area.current });
      synced.current = body;
      if (take) setDraft(body);
      // what is being written here stands, and goes up at the next pause
      else if (draftRef.current !== body) saving.current = setTimeout(() => save(draftRef.current), SAVE_AFTER_MS);
    });
  }, [roomId, thread, view.workspace.slug]);

  useEffect(() => {
    writeLocal(draftKey, draft);
    if (!onlyHere && ready.current && draft !== synced.current) {
      clearTimeout(saving.current);
      saving.current = setTimeout(() => save(draftRef.current), SAVE_AFTER_MS);
    }
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [draft, draftKey, onlyHere]);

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

  const askedCommand = asking(draft);
  const commandMatches = askedCommand !== null && !commandsShut ? matching(commands, askedCommand).slice(0, 8) : [];
  const commandPicked = commandMatches[Math.min(commandPick, commandMatches.length - 1)];

  function completeCommand(entry: Entry) {
    const text = `/${entry.name} `;
    setDraft(text);
    setCommandPick(0);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(text.length, text.length);
    });
  }

  function complete(person: Person) {
    if (!suggest) return;
    insert(`@${person.username} `, suggest.from);
    setSuggest(null);
  }

  const uploading = going.filter((g) => !g.error).length + fetching;
  const change = (key: number, edit: Partial<Going>) => setGoing((now) => now.map((g) => (g.key === key ? { ...g, ...edit } : g)));
  const forget = (g: Going) => {
    setGoing((now) => now.filter((o) => o.key !== g.key));
    if (g.preview) URL.revokeObjectURL(g.preview);
  };
  // what is still shown of this composer's pictures goes with it
  const kept = useRef({ going, local });
  kept.current = { going, local };
  useEffect(
    () => () => {
      for (const g of kept.current.going) if (g.preview) URL.revokeObjectURL(g.preview);
      for (const url of Object.values(kept.current.local)) URL.revokeObjectURL(url);
    },
    [],
  );

  function upload(list: File[], voice?: Going["voice"]) {
    const room = MAX_FILES - files.length - going.filter((g) => !g.error).length;
    if (list.length > room) setError(t("up to {n} files on a message", { n: MAX_FILES }));
    for (const file of list.slice(0, Math.max(0, room))) {
      const g: Going = { key: (goingKey += 1), file, sent: 0, total: file.size, error: "", again: false, preview: PICTURES.has(file.type) ? URL.createObjectURL(file) : "", voice };
      setGoing((now) => [...now, g]);
      // refused here, before the bytes travel only to be turned away
      if (file.size > maxUploadMb * 1024 * 1024) {
        change(g.key, { error: t("over the {mb} MB a file may weigh", { mb: maxUploadMb }) });
        continue;
      }
      start(g);
    }
  }

  async function start(g: Going) {
    const form = new FormData();
    form.append("file", g.file, g.file.name || "pasted.png");
    if (g.voice) {
      form.append("voiceMs", String(g.voice.ms));
      if (g.voice.wave) form.append("wave", g.voice.wave);
    }
    const sending = sendFile(`${base}/attachments`, form, (sent, total) => change(g.key, { sent, total: total || g.file.size }));
    change(g.key, { stop: sending.stop, error: "", sent: 0 });
    try {
      const { status, body } = await sending.done;
      if (status === 201) {
        const stored = body as Attachment;
        setGoing((now) => now.filter((o) => o.key !== g.key));
        setError("");
        // a voice message stopped by its button goes now, with what is written
        if (g.voice?.sendNow) {
          send([stored]);
          return;
        }
        setFiles((now) => [...now, stored]);
        if (g.preview) setLocal((now) => ({ ...now, [stored.id]: g.preview }));
      } else if (status === 413) {
        change(g.key, { error: t("over the {mb} MB a file may weigh", { mb: maxUploadMb }) });
      } else if (body?.field === "storage") {
        change(g.key, { error: t("this workspace has no room left for files: deleting messages with files makes room") });
      } else if (status === 429 || status >= 500) {
        change(g.key, { error: body?.error ? t(body.error) : t("the server could not take it just now"), again: true });
      } else {
        change(g.key, { error: body?.error ? t(body.error) : t("that did not work") });
      }
    } catch (error) {
      // stopped by its own button: it is gone already
      if ((error as Error).message === "stopped") return;
      change(g.key, { error: t("the connection dropped"), again: true });
    }
  }

  function stop(g: Going) {
    g.stop?.();
    forget(g);
  }

  // a picked gif is fetched through this app and sent as a file of its own:
  // the message never points at somebody else's server
  async function attachGif(gif: Gif) {
    setPanel("");
    setFetching((n) => n + 1);
    try {
      const res = await fetch(gif.full);
      if (!res.ok) throw new Error();
      const name = `${(gif.title || "gif").replace(/[^a-z0-9]+/gi, "-").slice(0, 40) || "gif"}.gif`;
      upload([new File([await res.blob()], name, { type: "image/gif" })]);
    } catch {
      setError(t("that gif could not be fetched"));
    } finally {
      setFetching((n) => n - 1);
    }
  }

  function unshow(id: string) {
    const url = local[id];
    if (!url) return;
    URL.revokeObjectURL(url);
    setLocal(({ [id]: _, ...rest }) => rest);
  }

  async function discard(file: Attachment) {
    setFiles((now) => now.filter((f) => f.id !== file.id));
    unshow(file.id);
    await apiFetch(file.url, { method: "DELETE" }).catch(() => {});
  }

  // what waits for this field, as it is now and whenever the queue changes
  useEffect(() => {
    let gone = false;
    const read = () => void waitingIn(me.userId, view.workspace.slug, roomId, thread).then((list) => !gone && setWaiting(list));
    read();
    const stop = onOutbox(read);
    return () => {
      gone = true;
      stop();
    };
  }, [me.userId, view.workspace.slug, roomId, thread]);

  // just: a voice message that has just gone up, sent the moment it is,
  // whatever else is still on its way
  async function send(just: Attachment[] = []) {
    let body = draft.trim();
    const carried = [...files, ...just];
    if ((!body && carried.length === 0) || (sending && just.length === 0) || (uploading > 0 && just.length === 0)) return;
    const sent = draft;
    // a slash at the start: a command, done here; one a bot of the room
    // hears is sent as the message it is; two slashes are one, as words
    if (just.length === 0 && body.startsWith("//")) body = body.slice(1);
    else if (just.length === 0) {
      const command = typed(body);
      if (command && !commands.some((c) => c.bot && c.name === command.name)) {
        setSending(true);
        let said: string | undefined;
        try {
          const out = await runCommand({ base, thread, view, me, t, local: hydrated }, command.name, command.rest);
          if (out.error) {
            setError(out.error);
            setNotice("");
            return;
          }
          setError("");
          if (out.say === undefined) {
            setDraft((now) => (now === sent ? "" : now));
            setNotice(out.notice ?? "");
            return;
          }
          said = out.say;
        } catch {
          setError(t("that did not work"));
          return;
        } finally {
          setSending(false);
          area.current?.focus();
        }
        body = said;
      }
    }
    setSending(true);
    // the draft is about to be sent: nothing of it goes up meanwhile
    clearTimeout(saving.current);
    // the same words tried again after the connection dropped are the same
    // message: the server answers the second try with what the first became
    const what = JSON.stringify([body, carried.map((f) => f.id), replyingTo?.id ?? thread, thread > 0 && alsoInRoom]);
    if (trying.current?.what !== what) trying.current = { what, key: newKey() };
    const key = trying.current.key;
    // words alone can wait in this browser for the connection: a file is
    // on the server already or not at all, and an answer to one message of
    // the room is said while that message is in sight
    const canWait = carried.length === 0 && !replyingTo && body.length > 0;
    const wait = async () => {
      await queue({ key, userId: me.userId, slug: view.workspace.slug, channelId: roomId, thread, alsoInRoom: thread > 0 && alsoInRoom, body });
      trying.current = null;
      setDraft((now) => (now === sent ? "" : now.startsWith(sent) ? now.slice(sent.length).trimStart() : now));
      setError("");
      setNotice(t("No connection: it waits on this device, and is sent when the connection is back."));
      setAlsoInRoom(false);
    };
    try {
      if (canWait && navigator.onLine === false) {
        await wait();
        return;
      }
      const res = await apiFetch(`${base}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          body,
          key,
          attachments: carried.map((f) => f.id),
          replyTo: replyingTo?.id ?? thread,
          alsoInRoom: thread > 0 && alsoInRoom,
          // the server lets go of the draft it was, on every device
          draft: onlyHere ? undefined : thread,
        }),
      });
      if (res.ok) {
        const message: Message = await res.json();
        trying.current = null;
        if (!onlyHere) synced.current = "";
        onSent(message);
        // it was sent, and its call rang nobody: only its author is told
        setNotice(message.callRefused ? t("Sent. @channel and @here are for the admins here: in your message they are plain words, and rang nobody.") : "");
        // what was typed while this one was on its way is the start of the
        // next message, not something to clear with the one that was sent
        setDraft((now) => (now === sent ? "" : now.startsWith(sent) ? now.slice(sent.length).trimStart() : now));
        for (const f of files) unshow(f.id);
        setFiles([]);
        setError("");
        // said in the room once, because it was asked for once
        setAlsoInRoom(false);
        onCancelReply();
      } else {
        // what was just recorded waits in the composer to be sent again
        if (just.length) setFiles((now) => [...now, ...just]);
        setError((await res.json().catch(() => null))?.error ?? t("that could not be sent"));
      }
    } catch {
      if (just.length) setFiles((now) => [...now, ...just]);
      // the connection dropped: words wait and are sent by themselves; the
      // rest stays in the field, to be sent again under the same key
      const kept = canWait ? await wait().then(() => true, () => false) : false;
      if (!kept) setError(t("that could not be sent: the connection dropped"));
    } finally {
      setSending(false);
      area.current?.focus();
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (commandPicked) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : commandMatches.length - 1;
        setCommandPick((commandMatches.indexOf(commandPicked) + step) % commandMatches.length);
        return;
      }
      // Enter on a command typed whole does it; anywhere else it is taken
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && commandPicked.name !== askedCommand)) {
        e.preventDefault();
        completeCommand(commandPicked);
        return;
      }
      if (e.key === "Escape") {
        setCommandsShut(true);
        return;
      }
    }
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
    typedAt.current = Date.now();
    setDraft(e.target.value);
    setCommandsShut(false);
    setCommandPick(0);
    track(e.target.value, e.target.selectionStart);
    const now = Date.now();
    // who is writing is said to the room: an answer in a thread is not the room's
    if (!thread && e.target.value.trim() && now - lastTyping.current > TYPING_EVERY) {
      lastTyping.current = now;
      apiFetch(`${base}/typing`, { method: "POST" }).catch(() => {});
    }
  }

  // a recording done: it goes up as any file does, with its length and shape
  function recorded({ file, ms, wave }: Recorded, sendNow: boolean) {
    setRecording(false);
    if (file.size > maxUploadMb * 1024 * 1024) {
      setError(t("over the {mb} MB a file may weigh", { mb: maxUploadMb }));
      return;
    }
    if (!sendNow) setNotice(t("The recording reached its {n} and stopped: it waits here to be sent.", { n: clock(view.voiceMessageSeconds * 1000) }));
    upload([file], { ms, wave, sendNow });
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
      {waiting.length > 0 && (
        <ul className="outbox" aria-label={t("Waiting to be sent")}>
          {waiting.map((w) => (
            <li key={w.key} className={w.refused ? "refused" : undefined}>
              <p className="outbox-body">{w.body}</p>
              <p className="outbox-state" role="status">
                {w.refused ? refused(t, w.refused) : t("Waiting for the connection")}
              </p>
              <div className="outbox-actions">
                <button type="button" className="ghost" onClick={() => void (w.refused ? sendNow(me.userId, w.key) : flush(me.userId))}>
                  {t("Send now")}
                </button>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => void dropWaiting(w.key)}>
                  {t("Discard")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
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
      {commandPicked && !recording && <CommandMenu entries={commandMatches} pick={commandMatches.indexOf(commandPicked)} t={t} onPick={completeCommand} />}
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
      {(files.length > 0 || going.length > 0 || fetching > 0) && (
        <ul className="pending">
          {files.map((f) => (
            <li key={f.id} className={f.voiceMs > 0 ? "pending-voice" : undefined}>
              {f.voiceMs > 0 ? (
                <VoicePlayer file={f} compact />
              ) : (
                <>
                  {f.mime.startsWith("image/") && !f.huge ? <img src={local[f.id] ?? (f.tiny || f.url)} alt="" /> : <Icon name="file" />}
                  <span className="file-name">{f.filename}</span>
                  <span className="quiet">{fileSize(f.bytes)}</span>
                </>
              )}
              <button type="button" className="ghost" onClick={() => discard(f)} aria-label={t("Remove {file}", { file: f.filename })}>
                <Icon name="close" size={14} />
              </button>
            </li>
          ))}
          {going.map((g) => {
            const share = g.total > 0 ? Math.min(100, Math.round((g.sent / g.total) * 100)) : 0;
            const name = g.voice ? t("voice message") : g.file.name || t("a file");
            return (
              <li key={`going-${g.key}`} className={g.error ? "going failed" : "going"}>
                {g.preview ? <img src={g.preview} alt="" /> : <Icon name={g.voice ? "mic" : "file"} />}
                <span className="going-body">
                  <span className="file-name">{name}</span>
                  {g.error ? (
                    <span className="error" role="alert">
                      {g.error}
                    </span>
                  ) : (
                    <span className="going-bar">
                      <span
                        className="bar"
                        role="progressbar"
                        aria-label={t("Uploading {file}", { file: name })}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={share}
                      >
                        <span style={{ width: `${share}%` }} />
                      </span>
                      <span className="quiet">{share}%</span>
                    </span>
                  )}
                </span>
                {g.error && g.again && (
                  <button type="button" className="ghost" onClick={() => start(g)} aria-label={t("Try {file} again", { file: name })}>
                    <Icon name="up" size={16} />
                  </button>
                )}
                <button
                  type="button"
                  className="ghost"
                  onClick={() => (g.error ? forget(g) : stop(g))}
                  aria-label={g.error ? t("Remove {file}", { file: name }) : t("Stop uploading {file}", { file: name })}
                >
                  <Icon name="close" size={14} />
                </button>
              </li>
            );
          })}
          {fetching > 0 && <li className="quiet">{t("uploading…")}</li>}
        </ul>
      )}
      {recording && (
        <Recorder
          maxSeconds={view.voiceMessageSeconds}
          onDone={recorded}
          onCancel={() => setRecording(false)}
          onError={(words) => {
            setRecording(false);
            setError(words);
          }}
        />
      )}
      <textarea
        hidden={recording}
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
      <div className="composer-bar" hidden={recording}>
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
        {/* the demo asks no third party for anything: no gif search for its visitors */}
        {!me.demo && (
          <button type="button" className="ghost tool gif-button" onClick={() => setPanel(panel === "gif" ? "" : "gif")} aria-label={t("Gif")} aria-expanded={panel === "gif"}>
            GIF
          </button>
        )}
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
        {mayRecord && !draft.trim() && files.length === 0 && going.length === 0 && fetching === 0 ? (
          // nothing written yet: the button that sends is the one that records
          <button
            type="button"
            className="button send record"
            onClick={() => {
              setError("");
              setNotice("");
              setPanel("");
              setRecording(true);
            }}
            aria-label={t("Record a voice message")}
            title={t("Record a voice message, up to {n}", { n: clock(view.voiceMessageSeconds * 1000) })}
          >
            <Icon name="mic" />
          </button>
        ) : (
          <button type="submit" className="button send" disabled={sending || uploading > 0 || (!draft.trim() && files.length === 0)} aria-label={t("Send")}>
            <Icon name="send" />
          </button>
        )}
      </div>
    </form>
  );
}
