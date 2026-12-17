import { useEffect, useState } from "react";
import { CsrfField } from "borgo-framework";
import type { Person } from "@/.borgo/api-types";
import { Icon, Tile } from "@/components/bits";
import { usePopover } from "@/components/EmojiPicker";
import { useFrame } from "@/components/Shell";
import { parts, useT } from "@/lib/i18n";

export function ProfileCard({
  person,
  slug,
  online,
  away,
  self,
  canTalk,
  dmHref,
  onClose,
}: {
  person: Person;
  slug: string;
  online: boolean;
  away?: boolean;
  self: boolean;
  canTalk: boolean;
  dmHref?: string;
  onClose: () => void;
}) {
  const t = useT();
  const ref = usePopover(onClose);
  // the roles of the workspace's own they hold
  const held = (useFrame().view.roles ?? []).filter((r) => (r.holders ?? []).includes(person.id));
  return (
    <div className="profile-scrim">
      <div className="profile-card" ref={ref} role="dialog" aria-label={t("{name}'s profile", { name: person.displayName })}>
        <button type="button" className="ghost close" onClick={onClose} aria-label={t("Close")}>
          <Icon name="close" />
        </button>
        <Tile id={person.id} name={person.displayName} src={person.avatar} size="xl" />
        <h2>{person.displayName}</h2>
        <p className="handle">
          @{person.username} <span className={`role role-${person.role}`}>{t(person.role)}</span>
        </p>
        {held.length > 0 && (
          <p className="custom-roles">
            {held.map((r) => (
              <span key={r.id} className="role role-custom">
                {r.name}
              </span>
            ))}
          </p>
        )}
        <p className="presence">
          <span className={online ? (away ? "lamp lit low" : "lamp lit") : "lamp"} /> {online ? (away ? t("in the square, away from the screen for a while") : t("in the square now")) : t("away")}
        </p>
        {(person.statusEmoji || person.statusText) && (
          <p className="status">
            {person.statusEmoji} {person.statusText}
          </p>
        )}
        {person.timezone && <LocalHour zone={person.timezone} />}
        {person.bio && <p className="bio">{person.bio}</p>}
        {self ? (
          <a className="button small" href="/settings">
            {t("Edit your profile")}
          </a>
        ) : dmHref ? (
          <a className="button small" href={dmHref}>
            <Icon name="chat" size={16} /> {t("Message")}
          </a>
        ) : canTalk ? (
          <form method="post" action={`/w/${slug}/people`}>
            <CsrfField />
            <input type="hidden" name="intent" value="dm" />
            <input type="hidden" name="userId" value={person.id} />
            <button type="submit" className="button small">
              <Icon name="chat" size={16} /> {t("Message")}
            </button>
          </form>
        ) : null}
      </div>
    </div>
  );
}

// what time it is where they are: known only in the browser, so it appears
// once the page is the browser's
function LocalHour({ zone }: { zone: string }) {
  const t = useT();
  const [hour, setHour] = useState("");
  useEffect(() => {
    try {
      setHour(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: zone }).format(new Date()));
    } catch {}
  }, [zone]);
  return hour ? (
    <p className="quiet">
      {parts(t("{hour} where they are {zone}", { hour }), { zone: <span>({zone.replace(/_/g, " ")})</span> })}
    </p>
  ) : null;
}
