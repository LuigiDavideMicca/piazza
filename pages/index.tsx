import { Image, type Head, type HeadContext, type LoaderContext } from "borgo-framework";
import type { CSSProperties, ReactNode } from "react";
import type { Instance } from "@/.borgo/api-types";
import { Icon, SkipLink, Tile } from "@/components/bits";
import { SiteFooter, SiteHeader, TOWNSFOLK } from "@/components/Site";
import { Sky, Skyline } from "@/components/Skyline";
import { landingCard } from "@/lib/card";
import { publicOrigin } from "@/lib/origin";
import { AUTHOR, AUTHOR_URL, BORGO, REPO, SPONSOR_URL } from "@/lib/links";
import { localeOf } from "@/lib/head";
import { SPOKEN, parts, translator, useT } from "@/lib/i18n";
import { instanceOf } from "@/lib/server";
import room from "@/images/screens/room.png";
import roomNight from "@/images/screens/room-night.png";
import thread from "@/images/screens/thread.png";
import search from "@/images/screens/search.png";
import phone from "@/images/screens/phone.png";
import account from "@/images/screens/account.png";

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

// the picture a pasted link shows, drawn by this server at /og.png (lib/card.tsx).
// Only where PUBLIC_URL says what this server's address is: nothing a request
// says makes it
export const card = landingCard(publicOrigin(process.env.PUBLIC_URL));

const INSTALL = "curl -fsSL https://raw.githubusercontent.com/LuigiDavideMicca/piazza/main/deploy/install.sh | sh";
// the same, as it is shown: on three lines, as a shell reads it. The button copies the one line
const INSTALL_LINES = INSTALL.replace(" https", " \\\n    https").replace(" | sh", " \\\n    | sh");

// the eleven languages, each in its own words: nothing to translate
const TONGUES = ["English", "Deutsch", "Français", "Italiano", "Español", "Português", "Русский", "中文", "日本語", "한국어", "Afrikaans"];

export const head = ({ instance }: { instance: Instance }, context: HeadContext): Head => {
  const lang = localeOf(context);
  const t = translator(lang);
  const TITLE = t("piazza — where the village talks");
  const PITCH = t("Open-source team chat you host yourself: rooms, threads, calls, files and search, with passkeys and your company's sign-in for free. One command to run, no seat pricing, no tracking.");
  // the card is borgo's when PUBLIC_URL is an origin; an address with a path
  // keeps the picture that ships in public/
  const drawn = publicOrigin(instance.publicUrl) !== null;
  return {
    title: TITLE,
    lang,
    meta: [
      { name: "description", content: PITCH },
      { name: "author", content: AUTHOR },
      { name: "keywords", content: "self-hosted chat, open source slack alternative, team chat, workspace chat, passkeys, ldap, saml, scim, docker, piazza, borgo" },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "piazza" },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: PITCH },
      ...(instance.publicUrl ? [{ property: "og:url", content: `${instance.publicUrl}/` }] : []),
      ...(instance.publicUrl && !drawn
        ? [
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

// a screenshot in a window of its own
function Window({ children, address, className = "" }: { children: ReactNode; address?: string; className?: string }) {
  return (
    <figure className={`window ${className}`}>
      <span className="window-bar" aria-hidden="true">
        <i />
        <i />
        <i />
        {address && <b>{address}</b>}
      </span>
      {children}
    </figure>
  );
}

function Section({ id, eyebrow, title, sub, children, className = "" }: { id: string; eyebrow: string; title: ReactNode; sub?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`band ${className}`} aria-labelledby={`${id}-h`} id={id}>
      <div className="wrap">
        <p className="eyebrow" data-reveal>
          {eyebrow}
        </p>
        <h2 id={`${id}-h`} data-reveal>
          {title}
        </h2>
        {sub && (
          <p className="sub" data-reveal>
            {sub}
          </p>
        )}
        {children}
      </div>
    </section>
  );
}


// ---- what is new, drawn in the page's own colours: small pictures of the
// app made of the same paper, ink and tiles, so that they follow the
// visitor's theme and the hour and weigh nothing. Each is decoration: the
// words beside it say what it shows

function Faces({ ids }: { ids: Array<[number, string]> }) {
  return (
    <span className="mock-faces">
      {ids.map(([id, name]) => (
        <Tile key={id} id={id} name={name} size="sm" />
      ))}
    </span>
  );
}

function PasskeyMock() {
  const t = useT();
  return (
    <div className="mock mock-passkey" aria-hidden="true">
      <span className="mock-field">ada@studio-verde.it</span>
      <span className="mock-button">
        <Icon name="lock" size={15} />
        {t("Sign in with a passkey")}
      </span>
      <span className="mock-file">
        <Icon name="file" size={15} />
        <b>preventivo-2027.pdf</b>
        <i className="mock-seal">AES-256-GCM</i>
      </span>
    </div>
  );
}

function DirectoryMock() {
  return (
    <div className="mock mock-chips" aria-hidden="true">
      {["LDAP", "Active Directory", "SAML 2.0", "OpenID Connect", "SCIM 2.0", "Entra ID", "Okta", "Keycloak", "Authentik"].map((name) => (
        <span key={name}>{name}</span>
      ))}
    </div>
  );
}

function MoveInMock() {
  return (
    <div className="mock mock-move" aria-hidden="true">
      <span className="mock-sources">
        <span>Slack</span>
        <span>Mattermost</span>
        <span>Discord</span>
      </span>
      <span className="mock-arrow">
        <Icon name="arrow" size={20} />
      </span>
      <span className="mock-dest">
        <img src="/logo.svg" alt="" width={34} height={34} />
        <span>
          <b># general</b> 12 480 <Icon name="check" size={14} />
        </span>
        <span>
          <b># design</b> 3 112 <Icon name="check" size={14} />
        </span>
      </span>
    </div>
  );
}

function RolesMock() {
  const t = useT();
  const people: Array<[number, string, string[]]> = [
    [3, "Ada Rossi", [t("Admin")]],
    [6, "Bruno Neri", ["HR", "Support"]],
    [9, "Chiara Galli", [t("Moderators") + " · # help"]],
  ];
  return (
    <ul className="mock mock-roles" aria-hidden="true">
      {people.map(([id, name, roles]) => (
        <li key={id}>
          <Tile id={id} name={name} size="sm" />
          <b>{name}</b>
          {roles.map((role) => (
            <span key={role} className="mock-pill">
              {role}
            </span>
          ))}
        </li>
      ))}
    </ul>
  );
}

function LinksMock() {
  return (
    <div className="mock mock-links" aria-hidden="true">
      <span className="mock-room">
        <span className="hashmark">#</span> launch
      </span>
      <span className="mock-bar">
        {[
          ["Board", "board.example"],
          ["Specs", "docs.example"],
          ["Handbook", "wiki.example"],
        ].map(([name, host]) => (
          <span key={name}>
            <Icon name="link" size={13} />
            {name}
            <i>{host}</i>
          </span>
        ))}
      </span>
    </div>
  );
}

function ThemesMock() {
  return (
    <div className="mock mock-themes" aria-hidden="true">
      <span className="swatch swatch-hour">
        <i className="mini-moon" />
        <i className="mini-sun" />
      </span>
      <span className="swatch swatch-light">
        <Icon name="sun" size={18} />
      </span>
      <span className="swatch swatch-dark">
        <i className="mini-moon" />
      </span>
      <span className="swatch swatch-compact">
        <i />
        <i />
        <i />
        <i />
      </span>
    </div>
  );
}

function CallMock() {
  return (
    <div className="mock mock-call" aria-hidden="true">
      <span className="mock-screen">
        <i />
        <i />
        <i />
        <i />
      </span>
      <span className="mock-people">
        <Faces
          ids={[
            [2, "Ada Rossi"],
            [5, "Bruno Neri"],
            [7, "Chiara Galli"],
          ]}
        />
      </span>
      <span className="mock-controls">
        <Icon name="mic" size={15} />
        <Icon name="video" size={15} />
        <Icon name="screen" size={15} />
        <b>
          <Icon name="hangup" size={15} />
        </b>
      </span>
    </div>
  );
}

function VoiceMock() {
  // the shape of something said, as the app draws it from how loud it was
  const shape = [3, 6, 9, 5, 11, 14, 8, 12, 16, 10, 7, 13, 9, 5, 8, 12, 6, 4, 9, 11, 7, 5, 3, 6];
  return (
    <div className="mock mock-voice" aria-hidden="true">
      <Tile id={4} name="Dario Fo" size="sm" />
      <span className="mock-play">
        <Icon name="play" size={14} />
      </span>
      <span className="mock-wave">
        {shape.map((h, i) => (
          <i key={i} style={{ height: `${h * 6}%` } as CSSProperties} />
        ))}
      </span>
      <b>0:14</b>
    </div>
  );
}

// the app on a desk: a window of its own, its title bar under the sky,
// and its icon with the number of what waits
function DeskMock() {
  return (
    <div className="desk" aria-hidden="true">
      <div className="desk-window">
        <div className="desk-bar">
          <img src="/logo.svg" alt="" width={16} height={16} />
          <span className="desk-buttons">
            <i />
            <i />
            <i />
          </span>
        </div>
        <div className="desk-body">
          <span className="desk-side">
            <b># general</b>
            <span># design</span>
            <span className="desk-unread"># launch</span>
            <span>Bruno Neri</span>
          </span>
          <span className="desk-talk">
            {[
              [2, "Ada Rossi", 78],
              [5, "Bruno Neri", 54],
              [7, "Chiara Galli", 66],
            ].map(([id, name, width]) => (
              <span key={id} className="desk-line">
                <Tile id={Number(id)} name={String(name)} size="sm" />
                <i style={{ width: `${width}%` } as CSSProperties} />
              </span>
            ))}
          </span>
        </div>
      </div>
      <div className="desk-dock">
        <i />
        <span className="desk-icon">
          <img src="/logo.svg" alt="" width={30} height={30} />
          <b>3</b>
        </span>
        <i />
        <i />
      </div>
    </div>
  );
}
export default function Landing({ instance }: { instance: Instance }) {
  // an empty instance takes its first account whatever SIGNUPS says: that
  // account is whoever just installed it
  const open = instance.signups === "open" || instance.empty;
  // DEMO=on: a workspace anybody may walk into, with no account (api/demo.go)
  const demo = instance.demo === true;
  const t = useT();
  const host = publicOrigin(instance.publicUrl) ? new URL(instance.publicUrl).host : "piazza";

  // what is new since 0.6, each with a small picture of it
  const fresh: Array<[string, string, string, ReactNode]> = [
    ["passkeys", t("Passkeys, and files sealed"), t("Sign in with a fingerprint, a face or a security key. Every file is sealed where it is kept, under a key the disk does not hold."), <PasskeyMock />],
    ["directory", t("Your company's sign-in, free"), t("LDAP and Active Directory, SAML 2.0, OpenID Connect and SCIM, in every build and for any number of people. There is no enterprise edition."), <DirectoryMock />],
    ["roles", t("Roles of your own, and moderators"), t("Name a role - HR, Support lead - and choose what it may do. Give a room moderators, who keep it in order and do nothing more."), <RolesMock />],
    ["move-in", t("Move in, history and all"), t("Bring a workspace over from Slack, Mattermost or Discord: rooms, threads, reactions, pins, files and emoji, and a report of anything left behind."), <MoveInMock />],
    ["themes", t("Dark at night, or as you like"), t("Dark at night and light by day, as always, or light, dark or as your system says. Roomy or compact, and more contrast when you need it."), <ThemesMock />],
    ["voice", t("Voice messages"), t("When typing is too slow: up to five minutes, played in the room with its length and its waveform."), <VoiceMock />],
    ["calls", t("Calls, with a shared screen"), t("Voice, camera and screen, in a room or face to face, encrypted from one browser to the other. The server introduces the browsers to each other and hears nothing."), <CallMock />],
    ["links", t("Links at the top of a room"), t("The few addresses a room needs at hand, in a bar under its name, each showing the domain it really goes to."), <LinksMock />],
  ];

  // each a title and what it means, said whole
  const features: Array<[string, string, string]> = [
    ["hash", t("Rooms, and rooms with a door"), t("Public rooms anyone in the workspace walks into, private ones only an admin opens, and conversations face to face.")],
    ["clip", t("Files, pictures, gifs"), t("Paste, drop or pick up to ten files on a message. A file is as private as the room it was sent in, and it never leaves your server.")],
    ["bell", t("It keeps up with you"), t("Messages, edits, reactions and who is typing arrive as they happen. A tab that slept asks for what it missed when it wakes.")],
    ["clock", t("Later, and reminders"), t("A message sent at the hour you choose, a reminder of one, and questions with up to ten choices.")],
    ["link", t("Bots, webhooks and Slack"), t("Tokens for scripts, webhooks in and out, and a whole workspace brought over from Slack's export, threads and reactions included.")],
    ["download", t("Yours to leave"), t("Export a workspace or your own words as one file, delete your account whenever you like. No lock, no form to fill in, nobody to ask.")],
  ];

  const promises: Array<[string, string, string]> = [
    ["shield", t("No telemetry, no third parties"), t("No tracking and no analytics, and no font or script from anyone else's server. The cards under links and the gifs are fetched by your server, never by a reader's browser.")],
    ["video", t("Calls the server cannot hear"), t("Sound, picture and screen go from one browser to the other, encrypted between them. No relay is contacted unless you name one of your own.")],
    ["lock", t("A second step, or your own sign-in"), t("Codes from any authenticator app or a passkey, asked of everyone or of the admins only, and sign-in through your identity provider over OpenID Connect, SAML or LDAP.")],
    ["archive", t("Secrets sealed in the database"), t("What piazza must read back - second-step keys, webhook signatures, push keys - is sealed with AES-256-GCM under a key the database does not hold. A dump alone opens none of it.")],
    ["people", t("A security log that keeps little"), t("Sign-ins, keys and changes to the doors, each with its network cut to a /24 and the browser's family. Never a password, a token or a message.")],
  ];

  // what piazza does not do yet, said before anybody moves in
  const notYet = [
    t("Messages are not encrypted end to end, and their words are not sealed at rest: files are sealed, but the words live in the database, where search reads them."),
    t("One server: no high availability yet, and no published figures for how many people one machine carries."),
    t("No federation: two organisations cannot share a room across their two servers."),
    t("Calls hold up to twelve people, with no recording and nobody from outside the workspace."),
    t("No app in a store: it installs from the browser, on a phone and on a desk. The phone is tested in the engine an iPhone runs, not yet on a real iPhone."),
    t("Made by one person, with a short public history and no outside security audit yet."),
  ];

  const limits = [
    instance.maxWorkspaces > 0 && (instance.maxWorkspaces === 1 ? t("1 workspace per account") : t("{n} workspaces per account", { n: instance.maxWorkspaces })),
    instance.maxMembers > 0 && t("{n} people in each", { n: instance.maxMembers }),
    instance.maxStorageMb > 0 && t("{size} of files in each", { size: megabytes(instance.maxStorageMb) }),
    t("files up to {size}", { size: megabytes(instance.maxUploadMb) }),
  ].filter(Boolean);
  // what the button to an account says, here and in the header
  const start = instance.empty ? t("Create the first account") : t("Open a workspace");
  const write = instance.operatorEmail ? `mailto:${instance.operatorEmail}?subject=piazza` : AUTHOR_URL;
  // the first thing to do here: walk into the demo where there is one, or
  // take piazza home
  const first = demo ? (
    <a className="button" href="/demo">
      {t("Try the demo")}
      <Icon name="arrow" size={17} />
    </a>
  ) : (
    <a className="button" href="#host">
      {t("Host it yourself")}
      <Icon name="arrow" size={17} />
    </a>
  );
  const source = (
    <a className="button quiet-button" href={REPO}>
      <Icon name="star" size={17} />
      {t("piazza on GitHub")}
    </a>
  );

  return (
    <div className="landing">
      <SkipLink />
      {/* copies the command, and shows each section as it is reached: nothing else */}
      <script src="/landing.js" defer />
      <section className="hero">
        <Sky />
        <SiteHeader>
          <a href="#new" className="wide-only">
            {t("What is new")}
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
        <div className="hero-words" id="content" tabIndex={-1}>
          <a className="hero-new" href="#new">
            <b>{t("New")}</b>
            <span>{t("Passkeys, your company's sign-in for free, and an app for your desk")}</span>
            <Icon name="arrow" size={15} />
          </a>
          <p className="eyebrow">{t("workspace chat · open source · self-hosted")}</p>
          <h1>{parts(t("Where the village {talks}."), { talks: <em>{t("talks")}</em> })}</h1>
          <p className="lead">{t("The team chat you run yourself: rooms, threads, calls and files on one small server, with passkeys, your company's sign-in, and every word kept where you put it.")}</p>
          <div className="cta">
            {first}
            {source}
          </div>
          {demo && <p className="hero-note">{t("The demo needs no account, and is wiped every night.")}</p>}
          {open ? (
            <p className="hero-note">
              {parts(t("Or {start} on this server."), {
                start: <a href="/signup">{instance.empty ? t("create the first account") : t("open a workspace")}</a>,
              })}
            </p>
          ) : (
            <p className="hero-note">{instance.signups === "invite" ? t("Accounts on this server start from an invite link.") : t("This server is not taking new accounts.")}</p>
          )}
          <ul className="proof">
            <li>{parts(t("{n} command to install it"), { n: <b>1</b> })}</li>
            <li>{parts(t("{n} trackers, ads or outside scripts"), { n: <b>0</b> })}</li>
            <li>{parts(t("{n} languages"), { n: <b>11</b> })}</li>
            <li>{parts(t("{n} edition: every feature is free"), { n: <b>1</b> })}</li>
          </ul>
        </div>
        <div className="hero-stage">
          <Window address={host} className="hero-shot">
            <Image className="by-day" src={room} alt={t("A room in piazza: the village on the horizon, the rooms on the left, a conversation with reactions")} sizes="(min-width: 1180px) 1080px, 94vw" />
            <Image className="by-night" src={roomNight} alt={t("The same room after dark: the square keeps the visitor's hour")} sizes="(min-width: 1180px) 1080px, 94vw" />
          </Window>
          <div className="hero-town">
            <Skyline people={TOWNSFOLK} />
          </div>
        </div>
      </section>

      <Section
        id="new"
        className="fresh"
        eyebrow={t("New since 0.6")}
        title={t("Grown up, and still one small server.")}
        sub={t("What a company asks for before it moves in - its own sign-in, its old chat brought along, people who keep order - is in every build, free, for any number of people.")}
      >
        <ul className="bento">
          {fresh.map(([key, title, body, picture]) => (
            <li key={key} className={`bento-${key}`} data-reveal>
              {picture}
              <h3>{title}</h3>
              <p>{body}</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section
        id="does"
        eyebrow={t("What it does")}
        title={t("Everything a team says, in one square.")}
        sub={t("The chat a team moves into and stays in. Nothing is held back for a paid plan, because there is none.")}
      >
        <div className="showcase">
          <article className="show" data-reveal>
            <div className="show-words">
              <Icon name="reply" size={22} />
              <h3>{t("Threads that stay put")}</h3>
              <p>{t("An answer lives in the thread of what it answers. Whoever wrote in it, was named in it or follows it is told when it moves.")}</p>
            </div>
            <Window className="show-thread">
              <Image src={thread} alt={t("A thread open beside its room, with a field of its own")} sizes="(min-width: 1180px) 540px, (min-width: 820px) 46vw, 92vw" />
            </Window>
          </article>
          <article className="show" data-reveal>
            <div className="show-words">
              <Icon name="search" size={22} />
              <h3>{t("Find what was said")}</h3>
              <p>{t("Search reads exactly the rooms you may read. Mention somebody by name and their room tells them. Mute the rooms that can wait.")}</p>
            </div>
            <Window className="show-search">
              <Image src={search} alt={t("Search results, with the filters listed under the field")} sizes="(min-width: 1180px) 540px, (min-width: 820px) 46vw, 92vw" />
            </Window>
          </article>
        </div>
        <ul className="features">
          {features.map(([icon, title, body]) => (
            <li key={title} data-reveal>
              <span className="mark" aria-hidden="true">
                <Icon name={icon} size={20} />
              </span>
              <h3>{title}</h3>
              <p>{body}</p>
            </li>
          ))}
        </ul>
      </Section>

      <section className="band pocket" aria-labelledby="pocket-h" id="pocket">
        <div className="wrap split">
          <div className="devices" data-reveal>
            <DeskMock />
            <div className="phone">
              <Image src={phone} alt={t("piazza on a phone")} sizes="(min-width: 820px) 220px, 46vw" />
            </div>
          </div>
          <div>
            <p className="eyebrow" data-reveal>
              {t("On a phone, on a desk")}
            </p>
            <h2 id="pocket-h" data-reveal>
              {t("In your pocket, and on your desk.")}
            </h2>
            <p className="sub" data-reveal>
              {t("Install it from the browser, to a phone's Home Screen or to a computer's taskbar or Dock: a window of its own, notifications, and the number of what waits on its icon. Nothing to download from a store.")}
            </p>
            <ul className="ticks" data-reveal>
              <li>{t("Its own title bar, under the sky of the hour")}</li>
              <li>{t("web+piazza links open the room they name")}</li>
              <li>{t("Search, mentions and threads from its icon")}</li>
              <li>{t("On every machine at once, through Chrome's or Edge's policies")}</li>
            </ul>
            <p className="quiet" data-reveal>
              <a href={`${REPO}/blob/main/docs/desktop.md`}>{t("How to install it, on each system")}</a>
            </p>
            <p className="sub tongues-words" data-reveal>
              {t("The interface speaks eleven languages, chosen in settings or by the browser.")}
            </p>
            <ul className="tongues" data-reveal>
              {TONGUES.map((tongue) => (
                <li key={tongue}>{tongue}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="band night" aria-labelledby="safe-h" id="safe">
        <div className="night-sky" aria-hidden="true">
          <div className="stars" />
        </div>
        <div className="wrap split">
          <div>
            <p className="eyebrow" data-reveal>
              {t("Privacy and protection")}
            </p>
            <h2 id="safe-h" data-reveal>
              {t("Nothing leaves the building.")}
            </h2>
            <p className="sub" data-reveal>
              {t("piazza is written for the people whose words it keeps. What it promises is what the code does, and the code is there to read.")}
            </p>
            <ul className="promises">
              {promises.map(([icon, title, body]) => (
                <li key={title} data-reveal>
                  <span className="mark" aria-hidden="true">
                    <Icon name={icon} size={19} />
                  </span>
                  <div>
                    <h3>{title}</h3>
                    <p>{body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <div className="night-shot" data-reveal>
            <Window>
              <Image src={account} alt={t("Settings: a second step at sign-in, and the browsers signed in")} sizes="(min-width: 1180px) 520px, (min-width: 900px) 44vw, 92vw" />
            </Window>
          </div>
        </div>
      </section>

      <Section id="hours" className="hours" eyebrow="alba · giorno · tramonto · notte" title={t("The square keeps your hour")} sub={t("Open it at dawn and the sky is pink. Open it at midnight and the lamps are on. Nothing to configure: it reads the clock on your wall.")}>
        {/* the four hours keep their Italian names in every language */}
        <ol data-reveal>
          {["alba", "giorno", "tramonto", "notte"].map((hour) => (
            <li key={hour} className={`hour hour-${hour}`}>
              <i className="hour-orb" />
              <span>{hour}</span>
            </li>
          ))}
        </ol>
      </Section>

      <Section id="not-yet" className="not-yet" eyebrow={t("Said plainly")} title={t("Where piazza is not there yet")} sub={t("Better to read it here than to find it out after moving in. Every release says what it still does not do.")}>
        <ul className="limits">
          {notYet.map((line) => (
            <li key={line} data-reveal>
              {line}
            </li>
          ))}
        </ul>
        <p className="quiet" data-reveal>
          <a href={`${REPO}/blob/main/CHANGELOG.md`}>{t("Read the changelog")}</a>
        </p>
      </Section>

      <section className="band host" aria-labelledby="host-h" id="host">
        <div className="wrap">
          <p className="eyebrow" data-reveal>
            {t("on your own hardware")}
          </p>
          <h2 id="host-h" data-reveal>
            {t("Host it yourself, for free")}
          </h2>
          <p className="sub" data-reveal>
            {t("A machine with Docker is all it takes. One command downloads piazza, writes its secrets and starts it with a database and backups you own.")}
          </p>
          <div className="split host-split">
            <div className="terminal" data-reveal data-copy-root>
              <div className="terminal-bar">
                <span className="window-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                <span>{t("your server")}</span>
                <button type="button" className="copy" data-copy={INSTALL} data-copied-label={t("Copied")}>
                  <Icon name="copy" size={15} />
                  <span data-copy-label aria-live="polite">
                    {t("Copy")}
                  </span>
                </button>
              </div>
              {/* a block that scrolls sideways on a phone is reached by the keyboard (WCAG 2.1.1) */}
              <pre tabIndex={0}>
                <code>
                  <span className="prompt" aria-hidden="true">
                    ${" "}
                  </span>
                  {INSTALL_LINES}
                </code>
              </pre>
              <ol className="steps">
                <li>{t("A machine with Docker: a small virtual server is plenty.")}</li>
                <li>{t("One command: piazza, its database and a backup every night, with secrets of its own.")}</li>
                <li>{t("The first account you create is the instance's admin.")}</li>
              </ol>
              <p className="terminal-note">{parts(t("With a domain, add {setting} and it comes up on https with its certificate."), { setting: <code>PIAZZA_DOMAIN=chat.example.com</code> })}</p>
            </div>
            <div className="host-words" data-reveal>
              <h3>{t("Yours to host")}</h3>
              <p>{t("One Go binary, one Bun server, one Postgres. No seat pricing, no telemetry, and nothing leaves the building.")}</p>
              <p className="quiet">{t("Free software under the AGPL-3.0: read it, run it, change it. Close signups, cap what a workspace may keep, send mail through your own relay - every switch is an environment variable.")}</p>
              <div className="cta">
                <a className="button small" href={REPO}>
                  {t("The source on GitHub")}
                </a>
                <a className="button small quiet-button" href={`${REPO}/blob/main/docs/self-hosting.md`}>
                  {t("The self-hosting guide")}
                </a>
              </div>
            </div>
          </div>

          {instance.hosted ? (
            <article className="way" data-reveal>
              <div>
                <p className="eyebrow">{t("or use this one")}</p>
                <h3>{t("A square already standing")}</h3>
                <p>
                  {t("This instance is run by {operator} and is open to anyone: create an account and your workspace is ready before the coffee is.", {
                    operator: instance.operatorName || t("its operator"),
                  })}
                </p>
                <p className="quiet">
                  {parts(t("Need more room, your own address, or a piazza installed and looked after for your team? {link}."), {
                    link: <a href={write}>{instance.operatorName ? t("Get in touch with {name}", { name: instance.operatorName }) : t("Write to us")}</a>,
                  })}
                </p>
              </div>
              <div>
                <ul className="ticks">
                  {limits.map((limit) => (
                    <li key={String(limit)}>{limit}</li>
                  ))}
                  <li>{t("your data exported or deleted whenever you ask")}</li>
                </ul>
                {open && (
                  <div className="cta">
                    <a className="button small" href="/signup">
                      {t("Open a workspace")}
                    </a>
                  </div>
                )}
              </div>
            </article>
          ) : (
            <article className="way" data-reveal>
              <div>
                <p className="eyebrow">{t("rather not run a server?")}</p>
                <h3>{t("Have it run for you")}</h3>
              </div>
              <div>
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
              </div>
            </article>
          )}
        </div>
      </section>

      <section className="band made" aria-label={t("Who makes it")}>
        <div className="wrap split even">
          <article data-reveal>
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
          </article>
          <article data-reveal>
            <h2>{t("Keep the lamps lit")}</h2>
            <p>{t("piazza is free and stays free: no paid tier in the code, no tracking to sell. If it is useful to you or your team, a small donation is what pays for the time to keep it maintained.")}</p>
            <div className="cta">
              <a className="button small" href={SPONSOR_URL}>
                {t("Support piazza")}
              </a>
            </div>
          </article>
        </div>
      </section>

      <section className="closing" aria-labelledby="close-h">
        <img src="/logo.svg" alt="" width={84} height={84} className="crest" data-reveal />
        <h2 id="close-h" data-reveal>
          {parts(t("Open the {square}."), { square: <em>{t("square")}</em> })}
        </h2>
        <div className="cta" data-reveal>
          {first}
          {source}
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
