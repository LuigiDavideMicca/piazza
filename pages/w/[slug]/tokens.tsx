import { redirect, type LoaderContext } from "borgo-framework";
import type { PersonalToken, PersonalTokens as List } from "@/.borgo/api-types";
import { PersonalTokens } from "@/components/Tokens";
import { titled } from "@/lib/head";
import { useT } from "@/lib/i18n";
import { frame } from "@/lib/server";

export const head = titled(({ t }) => t("Your tokens"), { in: "workspace" });

// the tokens a person cut for their own scripts, and for an owner everybody's
export async function loader(context: LoaderContext) {
  const { view } = await frame(context);
  // a guest has none
  if (view.workspace.role === "guest") return redirect(`/w/${context.params.slug}`);
  const where = { params: { workspace: context.params.slug } };
  const [mine, all] = await Promise.all([
    context.api("GET /api/w/{workspace}/tokens", where),
    view.workspace.role === "owner" ? context.api("GET /api/w/{workspace}/tokens", { ...where, query: { all: 1 } }) : null,
  ]);
  return { mine, everybody: all ? (all.tokens ?? []) : null };
}

export default function Tokens({ mine, everybody }: { mine: List; everybody: PersonalToken[] | null }) {
  const t = useT();
  return (
    <main className="page">
      <h1>{t("Your tokens")}</h1>
      <PersonalTokens mine={mine} everybody={everybody} />
    </main>
  );
}
