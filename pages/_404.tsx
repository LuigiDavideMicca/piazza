import { Plaza } from "@/components/Site";
import { useT } from "@/lib/i18n";

export const head = { title: "Not on this square · piazza" };

export default function NotFound() {
  const t = useT();
  return (
    <Plaza>
      <p className="eyebrow">404</p>
      <h1>{t("No such street")}</h1>
      <p className="lead">{t("This address leads nowhere on the square. It may have been a room that closed, or a link somebody mistyped.")}</p>
      <p>
        <a className="button" href="/app">
          {t("Back to your workspaces")}
        </a>
      </p>
    </Plaza>
  );
}
