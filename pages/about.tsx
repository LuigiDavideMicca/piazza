import type { LoaderContext } from "borgo-framework";
import type { Instance, Stats } from "@/.borgo/api-types";
import { Plaza } from "@/components/Site";
import { titled } from "@/lib/head";
import { SPOKEN } from "@/lib/i18n";
import { AUTHOR, AUTHOR_URL, BORGO, REPO, SPONSOR_URL } from "@/lib/links";
import { instanceOf } from "@/lib/server";

// rendered once and shared: these numbers are the same for everybody, and
// the api drops the copy when they move. The cached leg of the rendering modes.
export const revalidate = 300;
export const tags = ["stats"];

// a cached page: one copy for each language piazza speaks, so the header,
// the footer and the document's language are the reader's. The text of the
// page itself is written in English only, and says so where it starts
export const languages = SPOKEN;
export const head = titled(() => "About", {
  more: () => ({ meta: [{ name: "description", content: "piazza is open-source workspace chat you can host yourself, built on borgo by Luigi Micca." }] }),
});

export async function loader(context: LoaderContext) {
  const [stats, instance] = await Promise.all([context.api("GET /api/stats"), instanceOf(context)]);
  return { stats, instance };
}

export default function About({ stats, instance }: { stats: Stats; instance: Instance }) {
  const ledger: [string, number][] = [
    ["workspaces", stats.workspaces],
    ["rooms", stats.channels],
    ["messages", stats.messages],
    ["people", stats.people],
  ];
  return (
    <Plaza wide lang="en">
      <h1>About</h1>
      <p className="lead">
        piazza is workspace chat you can host yourself: rooms, private rooms, conversations face to face, files, search, and a
        horizon that shows who is around.
      </p>
      <h2>This square</h2>
      <dl className="ledger">
        {ledger.map(([label, value]) => (
          <div key={label}>
            <dd>{value}</dd>
            <dt>{label}</dt>
          </div>
        ))}
      </dl>
      <p>
        {instance.operatorName ? (
          <>
            This instance is run by <strong>{instance.operatorName}</strong>
            {instance.operatorEmail && (
              <>
                , who answers at <a href={`mailto:${instance.operatorEmail}`}>{instance.operatorEmail}</a>
              </>
            )}
            .{" "}
          </>
        ) : (
          "Whoever runs this instance decides who may join it and what it keeps. "
        )}
        What it does with what you write is on the <a href="/privacy">privacy</a> page, and what it asks of you on the{" "}
        <a href="/terms">terms</a>.
      </p>

      <h2>The software</h2>
      <p>
        piazza is free software under the AGPL-3.0, made by <a href={AUTHOR_URL}>{AUTHOR}</a>. The <a href={REPO}>source</a> is
        public, and <a href={`${REPO}/blob/main/docs/self-hosting.md`}>running your own</a> takes one command and a machine with
        Docker.
      </p>
      <p>
        It is built on <a href={BORGO}>borgo</a>, a framework with React pages and a Go server, and it is also borgo's stress test:
        the app exists to find out what breaks, and what is missing, when something real is built on it. What it found is written
        down in <a href={`${REPO}/blob/main/FRICTION.md`}>FRICTION.md</a>.
      </p>
      <p>
        It is free, and it is one person's work. If it is useful to you, you can <a href={SPONSOR_URL}>support it</a>.
      </p>
      <p className="quiet">piazza {instance.version}</p>
    </Plaza>
  );
}
