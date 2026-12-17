import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { initials } from "@/lib/format";
import { useT } from "@/lib/i18n";

export const PATHS: Record<string, string> = {
  hash: "M9 4 7 20M17 4l-2 16M4 9h16M3 15h16",
  lock: "M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z",
  plus: "M12 5v14M5 12h14",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  clip: "M20 11.5 12.5 19a5 5 0 0 1-7-7l8-8a3.5 3.5 0 0 1 5 5l-8 8a2 2 0 0 1-3-3l7-7",
  send: "M4 12 20 4l-5 16-3-7-8-1z",
  pencil: "M4 20l1-4L16 5l3 3L8 19l-4 1zM14 7l3 3",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
  smile: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.5 14a4 4 0 0 0 7 0M9 9.5v.5M15 9.5v.5",
  people: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14a6 6 0 0 1 3.5 6",
  door: "M6 21V4h9v17M4 21h16M15 6l4 1.5V21M11.5 12.5v1",
  menu: "M4 7h16M4 12h16M4 17h16",
  close: "M6 6l12 12M18 6 6 18",
  gear: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8",
  archive: "M4 5h16v4H4zM6 9v10h12V9M10 13h4",
  arrow: "M5 12h14M13 6l6 6-6 6",
  up: "M12 19V5M6 11l6-6 6 6",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8",
  file: "M7 3h7l4 4v14H7zM14 3v4h4",
  reply: "M9 7 4 12l5 5M4 12h10a6 6 0 0 1 6 6v1",
  pin: "M9 4h6l-1 6 3 3H7l3-3-1-6zM12 13v7",
  down: "M12 5v14M6 13l6 6 6-6",
  bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2zM10 20a2 2 0 0 0 4 0",
  chat: "M4 5h16v11H9l-5 4V5z",
  check: "M5 12l5 5 9-10",
  camera: "M4 8h3l2-3h6l2 3h3v11H4zM12 11a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  mute: "M6 16V11a6 6 0 0 1 9.5-4.9M18 11v5l2 2H8M10 20a2 2 0 0 0 4 0M4 4l16 16",
  copy: "M9 9h10v11H9zM5 15V4h10",
  download: "M12 4v11M7 11l5 5 5-5M5 20h14",
  shield: "M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3zM9 12l2 2 4-4",
  mail: "M4 6h16v12H4zM4 7l8 6 8-6",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  warn: "M12 4 3 20h18L12 4zM12 10v5M12 17.5v.5",
  bookmark: "M7 4h10v16l-5-4-5 4z",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3.5 2",
  star: "M12 4l2.5 5.2 5.7.8-4.1 4 1 5.6-5.1-2.7-5.1 2.7 1-5.6-4.1-4 5.7-.8z",
  poll: "M5 20V10M12 20V4M19 20v-7",
  more: "M6 12h.01M12 12h.01M18 12h.01",
  chevron: "M9 6l6 6-6 6",
  phone: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z",
  hangup: "M3 14.5c5-5 13-5 18 0l-2.4 2.4-3.6-1.5v-2.6a9 9 0 0 0-6 0v2.6l-3.6 1.5z",
  mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6",
  micoff: "M9 9v3a3 3 0 0 0 5 2.2M15 10V6a3 3 0 0 0-5.7-1.3M6 11a6 6 0 0 0 9.5 4.9M18 11a6 6 0 0 1-.4 2.2M12 17v4M9 21h6M4 4l16 16",
  video: "M3 7h12v10H3zM15 10.5l6-3.5v10l-6-3.5",
  videooff: "M9 7h6v6M15 15.5V17H3V7h3.5M15 10.5l6-3.5v10l-3-1.8M3 3l18 18",
  screen: "M3 5h18v11H3zM8 20h8M12 16v4",
  play: "M8 5v14l11-7z",
  pause: "M8 5v14M16 5v14",
  stop: "M7 7h10v10H7z",
};

export function Icon({ name, size = 18 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name] ?? ""} />
    </svg>
  );
}

// a maiolica tile for a face: the glaze is the person's, by their id. A
// picture of their own sits in the same frame. The initials are drawn, not
// written: a button with a face in it is named by the person's name, and
// "OL" read beside "Olga's profile" would be a second, wrong name (WCAG 2.5.3)
export function Tile({
  id,
  name,
  src,
  size = "md",
  online,
  away,
}: {
  id: number;
  name: string;
  src?: string;
  size?: "sm" | "md" | "lg" | "xl";
  online?: boolean;
  // here, and not looking: the lamp is turned down
  away?: boolean;
}) {
  const style = { "--glaze": (id * 47) % 360 } as CSSProperties;
  return (
    <span className={`tile tile-${size} tile-p${id % 4}${src ? " tile-photo" : ""}`} style={style} aria-hidden="true">
      {src ? <img src={src} alt="" loading="lazy" /> : <span className="tile-letters" data-letters={initials(name)} />}
      {online !== undefined && <span className={online ? (away ? "lamp lit low" : "lamp lit") : "lamp"} />}
    </span>
  );
}

export function ChannelMark({ kind }: { kind: string }) {
  if (kind === "private") return <Icon name="lock" size={15} />;
  return <span className="hashmark">#</span>;
}

// The first thing a keyboard reaches on every page: past the header and the
// rooms, straight to what the page is about (WCAG 2.4.1). Out of sight until
// it has the focus
export function SkipLink() {
  const t = useT();
  return (
    <a className="skip-link" href="#content">
      {t("Skip to the content")}
    </a>
  );
}

// A thing that cannot be taken back is asked twice, in place: the button
// becomes the question. Without javascript it is a plain submit, and the
// server's own rules are what stand between a click and the deed
export function ConfirmButton({
  children,
  sure,
  className = "ghost danger",
  name,
  value,
}: {
  children: ReactNode;
  sure: string;
  className?: string;
  name?: string;
  value?: string;
}) {
  const t = useT();
  const [live, setLive] = useState(false);
  const [asking, setAsking] = useState(false);
  useEffect(() => setLive(true), []);
  if (!live) {
    return (
      <button type="submit" className={className} name={name} value={value}>
        {children}
      </button>
    );
  }
  if (!asking) {
    return (
      <button type="button" className={className} onClick={() => setAsking(true)}>
        {children}
      </button>
    );
  }
  return (
    <span className="confirm" role="group" aria-label={t("Are you sure?")}>
      <button type="submit" className="ghost danger sure" name={name} value={value} autoFocus>
        {sure}
      </button>
      <button type="button" className="ghost" onClick={() => setAsking(false)}>
        {t("no")}
      </button>
    </span>
  );
}

// a link somebody has to send by hand deserves better than select-and-copy
export function CopyField({ value, label }: { value: string; label: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };
  return (
    <span className="copy-field">
      <input readOnly value={value} onFocus={(e) => e.currentTarget.select()} aria-label={label} />
      <button type="button" className="button small quiet-button" onClick={copy}>
        <Icon name={copied ? "check" : "copy"} size={15} /> {copied ? t("copied") : t("copy")}
      </button>
      {/* said once, to whoever cannot see the button change its word */}
      <span className="sr-only" role="status">
        {copied ? t("copied") : ""}
      </span>
    </span>
  );
}

// how full something is, against what it may hold
export function Meter({ used, max, label }: { used: number; max: number; label: string }) {
  const part = max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0;
  return (
    <div className={part >= 90 ? "meter full" : "meter"} role="img" aria-label={label}>
      <span style={{ width: `${part}%` }} />
    </div>
  );
}
