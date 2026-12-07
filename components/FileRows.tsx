import type { FileEntry } from "@/.borgo/api-types";
import { Icon } from "@/components/bits";
import { dateTime, fileSize } from "@/lib/format";
import { useT } from "@/lib/i18n";

// files, each with who said it, where and when, and the way to that message
export function FileRows({ files, slug, local }: { files: FileEntry[]; slug: string; local: boolean }) {
  const t = useT();
  return (
    <ul className="file-rows">
      {files.map((f) => (
        <li key={f.file.id}>
          {f.file.mime.startsWith("image/") && !f.file.huge ? <img src={f.file.tiny || f.file.url} alt="" loading="lazy" /> : <Icon name="file" size={22} />}
          <div>
            <a href={f.file.url} download={f.file.filename} className="file-name">
              {f.file.filename}
            </a>{" "}
            <span className="quiet">{fileSize(f.file.bytes)}</span>
            <p className="quiet">
              {f.by} · {f.channelKind === "dm" ? t("a conversation") : `#${f.channelName}`} · {dateTime(f.at, local)} ·{" "}
              <a href={`/w/${slug}/c/${f.file.channelId}#m-${f.messageId}`}>{t("where it was said")}</a>
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
