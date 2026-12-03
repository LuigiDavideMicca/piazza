import { SiteHeader, TOWNSFOLK } from "@/components/Site";
import { Sky, Skyline } from "@/components/Skyline";

// the landing page: no loader, no javascript of the app's, baked to a file by
// `borgo export`. The static leg of the three rendering modes.
export const prerender = true;
export const hydrate = false;

export const head = {
  title: "piazza — where the village talks",
  meta: [
    { name: "description", content: "Workspace chat you host yourself: rooms, private rooms, direct messages, presence and search, on your own hardware." },
  ],
};

const PLAQUES = [
  ["Rooms, and rooms with a door", "Public rooms anyone in the workspace walks into, private ones only an admin opens, and conversations face to face."],
  ["Four keys to the square", "Owners, admins, members and guests, per workspace. A guest sees the rooms they were let into, and the people in them, and nothing else."],
  ["A window lit for everyone here", "Every person is a house on the horizon. Their window is lit while they are in the square, and the bell swings when something is said elsewhere."],
  ["It keeps up with you", "Messages, edits, reactions and who is typing arrive as they happen. A tab that slept asks for what it missed when it wakes."],
  ["Find what was said", "Search reads exactly the rooms you may read. Mention somebody by name and their room tells them."],
  ["Yours to host", "One Go binary, one Bun server, one Postgres. No seat pricing, and nothing leaves the building."],
];

export default function Landing() {
  return (
    <div className="landing">
      <section className="hero">
        <Sky />
        <SiteHeader />
        <div className="hero-words">
          <p className="eyebrow">workspace chat, self-hosted</p>
          <h1>
            Where the village <em>talks</em>.
          </h1>
          <p className="lead">
            piazza is the square in the middle of your team: rooms to gather in, doors to close, and a horizon that shows who is
            around at this hour.
          </p>
          <div className="cta">
            <a className="button" href="/signup">
              Open a workspace
            </a>
            <a className="button quiet-button" href="/login">
              I already have one
            </a>
          </div>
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

      <footer className="site-foot">
        built on <a href="https://github.com/LuigiDavideMicca/borgo">borgo</a>, and used to find out where borgo hurts ·{" "}
        <a href="/about">about</a>
      </footer>
    </div>
  );
}
