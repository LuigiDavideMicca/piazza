import { ApiError, redirect, type LoaderContext } from "borgo-framework";
import type { Statistics } from "@/.borgo/api-types";
import { useFrame } from "@/components/Shell";
import { StatisticsView } from "@/components/Statistics";
import { titled } from "@/lib/head";
import { useT } from "@/lib/i18n";

export const head = titled(({ t }) => t("Statistics"), { in: "workspace" });

// how the workspace is used, in counts, for its owners and admins: the api
// refuses everybody else, and this page sends them back to the rooms
export async function loader({ api, params, request }: LoaderContext) {
  const url = new URL(request.url);
  const query: Record<string, string> = {};
  for (const name of ["from", "to", "by"]) {
    const value = url.searchParams.get(name);
    if (value) query[name] = value;
  }
  try {
    const stats = await api("GET /api/w/{workspace}/statistics", { params: { workspace: params.slug }, query });
    return { stats, error: "" };
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return redirect(`/w/${params.slug}/rooms`);
    // a range the api refused: the last thirty days, and why
    if (error instanceof ApiError && error.status === 400) {
      const stats = await api("GET /api/w/{workspace}/statistics", { params: { workspace: params.slug } });
      return { stats, error: "a range of up to two years, its first day before its last" };
    }
    throw error;
  }
}

export default function StatisticsPage({ stats, error }: { stats: Statistics; error: string }) {
  const t = useT();
  const { view } = useFrame();
  const slug = view.workspace.slug;
  return (
    <main className="page">
      <h1>{t("Statistics")}</h1>
      <p className="quiet">{t("How {workspace} is used, in counts: what was written and sent, by how many people, and how it grows.", { workspace: view.workspace.name })}</p>
      {error && (
        <p className="error" role="alert">
          {t(error)}
        </p>
      )}
      <StatisticsView stats={stats} scope="workspace" page={`/w/${slug}/statistics`} exportUrl={`/api/w/${slug}/statistics/export`} />
    </main>
  );
}
