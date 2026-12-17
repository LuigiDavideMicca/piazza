import type { LoaderContext } from "borgo-framework";
import type { ImportList } from "@/.borgo/api-types";
import { Icon } from "@/components/bits";
import { Plaza } from "@/components/Site";
import { ImportForm } from "@/components/Transfers";
import { titled } from "@/lib/head";
import { REPO } from "@/lib/links";
import { useT } from "@/lib/i18n";

export const head = titled(({ t }) => t("Bring a workspace in"));

// A workspace from an archive: one piazza exported, here or on another
// server, Slack's export of a workspace, Mattermost's bulk export, or a
// Discord server as DiscordChatExporter writes it. Who may is the server's to say
// (WORKSPACE_IMPORT): its admins, as it ships
export async function loader(context: LoaderContext) {
  const list = await context.api("GET /api/imports");
  return { list };
}

export default function Import({ list }: { list: ImportList }) {
  const t = useT();
  // one still being read is watched again; one that ended was seen ending
  const latest = (list.imports ?? []).find((i) => i.state === "waiting" || i.state === "running") ?? null;
  return (
    <Plaza
      nav={
        <a href="/app">{t("Your workspaces")}</a>
      }
    >
      <h1>{t("Bring a workspace in")}</h1>
      <p className="lead">
        {t("From a workspace exported from piazza, on this server or another, from the export Slack gives a workspace's owner, from Mattermost's bulk export, or from a Discord server exported with DiscordChatExporter. It becomes a new workspace, and you own it.")}
      </p>
      <p className="quiet">
        {t("From Slack come the channels, the private ones and the conversations the export holds, the messages with their threads, reactions and edits, and the people; the files when the zip holds them, or with a token you give for that once.")}{" "}
        {t("From Mattermost come one team's channels, its people's conversations, threads, reactions, pins, files and custom emoji. From Discord come one server's channels, under their categories, with threads, replies, reactions and, when it was exported with --media, the files.")}{" "}
        <a href={`${REPO}/blob/main/docs/moving-in.md`}>{t("What comes across, and what does not")}</a>
      </p>
      {list.may ? (
        <ImportForm maxBytes={list.maxBytes} chunk={list.chunk} initial={latest} />
      ) : (
        <p className="notice" role="status">
          <Icon name="lock" size={15} /> {t(list.why)}
        </p>
      )}
    </Plaza>
  );
}
