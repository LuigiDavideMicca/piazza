import type { LayoutProps, LoaderContext } from "borgo-framework";
import { FrameProvider, Shell } from "@/components/Shell";
import { frame } from "@/lib/server";

const PLACES = ["rooms", "people", "search", "settings", "inbox", "threads", "saved", "later", "files", "statistics", "reports", "tokens"] as const;

// The frame of a workspace: the rooms, the people, who is here. Loaded here
// and not by each page, so going from a room to the people list re-renders
// the frame and does not unmount it - its sockets stay open, presence does
// not restart, the sidebar keeps its place.
export async function loader(context: LoaderContext) {
  const { view, me } = await frame(context);
  const last = new URL(context.request.url).pathname.split("/").filter(Boolean).pop();
  const place = PLACES.find((p) => p === last);
  return { view, me, active: context.params.channel ? Number(context.params.channel) : place };
}

export default function WorkspaceFrame({ children, view, me, active }: LayoutProps<typeof loader>) {
  return (
    <FrameProvider value={{ view, me }}>
      <Shell view={view} me={me} active={active}>
        {children}
      </Shell>
    </FrameProvider>
  );
}
