import type { HeadContext, LoaderContext } from "borgo-framework";
import type { Found } from "@/.borgo/api-types";
import { FoundList } from "@/components/FoundList";
import { workspaceName } from "@/lib/format";

export const head = (_: unknown, context: HeadContext) => ({ title: `Waiting for you · ${workspaceName(context)}` });

// where this person was named, called with a room, or answered in a
// conversation they follow, and has not read yet: one list for all rooms
export async function loader({ api, params }: LoaderContext) {
  const { items } = await api("GET /api/w/{workspace}/inbox", { params: { workspace: params.slug } });
  return { items: items ?? [] };
}

export default function Inbox({ items }: { items: Found[] }) {
  return (
    <main className="page">
      <h1>Waiting for you</h1>
      <p className="quiet">
        {items.length === 0
          ? "Nothing is waiting. Where you are named, or answered in a conversation you follow, shows here until you have read the room."
          : "Where you were named, or answered in a conversation you follow, since you last read each room. Opening a room takes its own out of this list."}
      </p>
      <FoundList items={items} />
    </main>
  );
}
