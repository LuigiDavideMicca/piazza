import type { Head, HeadContext, LoaderContext } from "borgo-framework";
import type { Instance } from "@/.borgo/api-types";
import { SiteFooter, SiteHeader, TOWNSFOLK } from "@/components/Site";
import { Sky, Skyline } from "@/components/Skyline";
import { AUTHOR, AUTHOR_URL, BORGO, REPO, SPONSOR_URL } from "@/lib/links";
import { localeOf } from "@/lib/head";
import { SPOKEN } from "@/lib/i18n";
import { instanceOf } from "@/lib/server";

// the landing page: rendered once and shared, with no javascript of the
// app's. What it says depends on who runs this instance - whether accounts
// are open, whether it is a public one - so it asks the api, and the copy
// everyone shares is dropped when the first account lands.
export const revalidate = 600;
export const tags = ["stats"];
export const hydrate = false;
// a cached page: one copy for each language piazza speaks, so the header,
// the footer and the document's language are the reader's. The text of the
// page itself is written in English only, and says so where it starts
export const languages = SPOKEN;

const TITLE = "piazza — where the village talks";
const PITCH = "Open-source workspace chat you host yourself: rooms, private rooms, direct messages, files, search and presence. One command to run, no seat pricing.";

// a card for wherever the link is pasted. The picture needs an absolute
// address, so it is there only where PUBLIC_URL says what this server's is
export const head = ({ instance }: { instance: Instance }, context: HeadContext): Head => ({
  title: TITLE,
  lang: localeOf(context),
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
});

export async function loader(context: LoaderContext) {
  return { instance: await instanceOf(context) };
}

const PLAQUES = [
  ["Rooms, and rooms with a door", "Public rooms anyone in the workspace walks into, private ones only an admin opens, and conversations face to face."],
  ["Four keys to the square", "Owners, admins, members and guests, per workspace. A guest sees the rooms they were let into, and the people in them, and nothing else."],
  ["A window lit for everyone here", "Every person is a house on the horizon. Their window is lit while they are in the square, and the bell swings when something is said elsewhere."],
  ["It keeps up with you", "Messages, edits, reactions and who is typing arrive as they happen. A tab that slept asks for what it missed when it wakes."],
  ["Files, pictures, gifs", "Paste, drop or pick up to ten files on a message. A file is as private as the room it was sent in, and it never leaves your server."],
  ["Find what was said", "Search reads exactly the rooms you may read. Mention somebody by name and their room tells them. Mute the rooms that can wait."],
  ["Yours to leave", "Export a workspace or your own words as one file, delete your account whenever you like. No lock, no form to fill in, nobody to ask."],
  ["Yours to host", "One Go binary, one Bun server, one Postgres. No seat pricing, no telemetry, and nothing leaves the building."],
  ["In your pocket", "It fits a phone and installs to its home screen like an app, with nothing to download from a store."],
];

function megabytes(mb: number) {
  return mb >= 1024 ? `${(mb / 1024).toFixed(mb % 1024 === 0 ? 0 : 1)} GB` : `${mb} MB`;
}

export default function Landing({ instance }: { instance: Instance }) {
  // an empty instance takes its first account whatever SIGNUPS says: that
  // account is whoever just installed it
  const open = instance.signups === "open" || instance.empty;
  const limits = [
    instance.maxWorkspaces > 0 && `${instance.maxWorkspaces} workspace${instance.maxWorkspaces === 1 ? "" : "s"} per account`,
    instance.maxMembers > 0 && `${instance.maxMembers} people in each`,
    instance.maxStorageMb > 0 && `${megabytes(instance.maxStorageMb)} of files in each`,
    `files up to ${megabytes(instance.maxUploadMb)}`,
  ].filter(Boolean);
  const write = instance.operatorEmail ? `mailto:${instance.operatorEmail}?subject=piazza` : AUTHOR_URL;

  return (
    // written in English only, and says so: the footer says its own
    <div className="landing" lang="en">
      <section className="hero">
        <Sky />
        <SiteHeader>
          <a href="/about" className="wide-only">
            About
          </a>
          <a href="#host" className="wide-only">
            Self-host
          </a>
          <a href="/login">Log in</a>
          {open && (
            <a href="/signup" className="button small">
              {instance.empty ? "Create the first account" : "Open a workspace"}
            </a>
          )}
        </SiteHeader>
        <div className="hero-words">
          <p className="eyebrow">workspace chat · open source · self-hosted</p>
          <h1>
            Where the village <em>talks</em>.
          </h1>
          <p className="lead">
            piazza is the square in the middle of your team: rooms to gather in, doors to close, and a horizon that shows who is
            around at this hour.
          </p>
          <div className="cta">
            {open ? (
              <a className="button" href="/signup">
                {instance.empty ? "Create the first account" : "Open a workspace"}
              </a>
            ) : (
              <a className="button" href="/login">
                Log in
              </a>
            )}
            <a className="button quiet-button" href="#host">
              Host it yourself
            </a>
          </div>
          {!open && (
            <p className="hero-note">
              {instance.signups === "invite" ? "Accounts on this server start from an invite link." : "This server is not taking new accounts."}
            </p>
          )}
        </div>
        <Skyline people={TOWNSFOLK} />
      </section>

      <section className="plaques">
        {PLAQUES.map(([title, body]) => (
          <article key={title} className="plaque">
            <h2>{title}</h2>
            <p>{body}</p>
          </article>
        ))}
      </section>

      <section className="hours">
        <h2>The square keeps your hour</h2>
        <p>Open it at dawn and the sky is pink. Open it at midnight and the lamps are on. Nothing to configure: it reads the clock on your wall.</p>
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
          <p className="eyebrow">on your own hardware</p>
          <h2>Host it yourself, for free</h2>
          <p>
            A machine with Docker is all it takes. One command downloads piazza, writes its secrets and starts it with a database and
            backups you own.
          </p>
          <pre className="command">
            <code>curl -fsSL https://raw.githubusercontent.com/LuigiDavideMicca/piazza/main/deploy/install.sh | sh</code>
          </pre>
          <p className="quiet">
            Free software under the AGPL-3.0: read it, run it, change it. Close signups, cap what a workspace may keep, send mail
            through your own relay - every switch is an environment variable.
          </p>
          <div className="cta">
            <a className="button small" href={REPO}>
              The source on GitHub
            </a>
            <a className="button small quiet-button" href={`${REPO}/blob/main/docs/self-hosting.md`}>
              The self-hosting guide
            </a>
          </div>
        </article>

        {instance.hosted ? (
          <article className="way">
            <p className="eyebrow">or use this one</p>
            <h2>A square already standing</h2>
            <p>
              This instance is run by {instance.operatorName || "its operator"} and is open to anyone: create an account and your
              workspace is ready before the coffee is.
            </p>
            <ul className="ticks">
              {limits.map((limit) => (
                <li key={String(limit)}>{limit}</li>
              ))}
              <li>your data exported or deleted whenever you ask</li>
            </ul>
            <p className="quiet">
              Need more room, your own address, or a piazza installed and looked after for your team?{" "}
              <a href={write}>Write to {instance.operatorName || "us"}</a>.
            </p>
            {open && (
              <div className="cta">
                <a className="button small" href="/signup">
                  Open a workspace
                </a>
              </div>
            )}
          </article>
        ) : (
          <article className="way">
            <p className="eyebrow">rather not run a server?</p>
            <h2>Have it run for you</h2>
            <p>
              piazza is made by {AUTHOR}. If you want one installed, kept up to date and backed up for your team, or changed to fit
              how you work, that is something to write about.
            </p>
            <div className="cta">
              <a className="button small quiet-button" href={AUTHOR_URL}>
                Write to {AUTHOR}
              </a>
            </div>
          </article>
        )}
      </section>

      <section className="made">
        <h2>
          Built on <a href={BORGO}>borgo</a>
        </h2>
        <p>
          piazza is written with borgo, a framework where the pages are React, the server is Go, and the types cross between them on
          their own. Every room, permission and realtime event in this app is ordinary borgo code you can read: it is the largest
          example of what the framework is for.
        </p>
        <div className="cta">
          <a className="button small quiet-button" href={BORGO}>
            See borgo
          </a>
          <a className="button small quiet-button" href={AUTHOR_URL}>
            Who makes it
          </a>
        </div>
      </section>

      <section className="made">
        <h2>Keep the lamps lit</h2>
        <p>
          piazza is free and stays free: no paid tier in the code, no tracking to sell. If it is useful to you or your team, a
          small donation is what pays for the time to keep it maintained.
        </p>
        <div className="cta">
          <a className="button small" href={SPONSOR_URL}>
            Support piazza
          </a>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
