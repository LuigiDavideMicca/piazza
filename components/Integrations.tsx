import { apiFetch, revalidate } from "borgo-framework";
import { useState } from "react";
import type { Integrations as List, Secret } from "@/.borgo/api-types";
import { ConfirmButton, CopyField } from "@/components/bits";
import { useFrame } from "@/components/Shell";
import { ApiWays } from "@/components/Tokens";
import { dateTime, useHydrated } from "@/lib/format";
import { parts, refused, useT } from "@/lib/i18n";

// What is not a person and still speaks in a room: bots that scripts speak
// as, addresses that write in a room, and addresses piazza posts to.
export function Integrations({ list }: { list: List }) {
  const t = useT();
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
      <span>{t("Room")}</span>
      <select name="channelId" required defaultValue="">
        <option value="" disabled>
          {t("choose…")}
        </option>
        {rooms.map((c) => (
          <option key={c.id} value={c.id}>
            #{c.name}
          </option>
        ))}
      </select>
    </label>
  );
  // said where an incoming address is explained, and again where a new one is shown
  const slackToo = parts(
    t("Tools that speak Slack's webhook format can post to the same address as it is; with {slack} added at its end, everything posted there is read as Slack's."),
    { slack: <code>/slack</code> },
  );
  const used = (at: string | null) => (at ? t("last used {when}", { when: dateTime(at, local) }) : t("never used"));
  return (
    <section className="panel integrations" id="integrations">
      <h2>{t("Bots and webhooks")}</h2>
      {made && (
        <div className="notice" role="status">
          <p>
            {/* a webhook's secret signs every post, so it is kept as it is: only a token and an address are kept as a fingerprint */}
            {parts(
              made.what === "Its secret"
                ? t("{name} is made. {what} is shown now and never again.", { what: t(made.what) })
                : t("{name} is made. {what} is shown now and never again: only a fingerprint of it is kept.", { what: t(made.what) }),
              {
              name: <strong>{made.name}</strong>,
            })}
          </p>
          <CopyField value={made.url || made.secret} label={t(made.what)} />
          {made.what === "Its address" && <p className="quiet">{slackToo}</p>}
          <button type="button" className="ghost" onClick={() => setMade(null)}>
            {t("I have kept it")}
          </button>
        </div>
      )}
      {said && (
        <p className="error" role="alert">
          {refused(t, said)}
        </p>
      )}

      <h3>{t("Bots")}</h3>
      <p className="quiet">
        {parts(
          t("An account nobody signs in to. A script speaks as it by sending {header} and its token to the same api this page uses; it reads and writes where a member may, and keeps nothing of the workspace."),
          { header: <code>Authorization: Bearer</code> },
        )}
      </p>
      <ApiWays slug={view.workspace.slug} />
      <ul className="later-list">
        {(list.bots ?? []).map((b) => (
          <li key={b.id}>
            <div>
              <strong>{b.name}</strong> <span className="quiet">@{b.username}</span>
              <p className="quiet">{used(b.lastUsed)}</p>
            </div>
            {/* a new key reads the bot's rooms: offered only to someone who reads all of them */}
            {b.rekey && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const secret = (await send(`/bots/${b.id}/token`, "POST")) as Secret | null;
                  if (secret) setMade({ ...secret, what: "Its new token" });
                }}
              >
                <ConfirmButton sure={t("yes: the token in use stops working")}>{t("new token")}</ConfirmButton>
              </form>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send(`/bots/${b.id}`, "DELETE");
              }}
            >
              <ConfirmButton sure={t("yes, remove {name}", { name: b.name })}>{t("remove")}</ConfirmButton>
            </form>
          </li>
        ))}
      </ul>
      <form className="stack inline" onSubmit={make("/bots", "Its token")}>
        <label className="field grow">
          <span>{t("A bot called")}</span>
          <input name="name" maxLength={40} required placeholder="Deploys" />
        </label>
        <button type="submit" className="button small">
          {t("Make the bot")}
        </button>
      </form>

      <h3>{t("Addresses that write in a room")}</h3>
      <p className="quiet">
        {parts(
          t("Whatever is posted to the address as {json} is said in its room, in its name. Whoever holds the address can write there: give it to the service that should, and to nobody else."),
          { json: <code>{`{"text": "…"}`}</code> },
        )}{" "}
        {slackToo}
      </p>
      <ul className="later-list">
        {(list.webhooks ?? []).map((h) => (
          <li key={h.id} className={h.stopped ? "rang" : undefined}>
            <div>
              {parts(t("{name} writes in #{room}", { room: h.channelName || "…" }), { name: <strong>{h.name}</strong> })}
              <p className="quiet">
                {used(h.lastUsed)}
                {!h.channelName && ` · ${t("a private room you are not in")}`}
                {h.maker ? ` · ${t("made by {name}", { name: h.maker })}` : ""}
                {h.stopped && ` · ${t("stopped: whoever made it can no longer read its room. Remove it, and make it again if it is still wanted")}`}
              </p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send(`/webhooks/${h.id}`, "DELETE");
              }}
            >
              <ConfirmButton sure={t("yes, remove {name}", { name: h.name })}>{t("remove")}</ConfirmButton>
            </form>
          </li>
        ))}
      </ul>
      <form className="stack inline" onSubmit={make("/webhooks", "Its address")}>
        <label className="field grow">
          <span>{t("Called")}</span>
          <input name="name" maxLength={40} required placeholder="CI" />
        </label>
        {room}
        <button type="submit" className="button small">
          {t("Make the address")}
        </button>
      </form>

      <h3>{t("Addresses piazza posts to")}</h3>
      {list.outgoingTo === "off" ? (
        <p className="quiet">{t("Whoever runs this server turned these off.")}</p>
      ) : (
        <>
          <p className="quiet">
            {parts(
              t("When something is said in the room - everything, or what begins with a word, like {word} - it is posted to the address, signed with a secret. If the address answers {json}, that is said in the room."),
              { word: <code>/deploy</code>, json: <code>{`{"text": "…"}`}</code> },
            )}{" "}
            {list.outgoingTo === "public" ? t("The address must be on the public internet.") : ""}
          </p>
          <ul className="later-list">
            {(list.outgoing ?? []).map((o) => (
              <li key={o.id} className={o.stopped ? "rang" : undefined}>
                <div>
                  {parts(o.trigger ? t("{name} hears {word} in #{room}", { room: o.channelName || "…" }) : t("{name} hears everything in #{room}", { room: o.channelName || "…" }), {
                    name: <strong>{o.name}</strong>,
                    word: <code>{o.trigger}</code>,
                  })}
                  <p className="quiet">
                    {o.url} · {o.lastAt
                      ? o.lastStatus
                        ? t("last answered {status}, {when}", { status: o.lastStatus, when: dateTime(o.lastAt, local) })
                        : t("last answered nothing, {when}", { when: dateTime(o.lastAt, local) })
                      : t("not called yet")}
                    {!o.channelName && ` · ${t("a private room you are not in")}`}
                    {o.maker ? ` · ${t("made by {name}", { name: o.maker })}` : ""}
                    {o.stoppedBecause === "failures" && ` · ${t("stopped after twenty failures in a row: remove it and make it again once the address answers")}`}
                    {o.stoppedBecause === "maker" && ` · ${t("stopped: whoever made it can no longer read its room. Remove it, and make it again if it is still wanted")}`}
                  </p>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    send(`/outgoing/${o.id}`, "DELETE");
                  }}
                >
                  <ConfirmButton sure={t("yes, remove {name}", { name: o.name })}>{t("remove")}</ConfirmButton>
                </form>
              </li>
            ))}
          </ul>
          <form className="stack inline" onSubmit={make("/outgoing", "Its secret")}>
            <label className="field">
              <span>{t("Called")}</span>
              <input name="name" maxLength={40} required placeholder="Deploy" />
            </label>
            {room}
            <label className="field">
              <span>{t("The word, or nothing")}</span>
              <input name="trigger" maxLength={40} placeholder="/deploy" />
            </label>
            <label className="field grow">
              <span>{t("Posts to")}</span>
              <input name="url" type="url" maxLength={500} required placeholder="https://ci.example.com/hooks/piazza" />
            </label>
            <button type="submit" className="button small">
              {t("Make it")}
            </button>
          </form>
        </>
      )}
    </section>
  );
}
