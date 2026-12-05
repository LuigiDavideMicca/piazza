import type { HeadContext, LoaderContext } from "borgo-framework";
import type { Found } from "@/.borgo/api-types";
import { FoundList } from "@/components/FoundList";
import { workspaceName } from "@/lib/format";

export const head = (_: unknown, context: HeadContext) => ({ title: `Kept for later · ${workspaceName(context)}` });

export async function loader({ api, params }: LoaderContext) {
  const { items } = await api("GET /api/w/{workspace}/saved", { params: { workspace: params.slug } });
  return { items: items ?? [] };
}

export default function Saved({ items }: { items: Found[] }) {
  return (
    <main className="page">
      <h1>Kept for later</h1>
      <p className="quiet">
        {items.length === 0
          ? "Nothing kept yet. The three dots on a message keep it here, for you alone."
          : "What you kept, newest first. Only you see this list; a message is let go from its three dots."}
      </p>
      <FoundList items={items} />
    </main>
  );
}
