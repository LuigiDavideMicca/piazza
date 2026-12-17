import { useId, useState } from "react";
import { apiFetch } from "borgo-framework";
import type { RoomLink, RoomLinkList } from "@/.borgo/api-types";
import { Icon } from "@/components/bits";
import { usePopover } from "@/components/EmojiPicker";
import { Sheet } from "@/components/Sheet";
import { refused, useT } from "@/lib/i18n";
import { MAX_LINK_TITLE, MAX_ROOM_LINKS, hostOf, linkable, linksToSend, messageIdFromAddress, moveLink, type LinkDraft } from "@/lib/roomlinks";

// The links at the top of a room (api/roomlinks.go): a bar of a few named
// addresses, and messages of the room, under its head. An address opens in
// a tab of its own and is told nothing of where it was opened from
// (noopener, noreferrer); beside its name is the domain it really goes to.
// Nothing is fetched from any of them. On a phone the bar folds to one
// button, and opens as a list a finger can use.

let drafted = 0;
const draftOf = (l: { title: string; url: string; messageId: number }): LinkDraft => ({ key: `l${++drafted}`, title: l.title, url: l.url, messageId: l.messageId });

// the bar, written whole, to the api: what it answers is what the room shows
export async function saveLinks(base: string, links: ReturnType<typeof linksToSend>): Promise<{ links?: RoomLink[]; error?: string }> {
  try {
    const res = await apiFetch(`${base}/links`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ links }) });
    const body = await res.json().catch(() => null);
    if (!res.ok) return { error: body?.error ?? "that did not work" };
    return { links: (body as RoomLinkList).links ?? [] };
  } catch {
    return { error: "the connection dropped" };
  }
}

export function RoomLinks({
  base,
  links,
  canEdit,
  editing,
  onEditing,
  onSaved,
  onJump,
  slug,
  channelId,
}: {
  base: string;
  links: RoomLink[];
  canEdit: boolean;
  editing: boolean;
  onEditing: (open: boolean) => void;
  onSaved: (links: RoomLink[]) => void;
  onJump: (messageId: number) => void;
  slug: string;
  channelId: number;
}) {
  const t = useT();
  const list = useId();
  // on a phone the bar is one button until it is opened
  const [open, setOpen] = useState(false);
  if (links.length === 0 && !editing) return null;
  return (
    <nav className={`room-links${open ? " open" : ""}${links.length === 0 ? " empty" : ""}`} aria-label={t("Links at the top of this room")}>
      {links.length > 0 && (
        <button type="button" className="ghost room-links-fold" aria-expanded={open} aria-controls={list} onClick={() => setOpen(!open)}>
          <Icon name="link" size={16} /> {links.length === 1 ? t("1 link") : t("{n} links", { n: links.length })}
          <Icon name="chevron" size={14} />
        </button>
      )}
      <ul id={list}>
        {links.map((l) => (
          <li key={l.id}>
            {l.messageId ? (
              <button type="button" className="room-link" onClick={() => (onJump(l.messageId), setOpen(false))} title={t("A message of this room")}>
                <Icon name="chat" size={15} />
                <span className="link-title">{l.title}</span>
              </button>
            ) : (
              <a className="room-link" href={l.url} target="_blank" rel="noopener noreferrer" title={l.url}>
                <Icon name="link" size={15} />
                <span className="link-title">{l.title}</span>
                <span className="link-host">{l.host}</span>
              </a>
            )}
          </li>
        ))}
        {canEdit && links.length > 0 && (
          <li className="room-links-edit">
            <button type="button" className="ghost" onClick={() => onEditing(!editing)} aria-expanded={editing} aria-label={t("Change the links at the top")} title={t("Change the links at the top")}>
              <Icon name="pencil" size={15} />
            </button>
          </li>
        )}
      </ul>
      {editing && <LinksEditor base={base} links={links} slug={slug} channelId={channelId} onSaved={onSaved} onClose={() => onEditing(false)} />}
    </nav>
  );
}

// what the bar holds, to change: a name and an address a row, in order
function LinksEditor({
  base,
  links,
  slug,
  channelId,
  onSaved,
  onClose,
}: {
  base: string;
  links: RoomLink[];
  slug: string;
  channelId: number;
  onSaved: (links: RoomLink[]) => void;
  onClose: () => void;
}) {
  const t = useT();
  const ref = usePopover(onClose);
  const [rows, setRows] = useState<LinkDraft[]>(() => (links.length ? links.map(draftOf) : [draftOf({ title: "", url: "", messageId: 0 })]));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const change = (key: string, what: Partial<LinkDraft>) => setRows((now) => now.map((r) => (r.key === key ? { ...r, ...what } : r)));
  const add = () => setRows((now) => (now.length >= MAX_ROOM_LINKS ? now : [...now, draftOf({ title: "", url: "", messageId: 0 })]));

  async function save() {
    // a row left empty is no link; a row half written is asked about
    const kept = rows.filter((r) => r.messageId || r.title.trim() || r.url.trim());
    for (const r of kept) {
      if (!r.title.trim()) return setError(t("give the link a name"));
      if (!r.messageId && !messageIdFromAddress(r.url, location.origin, slug, channelId) && !linkable(r.url)) return setError(t("a link starts with https:// or http://"));
    }
    setBusy(true);
    setError("");
    const said = await saveLinks(base, linksToSend(kept, location.origin, slug, channelId));
    setBusy(false);
    if (said.error) return setError(refused(t, said.error));
    onSaved(said.links ?? []);
    onClose();
  }

  return (
    <Sheet onClose={onClose}>
      <div className="popover room-links-editor" ref={ref} role="dialog" aria-label={t("Links at the top of this room")}>
        <h2>{t("Links at the top")}</h2>
        <p className="quiet">{t("A few addresses everybody here needs at hand, and messages of the room. Addresses open in a tab of their own; piazza never fetches them.")}</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <ol>
            {rows.map((r, i) => {
              const host = r.messageId ? "" : hostOf(r.url);
              return (
                <li key={r.key} className="link-row">
                  <div className="link-fields">
                    <label className="field">
                      <span>{t("Name")}</span>
                      <input
                        value={r.title}
                        maxLength={MAX_LINK_TITLE}
                        onChange={(e) => change(r.key, { title: e.target.value })}
                        placeholder={t("The plan")}
                      />
                    </label>
                    {r.messageId ? (
                      <p className="link-message quiet">
                        <Icon name="chat" size={14} /> {t("A message of this room")}
                      </p>
                    ) : (
                      <label className="field">
                        <span>
                          {t("Address")}
                          {host && <span className="link-host"> {host}</span>}
                        </span>
                        <input
                          value={r.url}
                          type="url"
                          inputMode="url"
                          autoCapitalize="none"
                          spellCheck={false}
                          maxLength={2048}
                          placeholder="https://"
                          onChange={(e) => change(r.key, { url: e.target.value })}
                        />
                      </label>
                    )}
                  </div>
                  <div className="link-moves">
                    <button type="button" className="ghost" onClick={() => setRows((now) => moveLink(now, i, -1))} disabled={i === 0} aria-label={t("Move {name} up", { name: r.title || t("this link") })} title={t("up")}>
                      <Icon name="up" size={16} />
                    </button>
                    <button type="button" className="ghost" onClick={() => setRows((now) => moveLink(now, i, 1))} disabled={i === rows.length - 1} aria-label={t("Move {name} down", { name: r.title || t("this link") })} title={t("down")}>
                      <Icon name="down" size={16} />
                    </button>
                    <button type="button" className="ghost" onClick={() => setRows((now) => now.filter((x) => x.key !== r.key))} aria-label={t("Take {name} away", { name: r.title || t("this link") })} title={t("take away")}>
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
          {rows.length < MAX_ROOM_LINKS ? (
            <button type="button" className="ghost add-link" onClick={add}>
              <Icon name="plus" size={16} /> {t("Add a link")}
            </button>
          ) : (
            <p className="quiet">{t("A room keeps ten links at its top, at most.")}</p>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="link-actions">
            <button type="submit" className="button small" disabled={busy}>
              {busy ? t("saving…") : t("Save")}
            </button>
            <button type="button" className="ghost" onClick={onClose}>
              {t("Cancel")}
            </button>
          </div>
        </form>
      </div>
    </Sheet>
  );
}
