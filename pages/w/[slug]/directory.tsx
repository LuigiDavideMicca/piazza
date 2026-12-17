import { redirect, type LoaderContext, href } from "borgo-framework";
import type { DirectoryView } from "@/.borgo/api-types";
import { Directory } from "@/components/Directory";
import { useFrame } from "@/components/Shell";
import { titled } from "@/lib/head";
import { useT } from "@/lib/i18n";
import { frame } from "@/lib/server";

export const head = titled(({ t }) => t("Identity provider"), { in: "workspace" });

// what the workspace's identity provider decides here, for its admins and
// owners: the api answers 403 to anybody else, and this page sends them
// back to the workspace before asking
export async function loader(context: LoaderContext) {
  const { view } = await frame(context);
  if (view.workspace.role !== "owner" && view.workspace.role !== "admin") return redirect(`/w/${context.params.slug}`);
  const dir = await context.api("GET /api/w/{workspace}/directory", { params: { workspace: context.params.slug } });
  return { dir };
}

export default function DirectoryPage({ dir }: { dir: DirectoryView }) {
  const t = useT();
  const { view } = useFrame();
  return (
    <main className="page">
      <h1>{t("Identity provider")}</h1>
      <p>
        <a href={href("/w/[slug]/settings", { slug: view.workspace.slug })}>{t("Back to the workspace settings")}</a>
      </p>
      <Directory dir={dir} />
    </main>
  );
}
