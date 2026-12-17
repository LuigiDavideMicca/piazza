import { useEffect } from "react";
import { redirect, type LoaderContext } from "borgo-framework";
import type { Workspace } from "@/.borgo/api-types";
import { Plaza } from "@/components/Site";
import { titled } from "@/lib/head";
import { useT } from "@/lib/i18n";
import { publicOrigin } from "@/lib/origin";
import { LAST_WORKSPACE } from "@/lib/launch";
import { GOES, lastWorkspace, opening } from "@/lib/protocol";

// Where the installed app on a desk is opened from outside a page
// (docs/desktop.md): a web+piazza link (?link=, the manifest's
// protocol_handlers) or a shortcut on the app's icon (?go=). It goes on
// at once, on this server only (lib/protocol.ts); a link that names another
// server is shown as one, for its reader to follow or not.
export const head = titled<{ elsewhere?: string }>(({ t }, props) => (props.elsewhere ? t("A link to another piazza") : t("Your workspaces")));

const PUBLIC_PLACES = /^\/invite\//;

export async function loader({ request, session, api }: LoaderContext) {
  const url = new URL(request.url);
  const signIn = (to: string) => redirect(`/login?next=${encodeURIComponent(to)}`);

  const go = url.searchParams.get("go");
  if (go !== null) {
    const where = GOES[go];
    if (!session) return signIn(url.pathname + url.search);
    if (!where) return redirect("/app");
    const { workspaces } = await api("GET /api/workspaces");
    const list = workspaces ?? [];
    if (list.length === 0) return redirect("/app");
    if (list.length === 1) return redirect(`/w/${list[0].slug}/${where}`);
    // which of them was opened last is this browser's to say: the page asks it
    return { go: where, workspaces: list };
  }

  const own = publicOrigin(process.env.PUBLIC_URL);
  const here = [url.host, ...(own ? [new URL(own).host] : [])];
  const out = opening(url.searchParams.get("link"), here);
  if ("to" in out) {
    if (!session && !PUBLIC_PLACES.test(out.to)) return signIn(out.to);
    return redirect(out.to);
  }
  return { elsewhere: out.elsewhere };
}

type Props = { elsewhere?: string; go?: string; workspaces?: Workspace[] };

export default function Open({ elsewhere, go, workspaces }: Props) {
  const t = useT();
  useEffect(() => {
    if (!go || !workspaces) return;
    let remembered: string | null = null;
    try {
      remembered = localStorage.getItem(LAST_WORKSPACE);
    } catch {}
    const slug = lastWorkspace(remembered, workspaces.map((w) => w.slug));
    location.replace(slug ? `/w/${slug}/${go}` : "/app");
  }, [go]);
  if (!elsewhere) {
    // a moment, while the page reads which workspace was opened last; or the
    // list, where nothing runs
    return (
      <Plaza>
        <h1>{t("Your workspaces")}</h1>
        <ul className="stack">
          {(workspaces ?? []).map((w) => (
            <li key={w.slug}>
              <a href={`/w/${w.slug}/${go}`}>{w.name}</a>
            </li>
          ))}
        </ul>
      </Plaza>
    );
  }
  const host = new URL(elsewhere).host;
  return (
    <Plaza>
      <p className="eyebrow">web+piazza</p>
      <h1>{t("A link to another piazza")}</h1>
      <p className="lead">{t("This link opens a place on {host}, which is not this server. Open it there only if you know who runs it.", { host })}</p>
      <div className="cta">
        <a className="button" href={elsewhere} rel="noopener noreferrer">
          {t("Open it on {host}", { host })}
        </a>
        <a className="button quiet-button" href="/app">
          {t("Back to your workspaces")}
        </a>
      </div>
    </Plaza>
  );
}
