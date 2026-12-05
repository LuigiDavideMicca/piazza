import { useEffect, useState } from "react";
import { CsrfField } from "borgo-framework";
import type { Person } from "@/.borgo/api-types";
import { Icon, Tile } from "@/components/bits";
import { usePopover } from "@/components/EmojiPicker";

export function ProfileCard({
  person,
  slug,
  online,
  self,
  canTalk,
  dmHref,
  onClose,
}: {
  person: Person;
  slug: string;
  online: boolean;
  self: boolean;
  canTalk: boolean;
  dmHref?: string;
  onClose: () => void;
}) {
  const ref = usePopover(onClose);
  return (
    <div className="profile-scrim">
      <div className="profile-card" ref={ref} role="dialog" aria-label={`${person.displayName}'s profile`}>
        <button type="button" className="ghost close" onClick={onClose} aria-label="Close">
          <Icon name="close" />
        </button>
        <Tile id={person.id} name={person.displayName} src={person.avatar} size="xl" />
        <h2>{person.displayName}</h2>
        <p className="handle">
          @{person.username} <span className={`role role-${person.role}`}>{person.role}</span>
        </p>
        <p className="presence">
          <span className={online ? "lamp lit" : "lamp"} /> {online ? "in the square now" : "away"}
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
            Edit your profile
          </a>
        ) : dmHref ? (
          <a className="button small" href={dmHref}>
            <Icon name="chat" size={16} /> Message
          </a>
        ) : canTalk ? (
          <form method="post" action={`/w/${slug}/people`}>
            <CsrfField />
            <input type="hidden" name="intent" value="dm" />
            <input type="hidden" name="userId" value={person.id} />
            <button type="submit" className="button small">
              <Icon name="chat" size={16} /> Message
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
  const [hour, setHour] = useState("");
  useEffect(() => {
    try {
      setHour(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: zone }).format(new Date()));
    } catch {}
  }, [zone]);
  return hour ? (
    <p className="quiet">
      {hour} where they are <span>({zone.replace(/_/g, " ")})</span>
    </p>
  ) : null;
}
