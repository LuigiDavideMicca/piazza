import { Plaza } from "@/components/Site";
import { titled } from "@/lib/head";
import { useT } from "@/lib/i18n";

export const head = titled(({ t }) => t("The bell cracked"));

export default function ServerError() {
  const t = useT();
  return (
    <Plaza>
      <p className="eyebrow">500</p>
      <h1>{t("The bell cracked")}</h1>
      <p className="lead">{t("Something failed on our side while answering. Nothing you wrote was lost by reloading; try again in a moment.")}</p>
      <p>
        <a className="button" href="/app">
          {t("Back to your workspaces")}
        </a>
      </p>
    </Plaza>
  );
}
