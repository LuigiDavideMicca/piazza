import { redirect, type LoaderContext, href } from "borgo-framework";
import type { SecurityEvent } from "@/.borgo/api-types";
import { SecurityLog, WORKSPACE_GROUPS, filtersOf, type LogFilters } from "@/components/SecurityLog";
import { useFrame } from "@/components/Shell";
import { frame } from "@/lib/server";
import { titled } from "@/lib/head";
import { useT } from "@/lib/i18n";

export const head = titled(({ t }) => t("Security log"), { in: "workspace" });

// What touched this workspace's keys, its people and its settings, for its
// owners: the api answers 403 to anybody else, and this page sends them back
// to the workspace before asking.
export async function loader(context: LoaderContext) {
  const { view } = await frame(context);
  if (view.workspace.role !== "owner") return redirect(`/w/${context.params.slug}`);
  const url = new URL(context.request.url);
  const filters = filtersOf(url);
  const before = Number(url.searchParams.get("before")) || 0;
  const log = await context.api("GET /api/w/{workspace}/security", {
    params: { workspace: context.params.slug },
    query: before ? { ...filters, before } : filters,
  });
  return { events: log.events ?? [], hasMore: log.hasMore, filters };
}

export default function Security({ events, hasMore, filters }: { events: SecurityEvent[]; hasMore: boolean; filters: LogFilters }) {
  const t = useT();
  const { view } = useFrame();
  const slug = view.workspace.slug;
  return (
    <main className="page">
      <h1>{t("Security log")}</h1>
      <p className="quiet">
        {t("Bot tokens made, used and taken away, webhooks, roles changed, people shown the door, settings and exports, newest first: who did it, from which network and with which browser. Read by the owners. Sign-ins are each person's own, and are not here.")}
      </p>
      <p>
        <a href={href("/w/[slug]/settings", { slug })}>{t("Back to the workspace settings")}</a>
      </p>
      <SecurityLog events={events} hasMore={hasMore} filters={filters} page={`/w/${slug}/security`} api={`/api/w/${slug}/security/export`} groups={WORKSPACE_GROUPS} />
    </main>
  );
}
