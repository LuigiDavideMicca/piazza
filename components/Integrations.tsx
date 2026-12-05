import { apiFetch, revalidate } from "borgo-framework";
import { useState } from "react";
import type { Integrations as List, Secret } from "@/.borgo/api-types";
import { ConfirmButton, CopyField } from "@/components/bits";
import { useFrame } from "@/components/Shell";
import { dateTime, useHydrated } from "@/lib/format";

// What is not a person and still speaks in a room: bots that scripts speak
// as, addresses that write in a room, and addresses piazza posts to.
export function Integrations({ list }: { list: List }) {
  const { view } = useFrame();
  const local = useHydrated();
  const base = `/api/w/${view.workspace.slug}`;
  const rooms = (view.channels ?? []).filter((c) => c.kind !== "dm" && !c.archived);
  const [made, setMade] = useState<(Secret & { what: string }) | null>(null);
  const [said, setSaid] = useState("");
  const send = async (path: string, method: string, body?: unknown) => {
    try {
      const res = await apiFetch(base + path, {
        method,
        headers: body === undefined ? undefined : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      setSaid(res.ok ? "" : (data?.error ?? "that did not work"));
      if (res.ok) revalidate();
      return res.ok ? data : null;
    } catch {
      setSaid("the connection dropped");
      return null;
    }
  };
  const make = (path: string, what: string) => async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const body = { ...fields, channelId: Number(fields.channelId) || 0 };
    const secret = (await send(path, "POST", body)) as Secret | null;
    if (secret) {
      setMade({ ...secret, what });
      form.reset();
    }
  };
  const room = (
    <label className="field">
      <span>Room</span>
      <select name="channelId" required defaultValue="">
        <option value="" disabled>
          choose…
        </option>
        {rooms.map((c) => (
          <option key={c.id} value={c.id}>
            #{c.name}
          </option>
        ))}
      </select>
    </label>
  );
  const used = (at: string | null) => (at ? `last used ${dateTime(at, local)}` : "never used");
  return (
    <section className="panel integrations" id="integrations">
      <h2>Bots and webhooks</h2>
      {made && (
        <div className="notice" role="status">
          <p>
            <strong>{made.name}</strong> is made. {made.what} is shown now and never again: only a fingerprint of it is kept.
          </p>
          <CopyField value={made.url || made.secret} label={made.what} />
          <button type="button" className="ghost" onClick={() => setMade(null)}>
            I have kept it
          </button>
        </div>
      )}
      {said && (
        <p className="error" role="alert">
          {said}
        </p>
      )}

      <h3>Bots</h3>
      <p className="quiet">
        An account nobody signs in to. A script speaks as it by sending <code>Authorization: Bearer</code> and its token to the same api this page
        uses; it reads and writes where a member may, and keeps nothing of the workspace.
      </p>
      <ul className="later-list">
        {(list.bots ?? []).map((b) => (
          <li key={b.id}>
            <div>
              <strong>{b.name}</strong> <span className="quiet">@{b.username}</span>
              <p className="quiet">{used(b.lastUsed)}</p>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const secret = (await send(`/bots/${b.id}/token`, "POST")) as Secret | null;
                if (secret) setMade({ ...secret, what: "Its new token" });
              }}
            >
              <ConfirmButton sure="yes: the token in use stops working">new token</ConfirmButton>
            </form>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send(`/bots/${b.id}`, "DELETE");
              }}
            >
              <ConfirmButton sure={`yes, remove ${b.name}`}>remove</ConfirmButton>
            </form>
          </li>
        ))}
      </ul>
      <form className="stack inline" onSubmit={make("/bots", "Its token")}>
        <label className="field grow">
          <span>A bot called</span>
          <input name="name" maxLength={40} required placeholder="Deploys" />
        </label>
        <button type="submit" className="button small">
          Make the bot
        </button>
      </form>

      <h3>Addresses that write in a room</h3>
      <p className="quiet">
        Whatever is posted to the address as <code>{`{"text": "…"}`}</code> is said in its room, in its name. Whoever holds the address can write there:
        give it to the service that should, and to nobody else.
      </p>
      <ul className="later-list">
        {(list.webhooks ?? []).map((h) => (
          <li key={h.id}>
            <div>
              <strong>{h.name}</strong> writes in #{h.channelName}
              <p className="quiet">{used(h.lastUsed)}</p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send(`/webhooks/${h.id}`, "DELETE");
              }}
            >
              <ConfirmButton sure={`yes, remove ${h.name}`}>remove</ConfirmButton>
            </form>
          </li>
        ))}
      </ul>
      <form className="stack inline" onSubmit={make("/webhooks", "Its address")}>
        <label className="field grow">
          <span>Called</span>
          <input name="name" maxLength={40} required placeholder="CI" />
        </label>
        {room}
        <button type="submit" className="button small">
          Make the address
        </button>
      </form>

      <h3>Addresses piazza posts to</h3>
      {list.outgoingTo === "off" ? (
        <p className="quiet">Whoever runs this server turned these off.</p>
      ) : (
        <>
          <p className="quiet">
            When something is said in the room - everything, or what begins with a word, like <code>/deploy</code> - it is posted to the address,
            signed with a secret. If the address answers <code>{`{"text": "…"}`}</code>, that is said in the room.{" "}
            {list.outgoingTo === "public" ? "The address must be on the public internet." : ""}
          </p>
          <ul className="later-list">
            {(list.outgoing ?? []).map((o) => (
              <li key={o.id} className={o.stopped ? "rang" : undefined}>
                <div>
                  <strong>{o.name}</strong> hears {o.trigger ? <code>{o.trigger}</code> : "everything"} in #{o.channelName}
                  <p className="quiet">
                    {o.url} · {o.lastAt ? `last answered ${o.lastStatus || "nothing"}, ${dateTime(o.lastAt, local)}` : "not called yet"}
                    {o.stopped && " · stopped after twenty failures in a row: remove it and make it again once the address answers"}
                  </p>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    send(`/outgoing/${o.id}`, "DELETE");
                  }}
                >
                  <ConfirmButton sure={`yes, remove ${o.name}`}>remove</ConfirmButton>
                </form>
              </li>
            ))}
          </ul>
          <form className="stack inline" onSubmit={make("/outgoing", "Its secret")}>
            <label className="field">
              <span>Called</span>
              <input name="name" maxLength={40} required placeholder="Deploy" />
            </label>
            {room}
            <label className="field">
              <span>The word, or nothing</span>
              <input name="trigger" maxLength={40} placeholder="/deploy" />
            </label>
            <label className="field grow">
              <span>Posts to</span>
              <input name="url" type="url" maxLength={500} required placeholder="https://ci.example.com/hooks/piazza" />
            </label>
            <button type="submit" className="button small">
              Make it
            </button>
          </form>
        </>
      )}
    </section>
  );
}
