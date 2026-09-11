import { useEffect, useRef, useState } from "react";
import { ApiError, apiFetch, redirect, subscribe, type LoaderContext } from "borgo-framework";
import type { Message } from "@/.borgo/api-types";

export const head = { title: "piazza" };

export async function loader({ params, api }: LoaderContext) {
  try {
    const { messages, before } = await api(
      "GET /api/w/{workspace}/channels/{channel}/messages",
      { params: { workspace: params.slug, channel: params.channel } },
    );
    const me = await api("GET /api/me");
    return { messages, before, me, slug: params.slug, channelId: params.channel };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return redirect("/login");
    throw error;
  }
}

export default function ChannelView({
  messages: initial,
  me,
  slug,
  channelId,
}: {
  messages: Message[];
  before: string;
  me: { userId: number };
  slug: string;
  channelId: string;
}) {
  const [messages, setMessages] = useState(initial);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => setMessages(initial), [initial]);

  useEffect(() => {
    // every open tab on this channel hears the same topic. The topic name is
    // the only thing keeping a stranger out of a private room - see
    // FRICTION P1
    // subscribe returns a handle, not a cleanup: `return subscribe(...)`
    // is the reflex every react developer has and it is a type error
    const channel = subscribe(`channel:${channelId}`, (event, data) => {
      if (event !== "message") return;
      setMessages((prev) => (prev.some((m) => m.id === data.id) ? prev : [...prev, data]));
    });
    return () => channel.close();
  }, [channelId]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setDraft("");
    try {
      // apiFetch, not a form action: a chat needs the message to appear now
      // and the input to stay focused, which a page-level re-render undoes
      const res = await apiFetch(`/api/w/${slug}/channels/${channelId}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body }),
      });
      if (!res.ok) {
        setDraft(body);
      } else {
        const posted: Message = await res.json();
        setMessages((prev) => (prev.some((m) => m.id === posted.id) ? prev : [...prev, posted]));
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <main className="chat">
      <ol className="messages">
        {messages.map((m) => (
          <li key={m.id} className={m.userId === me.userId ? "mine" : ""}>
            <b>{m.displayName}</b>
            <time dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleTimeString()}</time>
            <p>{m.body}</p>
          </li>
        ))}
        <div ref={bottom} />
      </ol>
      <form onSubmit={send} className="composer">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Message the channel"
          autoFocus
        />
        <button type="submit" disabled={sending || !draft.trim()}>
          Send
        </button>
      </form>
      <p className="quiet">
        <a href={`/w/${slug}`}>Back to channels</a>
      </p>
    </main>
  );
}
