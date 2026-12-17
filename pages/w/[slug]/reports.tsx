import type { LoaderContext } from "borgo-framework";
import type { OwnReport, Report } from "@/.borgo/api-types";
import { IllegalNote, OwnReportList, ReportQueue } from "@/components/Reports";
import { useFrame } from "@/components/Shell";
import { titled } from "@/lib/head";
import { useT } from "@/lib/i18n";
import { frame } from "@/lib/server";

export const head = titled(({ t }) => t("Reports"), { in: "workspace" });

// What was reported: for an admin the list to decide, for everybody what
// they reported themselves and what became of it
export async function loader(context: LoaderContext) {
  const { view } = await frame(context);
  // whoever handles reports: the admins, a role that handles them, the
  // moderators of a room for its own
  const admin = view.can.handleReports || view.can.moderateRooms || (view.moderates ?? []).length > 0;
  const where = { params: { workspace: context.params.slug } };
  const asked = new URL(context.request.url).searchParams;
  const handled = asked.get("status") === "handled";
  const before = Number(asked.get("before")) || 0;
  const query: Record<string, string | number> = {};
  if (handled) query.status = "handled";
  if (before) query.before = before;
  const [queue, mine] = await Promise.all([
    admin ? context.api("GET /api/w/{workspace}/reports", { ...where, query }) : null,
    context.api("GET /api/w/{workspace}/reports/mine", where),
  ]);
  return { queue: queue ? { reports: queue.reports ?? [], hasMore: queue.hasMore } : null, handled, mine: mine.reports ?? [] };
}

export default function Reports({ queue, handled, mine }: { queue: { reports: Report[]; hasMore: boolean } | null; handled: boolean; mine: OwnReport[] }) {
  const t = useT();
  const { view } = useFrame();
  return (
    <main className="page">
      <h1>{t("Reports")}</h1>
      {queue && <ReportQueue reports={queue.reports} handled={handled} hasMore={queue.hasMore} />}
      <OwnReportList reports={mine} />
      <IllegalNote contact={view.reportContact} />
    </main>
  );
}
