// the landing page: no loader, no javascript, baked to a file by `borgo
// export`. The static leg of the three-way test.
export const prerender = true;
export const hydrate = false;

export const head = {
  title: "piazza — where the village talks",
  meta: [
    { name: "description", content: "Workspace chat you host yourself: channels, DMs, realtime, and no platform bill." },
  ],
};

export default function Landing() {
  return (
    <main className="landing">
      <h1>piazza</h1>
      <p className="lead">
        Workspace chat for people who would rather own the box. Channels, private rooms, direct
        messages, presence — on your hardware, with your database.
      </p>
      <div className="cta">
        <a className="button" href="/signup">
          Open a workspace
        </a>
        <a href="/login">I already have one</a>
      </div>
      <ul className="features">
        <li>
          <strong>Four permission levels.</strong> Owners, admins, members and guests, per
          workspace — a guest sees only the rooms they were invited into.
        </li>
        <li>
          <strong>Realtime that survives a reconnect.</strong> Messages arrive while you read,
          and the tab that slept catches up.
        </li>
        <li>
          <strong>Yours to host.</strong> One Go binary, one Bun server, one Postgres. No seat
          pricing, no data leaving the building.
        </li>
      </ul>
      <p className="quiet">
        Built on <a href="https://github.com/LuigiDavideMicca/borgo">borgo</a> — and used to find
        out where borgo hurts.
      </p>
    </main>
  );
}
