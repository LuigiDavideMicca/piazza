import { redirect, type LoaderContext } from "borgo-framework";
import { frame } from "@/lib/server";

// a workspace's address leads to its first room: #general when there is one
export async function loader(context: LoaderContext) {
  const { view } = await frame(context);
  const live = (view.channels ?? []).filter((c) => !c.archived && c.kind !== "dm");
  const first = live.find((c) => c.slug === "general") ?? live[0];
  return redirect(first ? `/w/${view.workspace.slug}/c/${first.id}` : `/w/${view.workspace.slug}/rooms`);
}

export default function WorkspaceDoor() {
  return null;
}
