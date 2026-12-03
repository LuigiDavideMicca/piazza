import type { CSSProperties } from "react";
import { initials } from "@/lib/format";

const PATHS: Record<string, string> = {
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
};

export function Icon({ name, size = 18 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name] ?? ""} />
    </svg>
  );
}

// a maiolica tile for a face: the glaze is the person's, by their id. A
// picture of their own sits in the same frame
export function Tile({
  id,
  name,
  src,
  size = "md",
  online,
}: {
  id: number;
  name: string;
  src?: string;
  size?: "sm" | "md" | "lg" | "xl";
  online?: boolean;
}) {
  const style = { "--glaze": (id * 47) % 360 } as CSSProperties;
  return (
    <span className={`tile tile-${size} tile-p${id % 4}${src ? " tile-photo" : ""}`} style={style} aria-hidden="true">
      {src ? <img src={src} alt="" loading="lazy" /> : <span className="tile-letters">{initials(name)}</span>}
      {online !== undefined && <span className={online ? "lamp lit" : "lamp"} />}
    </span>
  );
}

export function ChannelMark({ kind }: { kind: string }) {
  if (kind === "private") return <Icon name="lock" size={15} />;
  return <span className="hashmark">#</span>;
}
