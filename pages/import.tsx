import type { LoaderContext } from "borgo-framework";
import type { ImportList } from "@/.borgo/api-types";
import { Icon } from "@/components/bits";
import { Plaza } from "@/components/Site";
import { ImportForm } from "@/components/Transfers";
import { titled } from "@/lib/head";
import { useT } from "@/lib/i18n";

export const head = titled(({ t }) => t("Bring a workspace in"));

// A workspace from an archive: one piazza exported, here or on another
// server, or Slack's export of a workspace. Who may is the server's to say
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
        {t("From a workspace exported from piazza, on this server or another, or from the export Slack gives a workspace's owner. It becomes a new workspace, and you own it.")}
      </p>
      <p className="quiet">
        {t("From Slack come the channels, the private ones and the conversations the export holds, the messages with their threads, reactions and edits, and the people. Files stay on Slack's servers: nothing is fetched from there, and each message that carried one says its name.")}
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
