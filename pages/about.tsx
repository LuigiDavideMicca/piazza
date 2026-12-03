import type { LoaderContext } from "borgo-framework";
import type { Stats } from "@/.borgo/api-types";
import { Plaza } from "@/components/Site";

// rendered once and shared: these numbers are the same for everybody, and
// the api drops the copy when they move. The cached leg of the three modes.
export const revalidate = 300;
export const tags = ["stats"];

export const head = { title: "About · piazza" };

export async function loader({ api }: LoaderContext) {
  const stats = await api("GET /api/stats");
  return { stats, renderedAt: new Date().toISOString() };
}

export default function About({ stats, renderedAt }: { stats: Stats; renderedAt: string }) {
  const ledger: [string, number][] = [
    ["workspaces", stats.workspaces],
    ["rooms", stats.channels],
    ["messages", stats.messages],
    ["people", stats.people],
  ];
  return (
    <Plaza wide>
      <h1>About</h1>
      <p className="lead">
        piazza is a workspace chat app, and it is also a stress test: it exists to find out what breaks, and what is missing, when
        someone builds something real on <a href="https://github.com/LuigiDavideMicca/borgo">borgo</a>.
      </p>
      <dl className="ledger">
        {ledger.map(([label, value]) => (
          <div key={label}>
            <dd>{value}</dd>
            <dt>{label}</dt>
          </div>
        ))}
      </dl>
      <p className="quiet">
        This page is rendered once and shared with everyone for five minutes, or until one of those numbers moves.{" "}
        <time dateTime={renderedAt}>{renderedAt}</time> is when that render happened, and it is the same string for every visitor
        until the cache drops it.
      </p>
    </Plaza>
  );
}
