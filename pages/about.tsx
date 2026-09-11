import type { LoaderContext } from "borgo-framework";
import type { Stats } from "@/.borgo/api-types";

// rendered once and shared: these numbers are the same for everybody, and
// the api drops the copy when they move. The ISR leg of the three-way test.
export const revalidate = 300;
export const tags = ["stats"];

export const head = { title: "About piazza" };

export async function loader({ api }: LoaderContext) {
  const stats = await api("GET /api/stats");
  return { stats, renderedAt: new Date().toISOString() };
}

export default function About({ stats, renderedAt }: { stats: Stats; renderedAt: string }) {
  return (
    <main>
      <h1>About</h1>
      <p>
        piazza is a workspace chat app, and it is also a stress test: it exists to find out what
        breaks when someone builds something real on borgo.
      </p>
      <dl className="stats">
        <div>
          <dt>workspaces</dt>
          <dd>{stats.workspaces}</dd>
        </div>
        <div>
          <dt>channels</dt>
          <dd>{stats.channels}</dd>
        </div>
        <div>
          <dt>messages</dt>
          <dd>{stats.messages}</dd>
        </div>
        <div>
          <dt>people</dt>
          <dd>{stats.people}</dd>
        </div>
      </dl>
      <p className="quiet">
        This page is rendered once and shared with everyone for five minutes —{" "}
        <time dateTime={renderedAt}>{renderedAt}</time> is when that render happened, and it is
        the same string for every visitor until the cache drops it.
      </p>
    </main>
  );
}
