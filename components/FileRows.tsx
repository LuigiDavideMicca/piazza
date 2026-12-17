import type { ReactNode } from "react";
import { href } from "borgo-framework";
import type { FileEntry } from "@/.borgo/api-types";
import { Icon } from "@/components/bits";
import { dateTime, fileSize } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { clock } from "@/lib/recording";

// files, each with who said it, where and when, and the way to that message;
// one found by the words inside it, with the piece of them around what was
// looked for, as snippet draws it
export function FileRows({ files, slug, local, snippet }: { files: FileEntry[]; slug: string; local: boolean; snippet?: (text: string) => ReactNode }) {
  const t = useT();
  return (
    <ul className="file-rows">
      {files.map((f) => (
        <li key={f.file.id}>
          {f.file.mime.startsWith("image/") && !f.file.huge ? (
            <img src={f.file.tiny || f.file.url} alt="" loading="lazy" />
          ) : (
            <Icon name={f.file.voiceMs > 0 ? "mic" : "file"} size={22} />
          )}
          <div>
            <a href={f.file.url} download={f.file.filename} className="file-name">
              {f.file.filename}
            </a>{" "}
            <span className="quiet">{f.file.voiceMs > 0 ? `${t("voice message")} · ${clock(f.file.voiceMs)}` : fileSize(f.file.bytes)}</span>
            {f.snippet && snippet && <p className="file-snippet">{snippet(f.snippet)}</p>}
            <p className="quiet">
              {f.by} · {f.channelKind === "dm" ? t("a conversation") : `#${f.channelName}`} · {dateTime(f.at, local)} ·{" "}
              <a href={href("/w/[slug]/c/[channel]", { slug, channel: f.file.channelId }, { hash: `m-${f.messageId}` })}>{t("where it was said")}</a>
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
