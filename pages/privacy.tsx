import type { LoaderContext } from "borgo-framework";
import type { Instance } from "@/.borgo/api-types";
import { Plaza } from "@/components/Site";
import { titled } from "@/lib/head";
import { SPOKEN } from "@/lib/i18n";
import { REPO } from "@/lib/links";
import { instanceOf } from "@/lib/server";

// What this software does with what people give it, written from the code
// and from who the operator says they are. It describes the software as it
// ships: an operator who adds a proxy that logs, an analytics script or a
// backup somewhere else owes their people a sentence about it, and
// docs/hosting-for-others.md says where to put one.
export const revalidate = 3600;
// a cached page: one copy for each language piazza speaks, so the header,
// the footer and the document's language are the reader's. The text of the
// page itself is written in English only, and says so where it starts
export const languages = SPOKEN;
export const head = titled(() => "Privacy");

export async function loader(context: LoaderContext) {
  return { instance: await instanceOf(context) };
}

export default function Privacy({ instance }: { instance: Instance }) {
  const operator = instance.operatorName || "the person or organisation that runs this server";
  return (
    <Plaza wide lang="en">
      <article className="prose">
        <h1>Privacy</h1>
        <p className="lead">What this server keeps about you, who can read it, and how you take it away. No trackers, no ads, no analytics.</p>

        <h2>Who is responsible</h2>
        <p>
          This is an instance of piazza, free software anyone can run. The one you are looking at is run by <strong>{operator}</strong>
          {instance.operatorCountry && <> ({instance.operatorCountry})</>}, who decides what happens to the data on it and is the
          one to write to about it
          {instance.operatorEmail ? (
            <>
              : <a href={`mailto:${instance.operatorEmail}`}>{instance.operatorEmail}</a>.
            </>
          ) : (
            "."
          )}
        </p>

        <h2>What is kept</h2>
        <ul>
          <li>
            <strong>Your account</strong>: the email address, username and name you gave, and your password as a salted hash
            (PBKDF2-SHA256) from which the password cannot be read back.
          </li>
          <li>
            <strong>Your profile</strong>, if you fill it in: a picture, a status, a few words about you.
          </li>
          <li>
            <strong>What you write</strong>: messages, the files attached to them, reactions, which rooms you are in and what you
            have read in each.
          </li>
          <li>
            <strong>What a message said before it was edited</strong> is kept with it, and can be read by whoever can read the room.
          </li>
          <li>
            <strong>The browsers you are signed in with</strong>: for each, what it says it is, the address it last came from, when it signed in
            and when it was last here. You see the list in your settings and can sign any of them out.
          </li>
          <li>
            <strong>What you set for yourself</strong>: messages kept for later, reminders, words that call you, the hours you asked not to be
            rung and the place you said you are in, a second step at sign-in if you turned it on (its secret, and your recovery codes as
            hashes).
          </li>
          <li>
            <strong>A way to reach your browser when it is closed</strong>, if you turned notifications on: the address your browser's maker
            gave it, and the keys to seal what is sent there. It is forgotten when you turn them off.
          </li>
          <li>
            <strong>Who is around</strong> is held in memory while your tab is open and is never written down.
          </li>
          <li>
            <strong>Access logs</strong>: the server, and any proxy in front of it, may record requests with the address they came
            from, to keep the service running and to stop abuse.
          </li>
        </ul>

        <h2>In your browser</h2>
        <p>
          Two cookies at most, both needed for the app to work and neither used to follow you: one keeps you signed in, one protects
          forms against forgery. Neither is set while you read the public pages without being signed in: the sign-in cookie comes
          when you sign in, the other with the first page that has a form. Your browser also remembers, on your device only, the drafts you have not sent, the hour you pinned the
          square to, the emoji you used lately and whether you want notifications.
        </p>

        <h2>Who can read it</h2>
        <ul>
          <li>A message is read by the people who may read its room: every member for a public room, the people added for a private one, the two of you face to face.</li>
          <li>An owner of a workspace can export its public rooms and the private rooms they are in. Nobody can export a conversation face to face but the two people in it.</li>
          <li>Your name, username, picture, status and role are seen by the people you share a workspace with. Your email address is not shown to them.</li>
          <li>{operator} has the access to the database and its backups that running a server implies.</li>
        </ul>

        <h2>Who else is involved</h2>
        <p>Nobody, unless this server uses one of these:</p>
        <ul>
          {instance.mail && <li>A mail relay delivers the letters this server sends you: confirmations, password resets, invites. It sees your address and the letter.</li>}
          {instance.gifs && <li>Gif search is answered by GIPHY. The search goes from this server, not from your browser: GIPHY sees the words searched and not who searched them.</li>}
          {instance.sso && (
            <li>
              Signing in with {instance.sso} is answered by that provider: it tells this server who you are and your email address, and learns
              that you signed in here.
            </li>
          )}
          <li>
            If you turned notifications on, your browser's maker (Google, Mozilla, Apple, Microsoft) carries them to you when no tab is open. What
            it carries is sealed for your browser: it sees that something was sent and when, not what.
          </li>
          <li>
            A page somebody links to in a message may be read by this server, once, to show its title under the link. The site linked sees a
            request from this server, not from you or from whoever wrote the message.
          </li>
          <li>
            A workspace's admins can connect services of their own to a room. What is said in that room is then sent to the address they chose.
            Ask them which rooms.
          </li>
        </ul>

        <h2>How long</h2>
        <p>
          Until you delete it. Deleting a message removes it and its files. A file uploaded and never sent is removed after a day.
          Deleting your account removes the account, your profile, your reactions and your place in every workspace, and the
          workspaces only you were in; what you said in rooms other people still read stays there, signed "deleted user". Backups,
          where the operator keeps them, age out on the operator's schedule.
        </p>

        <h2>What you can do</h2>
        <ul>
          <li>
            <strong>Take a copy</strong>: <a href="/settings">Settings</a> → Your data downloads everything you wrote as one file.
          </li>
          <li>
            <strong>Correct it</strong>: your name, address, picture and password are yours to change in <a href="/settings">Settings</a>.
          </li>
          <li>
            <strong>Leave</strong>: delete your account from the same page, without asking anybody.
          </li>
          <li>
            <strong>Ask</strong>: for anything else - what is held, why, a correction, an objection - write to {operator}
            {instance.operatorEmail && (
              <>
                {" "}
                at <a href={`mailto:${instance.operatorEmail}`}>{instance.operatorEmail}</a>
              </>
            )}
            . Where the GDPR applies, the data is processed to provide the service you signed up for and to keep it secure, and you
            may also complain to your data protection authority.
          </li>
        </ul>

        <p className="quiet">
          This page describes piazza {instance.version} as it ships. The <a href={REPO}>source</a> is public: every sentence here can
          be checked against it.
        </p>
      </article>
    </Plaza>
  );
}
