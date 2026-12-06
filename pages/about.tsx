import type { LoaderContext } from "borgo-framework";
import type { Instance, Stats } from "@/.borgo/api-types";
import { Plaza } from "@/components/Site";
import { titled } from "@/lib/head";
import { SPOKEN, parts, useT } from "@/lib/i18n";
import { AUTHOR, AUTHOR_URL, BORGO, REPO, SPONSOR_URL } from "@/lib/links";
import { instanceOf } from "@/lib/server";

// rendered once and shared: these numbers are the same for everybody, and
// the api drops the copy when they move. The cached leg of the rendering modes.
export const revalidate = 300;
export const tags = ["stats"];

// a cached page: one copy for each language piazza speaks, so the header,
// the footer, the document's language and the text of the page itself are
// the reader's. A sentence a language has not translated yet is in English
export const languages = SPOKEN;
export const head = titled(({ t }) => t("About"), {
  more: (_props, { t }) => ({
    meta: [{ name: "description", content: t("piazza is open-source workspace chat you can host yourself, built on borgo by {author}.", { author: AUTHOR }) }],
  }),
});

export async function loader(context: LoaderContext) {
  const [stats, instance] = await Promise.all([context.api("GET /api/stats"), instanceOf(context)]);
  return { stats, instance };
}

export default function About({ stats, instance }: { stats: Stats; instance: Instance }) {
  const t = useT();
  const ledger: [string, number][] = [
    [t("workspaces"), stats.workspaces],
    [t("rooms"), stats.channels],
    [t("messages"), stats.messages],
    [t("people"), stats.people],
  ];
  // the two pages the paragraph about who runs this place always points to
  const pages = { privacy: <a href="/privacy">{t("privacy")}</a>, terms: <a href="/terms">{t("terms")}</a> };
  return (
    <Plaza wide>
      <h1>{t("About")}</h1>
      <p className="lead">{t("piazza is workspace chat you can host yourself: rooms, private rooms, conversations face to face, files, search, and a horizon that shows who is around.")}</p>
      <h2>{t("This square")}</h2>
      <dl className="ledger">
        {ledger.map(([label, value]) => (
          <div key={label}>
            <dd>{value}</dd>
            <dt>{label}</dt>
          </div>
        ))}
      </dl>
      <p>
        {!instance.operatorName
          ? parts(t("Whoever runs this instance decides who may join it and what it keeps. What it does with what you write is on the {privacy} page, and what it asks of you on the {terms}."), pages)
          : instance.operatorEmail
            ? parts(t("This instance is run by {operator}, who answers at {email}. What it does with what you write is on the {privacy} page, and what it asks of you on the {terms}."), {
                ...pages,
                operator: <strong>{instance.operatorName}</strong>,
                email: <a href={`mailto:${instance.operatorEmail}`}>{instance.operatorEmail}</a>,
              })
            : parts(t("This instance is run by {operator}. What it does with what you write is on the {privacy} page, and what it asks of you on the {terms}."), {
                ...pages,
                operator: <strong>{instance.operatorName}</strong>,
              })}
      </p>

      <h2>{t("The software")}</h2>
      <p>
        {parts(t("piazza is free software under the AGPL-3.0, made by {author}. The {source} is public, and {guide} takes one command and a machine with Docker."), {
          author: <a href={AUTHOR_URL}>{AUTHOR}</a>,
          source: <a href={REPO}>{t("source")}</a>,
          guide: <a href={`${REPO}/blob/main/docs/self-hosting.md`}>{t("running your own")}</a>,
        })}
      </p>
      <p>
        {parts(
          t(
            "It is built on {borgo}, a framework with React pages and a Go server, and it is also borgo's stress test: the app exists to find out what breaks, and what is missing, when something real is built on it. What it found is written down in {friction}.",
          ),
          { borgo: <a href={BORGO}>borgo</a>, friction: <a href={`${REPO}/blob/main/FRICTION.md`}>FRICTION.md</a> },
        )}
      </p>
      <p>{parts(t("It is free, and it is one person's work. If it is useful to you, you can {link}."), { link: <a href={SPONSOR_URL}>{t("support it")}</a> })}</p>
      <p className="quiet">piazza {instance.version}</p>
    </Plaza>
  );
}
