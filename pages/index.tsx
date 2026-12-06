import type { Head, HeadContext, LoaderContext } from "borgo-framework";
import type { Instance } from "@/.borgo/api-types";
import { SiteFooter, SiteHeader, TOWNSFOLK } from "@/components/Site";
import { Sky, Skyline } from "@/components/Skyline";
import { AUTHOR, AUTHOR_URL, BORGO, REPO, SPONSOR_URL } from "@/lib/links";
import { localeOf } from "@/lib/head";
import { SPOKEN, parts, translator, useT } from "@/lib/i18n";
import { instanceOf } from "@/lib/server";

// the landing page: rendered once and shared, with no javascript of the
// app's. What it says depends on who runs this instance - whether accounts
// are open, whether it is a public one - so it asks the api, and the copy
// everyone shares is dropped when the first account lands.
export const revalidate = 600;
export const tags = ["stats"];
export const hydrate = false;
// a cached page: one copy for each language piazza speaks, so the header,
// the footer, the document's language and the text of the page itself are
// the reader's. A sentence a language has not translated yet is in English
export const languages = SPOKEN;

// a card for wherever the link is pasted. The picture needs an absolute
// address, so it is there only where PUBLIC_URL says what this server's is
export const head = ({ instance }: { instance: Instance }, context: HeadContext): Head => {
  const lang = localeOf(context);
  const t = translator(lang);
  const TITLE = t("piazza — where the village talks");
  const PITCH = t("Open-source workspace chat you host yourself: rooms, private rooms, direct messages, files, search and presence. One command to run, no seat pricing.");
  return {
    title: TITLE,
    lang,
    meta: [
      { name: "description", content: PITCH },
      { name: "author", content: AUTHOR },
      { name: "keywords", content: "self-hosted chat, open source slack alternative, team chat, workspace chat, docker, piazza, borgo" },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "piazza" },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: PITCH },
      ...(instance.publicUrl
        ? [
            { property: "og:url", content: `${instance.publicUrl}/` },
            { property: "og:image", content: `${instance.publicUrl}/social.png` },
            { property: "og:image:width", content: "1200" },
            { property: "og:image:height", content: "630" },
            { name: "twitter:card", content: "summary_large_image" },
          ]
        : []),
    ],
  };
};

export async function loader(context: LoaderContext) {
  return { instance: await instanceOf(context) };
}

function megabytes(mb: number) {
  return mb >= 1024 ? `${(mb / 1024).toFixed(mb % 1024 === 0 ? 0 : 1)} GB` : `${mb} MB`;
}

export default function Landing({ instance }: { instance: Instance }) {
  // an empty instance takes its first account whatever SIGNUPS says: that
  // account is whoever just installed it
  const open = instance.signups === "open" || instance.empty;
  const t = useT();
  // each a title and what it means, said whole
  const plaques = [
    [t("Rooms, and rooms with a door"), t("Public rooms anyone in the workspace walks into, private ones only an admin opens, and conversations face to face.")],
    [t("Four keys to the square"), t("Owners, admins, members and guests, per workspace. A guest sees the rooms they were let into, and the people in them, and nothing else.")],
    [t("A window lit for everyone here"), t("Every person is a house on the horizon. Their window is lit while they are in the square, and the bell swings when something is said elsewhere.")],
    [t("It keeps up with you"), t("Messages, edits, reactions and who is typing arrive as they happen. A tab that slept asks for what it missed when it wakes.")],
    [t("Files, pictures, gifs"), t("Paste, drop or pick up to ten files on a message. A file is as private as the room it was sent in, and it never leaves your server.")],
    [t("Find what was said"), t("Search reads exactly the rooms you may read. Mention somebody by name and their room tells them. Mute the rooms that can wait.")],
    [t("Yours to leave"), t("Export a workspace or your own words as one file, delete your account whenever you like. No lock, no form to fill in, nobody to ask.")],
    [t("Yours to host"), t("One Go binary, one Bun server, one Postgres. No seat pricing, no telemetry, and nothing leaves the building.")],
    [t("In your pocket"), t("It fits a phone and installs to its home screen like an app, with nothing to download from a store.")],
  ];
  const limits = [
    instance.maxWorkspaces > 0 && (instance.maxWorkspaces === 1 ? t("1 workspace per account") : t("{n} workspaces per account", { n: instance.maxWorkspaces })),
    instance.maxMembers > 0 && t("{n} people in each", { n: instance.maxMembers }),
    instance.maxStorageMb > 0 && t("{size} of files in each", { size: megabytes(instance.maxStorageMb) }),
    t("files up to {size}", { size: megabytes(instance.maxUploadMb) }),
  ].filter(Boolean);
  // what the first button says, here and in the header
  const start = instance.empty ? t("Create the first account") : t("Open a workspace");
  const write = instance.operatorEmail ? `mailto:${instance.operatorEmail}?subject=piazza` : AUTHOR_URL;

  return (
    <div className="landing">
      <section className="hero">
        <Sky />
        <SiteHeader>
          <a href="/about" className="wide-only">
            {t("About")}
          </a>
          <a href="#host" className="wide-only">
            {t("Self-host")}
          </a>
          <a href="/login">{t("Log in")}</a>
          {open && (
            <a href="/signup" className="button small">
              {start}
            </a>
          )}
        </SiteHeader>
        <div className="hero-words">
          <p className="eyebrow">{t("workspace chat · open source · self-hosted")}</p>
          <h1>{parts(t("Where the village {talks}."), { talks: <em>{t("talks")}</em> })}</h1>
          <p className="lead">{t("piazza is the square in the middle of your team: rooms to gather in, doors to close, and a horizon that shows who is around at this hour.")}</p>
          <div className="cta">
            {open ? (
              <a className="button" href="/signup">
                {start}
              </a>
            ) : (
              <a className="button" href="/login">
                {t("Log in")}
              </a>
            )}
            <a className="button quiet-button" href="#host">
              {t("Host it yourself")}
            </a>
          </div>
          {!open && (
            <p className="hero-note">
              {instance.signups === "invite" ? t("Accounts on this server start from an invite link.") : t("This server is not taking new accounts.")}
            </p>
          )}
        </div>
        <Skyline people={TOWNSFOLK} />
      </section>

      <section className="plaques">
        {plaques.map(([title, body]) => (
          <article key={title} className="plaque">
            <h2>{title}</h2>
            <p>{body}</p>
          </article>
        ))}
      </section>

      <section className="hours">
        <h2>{t("The square keeps your hour")}</h2>
        <p>{t("Open it at dawn and the sky is pink. Open it at midnight and the lamps are on. Nothing to configure: it reads the clock on your wall.")}</p>
        {/* the four hours keep their Italian names in every language */}
        <ol>
          <li className="hour hour-alba">
            <span>alba</span>
          </li>
          <li className="hour hour-giorno">
            <span>giorno</span>
          </li>
          <li className="hour hour-tramonto">
            <span>tramonto</span>
          </li>
          <li className="hour hour-notte">
            <span>notte</span>
          </li>
        </ol>
      </section>

      <section className="ways" id="host">
        <article className="way">
          <p className="eyebrow">{t("on your own hardware")}</p>
          <h2>{t("Host it yourself, for free")}</h2>
          <p>{t("A machine with Docker is all it takes. One command downloads piazza, writes its secrets and starts it with a database and backups you own.")}</p>
          <pre className="command">
            <code>curl -fsSL https://raw.githubusercontent.com/LuigiDavideMicca/piazza/main/deploy/install.sh | sh</code>
          </pre>
          <p className="quiet">
            {t("Free software under the AGPL-3.0: read it, run it, change it. Close signups, cap what a workspace may keep, send mail through your own relay - every switch is an environment variable.")}
          </p>
          <div className="cta">
            <a className="button small" href={REPO}>
              {t("The source on GitHub")}
            </a>
            <a className="button small quiet-button" href={`${REPO}/blob/main/docs/self-hosting.md`}>
              {t("The self-hosting guide")}
            </a>
          </div>
        </article>

        {instance.hosted ? (
          <article className="way">
            <p className="eyebrow">{t("or use this one")}</p>
            <h2>{t("A square already standing")}</h2>
            <p>
              {t("This instance is run by {operator} and is open to anyone: create an account and your workspace is ready before the coffee is.", {
                operator: instance.operatorName || t("its operator"),
              })}
            </p>
            <ul className="ticks">
              {limits.map((limit) => (
                <li key={String(limit)}>{limit}</li>
              ))}
              <li>{t("your data exported or deleted whenever you ask")}</li>
            </ul>
            <p className="quiet">
              {parts(t("Need more room, your own address, or a piazza installed and looked after for your team? {link}."), {
                link: <a href={write}>{instance.operatorName ? t("Get in touch with {name}", { name: instance.operatorName }) : t("Write to us")}</a>,
              })}
            </p>
            {open && (
              <div className="cta">
                <a className="button small" href="/signup">
                  {t("Open a workspace")}
                </a>
              </div>
            )}
          </article>
        ) : (
          <article className="way">
            <p className="eyebrow">{t("rather not run a server?")}</p>
            <h2>{t("Have it run for you")}</h2>
            <p>
              {t("piazza is made by {author}. If you want one installed, kept up to date and backed up for your team, or changed to fit how you work, that is something to write about.", {
                author: AUTHOR,
              })}
            </p>
            <div className="cta">
              <a className="button small quiet-button" href={AUTHOR_URL}>
                {t("Get in touch with {name}", { name: AUTHOR })}
              </a>
            </div>
          </article>
        )}
      </section>

      <section className="made">
        <h2>{parts(t("Built on {borgo}"), { borgo: <a href={BORGO}>borgo</a> })}</h2>
        <p>
          {t("piazza is written with borgo, a framework where the pages are React, the server is Go, and the types cross between them on their own. Every room, permission and realtime event in this app is ordinary borgo code you can read: it is the largest example of what the framework is for.")}
        </p>
        <div className="cta">
          <a className="button small quiet-button" href={BORGO}>
            {t("See borgo")}
          </a>
          <a className="button small quiet-button" href={AUTHOR_URL}>
            {t("Who makes it")}
          </a>
        </div>
      </section>

      <section className="made">
        <h2>{t("Keep the lamps lit")}</h2>
        <p>{t("piazza is free and stays free: no paid tier in the code, no tracking to sell. If it is useful to you or your team, a small donation is what pays for the time to keep it maintained.")}</p>
        <div className="cta">
          <a className="button small" href={SPONSOR_URL}>
            {t("Support piazza")}
          </a>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
