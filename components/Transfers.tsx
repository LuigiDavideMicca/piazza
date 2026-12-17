import { useEffect, useState } from "react";
import { apiFetch } from "borgo-framework";
import type { Transfer } from "@/.borgo/api-types";
import { Icon, Meter } from "@/components/bits";
import { fileSize } from "@/lib/format";
import { refused, useT } from "@/lib/i18n";

// What an export or an import is doing, read again every two seconds while
// the server works on it, and what it found once it is done.

// what an import left out, as the report says it (the api's codes)
const SKIPPED: Record<string, string> = {
  "slack-notices": "notices Slack writes by itself - joined, left, renamed: not messages anybody wrote",
  "slack-files": "files Slack keeps on its own servers: each message says the file's name, and the file was not fetched",
  "slack-files-token": "files Slack would not give with the token: each message says the file's name",
  "slack-files-elsewhere": "files the export names somewhere other than files.slack.com, which are never fetched",
  "slack-files-failed": "files that could not be fetched from Slack: each message says the file's name",
  "slack-files-time": "files not fetched within the three hours an import gives Slack",
  "slack-files-disk": "files not fetched because this server is short of disk space",
  "slack-files-many": "files past the 200,000 one import fetches",
  "mattermost-notices": "notices Mattermost writes by itself - joined, left, renamed: not messages anybody wrote",
  "mattermost-other-teams": "channels and conversations of the export's other teams: bring each team in as a workspace of its own",
  "mattermost-other-posts": "posts in the other teams' channels and conversations",
  "mattermost-other-people": "people of the export who are in none of this team's channels or conversations",
  "mattermost-saved": "posts people had saved for themselves: saving is each person's own, and the export does not carry it",
  "mattermost-rooms": "channels of a kind piazza does not have",
  "mattermost-unreadable": "lines of the export piazza does not read",
  "discord-notices": "notices Discord writes by itself - joined, boosted, pinned: not messages anybody wrote",
  "discord-files": "files the export names on Discord's servers: it was made without --media, so each message says the file's name",
  "discord-other-servers": "channels of the other servers in the export: bring each server in as a workspace of its own",
  "discord-reactions": "reactions with an emoji of the server's own whose picture is not in the export, or with nobody named",
  "discord-reaction-people": "people who reacted whom the export does not name: DiscordChatExporter names only some",
  "discord-thread-start": "threads whose first message is not in the export: their first answer stands in the room and the rest hang from it",
  "discord-twice": "channels the export holds twice: the first is kept",
  "discord-unreadable": "messages the export holds that piazza does not read",
  sections: "categories past the fifty sections a sidebar holds",
  "slack-reactions": "reactions with an emoji of Slack's own or the workspace's, which has no picture here",
  "slack-empty": "messages with nothing in them",
  "slack-unreadable": "messages whose time could not be read from Slack's export",
  "slack-rooms": "channels whose folder name is not a plain name",
  "thread-missing": "answers to a message that is not in the archive: they stand in the room by themselves",
  "files-too-big": "files bigger than one file may be on this server",
  "files-many": "files past the ten a message carries",
  "files-missing": "files the archive names and does not hold",
  "storage-full": "files past what a workspace may keep on this server",
  "members-full": "people past what a workspace holds on this server: they are deactivated, and can be brought back when there is room",
  "messages": "messages the archive names twice, or by no number",
  "messages-empty": "messages with nothing in them",
  "reactions": "reactions that are not an emoji",
  "edits": "earlier versions past the fifty a message keeps",
  "polls": "questions with fewer than two choices or more than ten",
  "groups": "groups whose handle is taken or is not one",
  "emoji": "emoji whose name or picture this server does not take",
  "rooms": "rooms of a kind piazza does not have",
  "links": "links at the top of a room that are not an http or https address, or go to a message that did not come in",
  "scim-tokens": "SCIM tokens: none is carried to another server. An owner makes a new one here, under Identity provider, and gives it to the provider with this server's address",
  directory: "rules of the identity provider, or people and groups it holds, that this server does not take or holds already",
  roles: "roles of the workspace's own with a name this server does not take, twice, or past fifty",
};

const done = (t: Transfer) => t.state === "done" || t.state === "failed";

// usePolled keeps a transfer up to date until it is done or failed
export function usePolled(initial: Transfer | null) {
  const [transfer, setTransfer] = useState<Transfer | null>(initial);
  useEffect(() => {
    if (!transfer || done(transfer) || transfer.state === "receiving") return;
    const timer = setTimeout(async () => {
      const res = await apiFetch(`/api/transfers/${transfer.id}`).catch(() => null);
      if (res?.ok) setTransfer(await res.json());
      else setTransfer({ ...transfer });
    }, 2000);
    return () => clearTimeout(timer);
  }, [transfer]);
  return [transfer, setTransfer] as const;
}

export function Progress({ transfer }: { transfer: Transfer }) {
  const t = useT();
  const p = transfer.progress;
  if (transfer.state === "failed") {
    return (
      <p className="error" role="alert">
        {refused(t, transfer.error || "that did not work")}
      </p>
    );
  }
  if (transfer.state === "waiting") return <p role="status">{t("Waiting for its turn on the server…")}</p>;
  if (transfer.state !== "running") return null;
  return (
    <div role="status">
      {p.rooms > 0 && <Meter used={p.roomsDone} max={p.rooms} label={t("{done} of {all} rooms", { done: p.roomsDone, all: p.rooms })} />}
      <p className="quiet">
        {t("{done} of {all} rooms, {messages} messages, {files} files so far", { done: p.roomsDone, all: p.rooms, messages: p.messages, files: p.files })}
      </p>
    </div>
  );
}

// The owner's export: asked for, written by the server, downloaded once
export function ExportPanel({ slug, exports }: { slug: string; exports: Transfer[] }) {
  const t = useT();
  const latest = exports.find((e) => !e.downloaded) ?? null;
  const [transfer, setTransfer] = usePolled(latest);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function prepare() {
    setBusy(true);
    setError("");
    const res = await apiFetch(`/api/w/${slug}/exports`, { method: "POST" }).catch(() => null);
    setBusy(false);
    const body = await res?.json().catch(() => ({}));
    if (!res?.ok) return setError(body?.error ?? "the connection dropped");
    setTransfer(body as Transfer);
  }
  return (
    <section className="panel" id="export">
      <h2>{t("Take it with you")}</h2>
      <p>
        {t("Every room, the private ones and the archived ones too, with their messages, threads, reactions, polls, earlier versions and files, and the people, groups and emoji: one zip piazza can read back, here or on another server.")}
      </p>
      <p className="quiet">
        {t("Conversations face to face are not in it: they belong to the people in them, who each take their own from their account. The export holds the address of each person, so that an import finds them again: keep it as you would keep their addresses. Taking it is written in the security log.")}
      </p>
      {transfer && !transfer.downloaded && <Progress transfer={transfer} />}
      {transfer?.state === "done" && !transfer.downloaded && (transfer.progress.unreadable ?? 0) > 0 && (
        <p className="quiet" role="note">
          {transfer.progress.unreadable === 1
            ? t("1 file could not be read on this server and is not in the export: its message still names it, and the server's log says which.")
            : t("{n} files could not be read on this server and are not in the export: their messages still name them, and the server's log says which.", { n: transfer.progress.unreadable ?? 0 })}
        </p>
      )}
      {transfer?.state === "done" && !transfer.downloaded ? (
        <p>
          <a className="button small" href={`/api/transfers/${transfer.id}/download`} download onClick={() => setTimeout(() => setTransfer({ ...transfer, downloaded: true }), 500)}>
            <Icon name="download" size={16} /> {t("Download the export ({size})", { size: fileSize(transfer.bytes) })}
          </a>{" "}
          <span className="quiet">{t("The link works once, for a day.")}</span>
        </p>
      ) : (
        (!transfer || done(transfer) || transfer.downloaded) && (
          <button type="button" className="button small quiet-button" onClick={prepare} disabled={busy}>
            <Icon name="download" size={16} /> {t("Prepare the export")}
          </button>
        )
      )}
      {error && (
        <p className="error" role="alert">
          {refused(t, error)}
        </p>
      )}
    </section>
  );
}

export function Report({ transfer }: { transfer: Transfer }) {
  const t = useT();
  const r = transfer.report;
  if (!r) return null;
  return (
    <div className="report" role="status">
      <p>
        <Icon name="check" size={16} />{" "}
        {t("{name} is here: {rooms} rooms, {messages} messages, {files} files.", { name: transfer.name, rooms: r.rooms, messages: r.messages, files: r.files })}
      </p>
      <p>
        {t("{people} people: {matched} found among the accounts here, {placeholders} waiting to be claimed.", { people: r.people, matched: r.matched, placeholders: r.placeholders })}
      </p>
      {r.placeholders > 0 && (
        <p className="quiet">
          {t("Whoever has no account here yet keeps what they wrote under their name. On the people page an admin invites each of them to claim it: accepting the invite makes it theirs.")}
        </p>
      )}
      {(r.skipped ?? []).length > 0 && (
        <>
          <h3>{t("Left out")}</h3>
          <ul className="skipped">
            {(r.skipped ?? []).map((s) => (
              <li key={s.code}>
                <strong>{s.count}</strong> {t(SKIPPED[s.code] ?? s.code)}
              </li>
            ))}
          </ul>
        </>
      )}
      <p>
        <a className="button small" href={`/w/${r.workspace}`}>
          {t("Open {name}", { name: transfer.name })} <Icon name="arrow" size={16} />
        </a>
      </p>
    </div>
  );
}

// Bring a workspace in: the archive goes up a piece at a time, so that an
// archive of a gigabyte passes every limit a proxy sets on one request and
// goes on from where it stopped when the connection drops
export function ImportForm({ maxBytes, chunk, initial }: { maxBytes: number; chunk: number; initial: Transfer | null }) {
  const t = useT();
  const [transfer, setTransfer] = usePolled(initial);
  const [sent, setSent] = useState(0);
  const [size, setSize] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [source, setSource] = useState("piazza");

  async function begin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const file = data.get("archive") as File | null;
    if (!file || file.size === 0) return setError("choose the archive to bring in");
    if (file.size > maxBytes) return setError("that archive is bigger than this server takes (IMPORT_MAX_MB)");
    setError("");
    setBusy(true);
    setSize(file.size);
    setSent(0);
    try {
      const res = await apiFetch("/api/imports", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          source,
          team: source === "mattermost" || source === "discord" ? String(data.get("team") ?? "").trim() : "",
          address: String(data.get("address") ?? "").toLowerCase(),
          name: data.get("name"),
          size: file.size,
        }),
      });
      const made = await res.json();
      if (!res.ok) throw new Error(made.error ?? "could not begin the import");
      let at = 0;
      let tries = 0;
      while (at < file.size) {
        const piece = file.slice(at, Math.min(at + chunk, file.size));
        const put = await apiFetch(`/api/imports/${made.id}?at=${at}`, { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: piece }).catch(() => null);
        if (!put?.ok) {
          // a dropped connection: ask where it stands, and go on from there
          if (++tries > 5) throw new Error("the connection dropped");
          // a piece that is still arriving from the try before is answered 409
          // until it has landed: a moment longer each time
          await new Promise((done) => setTimeout(done, 1000 * tries));
          const now = await apiFetch(`/api/transfers/${made.id}`).catch(() => null);
          if (now?.ok) at = (await now.json()).bytes;
          continue;
        }
        tries = 0;
        at = (await put.json()).bytes;
        setSent(at);
      }
      // the token goes with the start, once, and is never kept: here it is
      // read from the field and nowhere else
      const token = source === "slack" ? String(data.get("slackToken") ?? "").trim() : "";
      const started = await apiFetch(`/api/imports/${made.id}/start`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(token ? { slackToken: token } : {}),
      });
      const body = await started.json();
      if (!started.ok) throw new Error(body.error ?? "could not start the import");
      setTransfer(body);
    } catch (e) {
      setError(e instanceof Error ? e.message : "that did not work");
    } finally {
      setBusy(false);
    }
  }

  if (transfer && transfer.state !== "receiving") {
    return (
      <section className="panel" id="import-status">
        <h2>{t("Bringing in {name}", { name: transfer.name })}</h2>
        <Progress transfer={transfer} />
        {transfer.state === "done" && <Report transfer={transfer} />}
        {done(transfer) && (
          <button type="button" className="button small quiet-button" onClick={() => setTransfer(null)}>
            {t("Bring in another")}
          </button>
        )}
      </section>
    );
  }
  return (
    <form className="panel stack" onSubmit={begin}>
      <fieldset className="choices">
        <legend>{t("What it comes from")}</legend>
        {[
          ["piazza", t("A workspace exported from piazza")],
          ["slack", t("Slack's export of a workspace")],
          ["mattermost", t("Mattermost's bulk export (mmctl export create)")],
          ["discord", t("A Discord server exported by DiscordChatExporter, as JSON")],
        ].map(([value, label]) => (
          <label className="choice" key={value}>
            <input type="radio" name="source" value={value} checked={source === value} onChange={() => setSource(value)} /> {label}
          </label>
        ))}
      </fieldset>
      {source === "slack" && (
        <label className="field">
          <span>{t("A Slack token, to bring the files (optional)")}</span>
          <input name="slackToken" type="password" autoComplete="off" spellCheck={false} placeholder="xoxb-…" pattern="xox[a-z]?(\.[a-z]+)?-[A-Za-z0-9\-]{8,250}" />
          <small className="quiet">
            {t("Slack's export names its files and does not hold them. With a token of an app of the workspace that may read files (files:read), this server fetches them from files.slack.com once, before the import begins. The token is held in memory until then and forgotten: never saved, never written in a log. Without one, each message says its file's name. A zip that already holds the files beside the export needs none.")}
          </small>
        </label>
      )}
      {(source === "mattermost" || source === "discord") && (
        <label className="field">
          <span>{source === "mattermost" ? t("The team to bring in (optional)") : t("The server to bring in (optional)")}</span>
          <input name="team" maxLength={80} autoCapitalize="none" />
          <small className="quiet">
            {source === "mattermost"
              ? t("An export may hold several teams, and an import makes one workspace: name the team, or the first is brought in. Bring the others in one at a time.")
              : t("A zip may hold several servers: name one, or the one with the most channels is brought in. Conversations exported beside it come too.")}
          </small>
        </label>
      )}
      <label className="field">
        <span>{t("The archive (.zip)")}</span>
        <input type="file" name="archive" accept=".zip,application/zip" required />
        <small className="quiet">{t("Up to {size}.", { size: fileSize(maxBytes) })}</small>
      </label>
      <label className="field">
        <span>{t("Name")}</span>
        <input name="name" placeholder="Acme" maxLength={80} required />
      </label>
      <label className="field">
        <span>{t("Address")}</span>
        <input name="address" placeholder="acme" pattern="[a-zA-Z0-9][a-zA-Z0-9\-]{1,38}" title={t("2 to 39 characters: letters, digits and dashes")} autoCapitalize="none" required />
        <small className="quiet">{t("A new workspace is made at this address: an import never writes into one that exists.")}</small>
      </label>
      {busy && size > 0 && (
        <div role="status">
          <Meter used={sent} max={size} label={t("{sent} of {size} sent", { sent: fileSize(sent), size: fileSize(size) })} />
          <p className="quiet">{t("{sent} of {size} sent", { sent: fileSize(sent), size: fileSize(size) })}</p>
        </div>
      )}
      <div>
        <button type="submit" className="button" disabled={busy}>
          {t("Bring it in")}
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {refused(t, error)}
        </p>
      )}
    </form>
  );
}
