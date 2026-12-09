import type { LoaderContext } from "borgo-framework";
import type { Instance } from "@/.borgo/api-types";
import { Plaza } from "@/components/Site";
import { titled } from "@/lib/head";
import { SPOKEN, parts, useT } from "@/lib/i18n";
import { REPO } from "@/lib/links";
import { instanceOf } from "@/lib/server";

// What this software does with what people give it, written from the code
// and from who the operator says they are. It describes the software as it
// ships: an operator who adds a proxy that logs, an analytics script or a
// backup somewhere else owes their people a sentence about it, and
// docs/hosting-for-others.md says where to put one.
export const revalidate = 3600;
// a cached page: one copy for each language piazza speaks, so the header,
// the footer, the document's language and the text of the page itself are
// the reader's. A sentence a language has not translated yet is in English
export const languages = SPOKEN;
export const head = titled(({ t }) => t("Privacy"));

export async function loader(context: LoaderContext) {
  return { instance: await instanceOf(context) };
}

export default function Privacy({ instance }: { instance: Instance }) {
  const t = useT();
  const operator = instance.operatorName || t("the person or organisation that runs this server");
  const email = instance.operatorEmail && <a href={`mailto:${instance.operatorEmail}`}>{instance.operatorEmail}</a>;
  // the words a point opens with, in bold: part of its sentence, and a key of their own
  const label = (words: string) => <strong>{words}</strong>;
  const settings = <a href="/settings">{t("Settings")}</a>;
  const responsible = {
    operator: (
      <>
        <strong>{operator}</strong>
        {instance.operatorCountry && <> ({instance.operatorCountry})</>}
      </>
    ),
    email,
  };
  return (
    <Plaza wide>
      <article className="prose">
        <h1>{t("Privacy")}</h1>
        <p className="lead">{t("What this server keeps about you, who can read it, and how you take it away. No trackers, no ads, no analytics.")}</p>

        <h2>{t("Who is responsible")}</h2>
        <p>
          {email
            ? parts(
                t(
                  "This is an instance of piazza, free software anyone can run. The one you are looking at is run by {operator}, who decides what happens to the data on it and is the one to write to about it: {email}.",
                ),
                responsible,
              )
            : parts(
                t("This is an instance of piazza, free software anyone can run. The one you are looking at is run by {operator}, who decides what happens to the data on it and is the one to write to about it."),
                responsible,
              )}
        </p>

        <h2>{t("What is kept")}</h2>
        <ul>
          <li>
            {parts(t("{label}: the email address, username and name you gave, and your password as a salted hash (PBKDF2-SHA256) from which the password cannot be read back."), {
              label: label(t("Your account")),
            })}
          </li>
          <li>{parts(t("{label}, if you fill it in: a picture, a status, a few words about you."), { label: label(t("Your profile")) })}</li>
          <li>{parts(t("{label}: messages, the files attached to them, reactions, which rooms you are in and what you have read in each."), { label: label(t("What you write")) })}</li>
          <li>{parts(t("{label} is kept with it, and can be read by whoever can read the room."), { label: label(t("What a message said before it was edited")) })}</li>
          <li>
            {parts(
              t("{label}: for each, what it says it is, the address it last came from, when it signed in and when it was last here. You see the list in your settings and can sign any of them out."),
              { label: label(t("The browsers you are signed in with")) },
            )}
          </li>
          <li>
            {parts(
              t(
                "{label}: each time you sign in or somebody tries to as you, sign out, change your password, address or second step, and what you do to a workspace's keys and people, with the network it came from (the address cut to its first three parts) and the kind of browser. Never a password, a code or what anybody wrote. You read your own in your settings; a workspace's owners read what touched it; whoever runs this server reads it all. Kept a year unless they chose otherwise.",
              ),
              { label: label(t("A security log")) },
            )}
          </li>
          <li>
            {parts(
              t(
                "{label}: messages kept for later, reminders, words that call you, the hours you asked not to be rung and the place you said you are in, a second step at sign-in if you turned it on (its secret, and your recovery codes as hashes).",
              ),
              { label: label(t("What you set for yourself")) },
            )}
          </li>
          <li>
            {parts(
              t(
                "{label}: what you have started writing in a room or a thread and not sent yet, so that you can finish it on another device: words only, never a file. Only you can read it. It goes when you send it, when you can no longer read the room, and after {n} days untouched. If you choose in your settings to keep drafts on your device only, it never reaches this server.",
                { n: instance.draftDays },
              ),
              { label: label(t("Your drafts")) },
            )}
          </li>
          <li>
            {parts(t("{label}: the sections you made of it and the rooms in each. Only you see them, and they are in your copy of your data."), {
              label: label(t("How you arranged your sidebar")),
            })}
          </li>
          <li>
            {parts(t("{label}, if you turned notifications on: the address your browser's maker gave it, and the keys to seal what is sent there. It is forgotten when you turn them off."), {
              label: label(t("A way to reach your browser when it is closed")),
            })}
          </li>
          <li>{parts(t("{label} is held in memory while your tab is open and is never written down."), { label: label(t("Who is around")) })}</li>
          {instance.voice && (
            <>
              <li>
                {parts(
                  t(
                    "{label}: who started it, in which room, when it began and ended, and how many people were in it at most. It is kept with the line the call leaves in the room, and deleted with that line. Who else joined is held in memory while the call lasts and is never written down.",
                  ),
                  { label: label(t("That a call took place")) },
                )}
              </li>
              <li>
                {parts(
                  t(
                    "{label} never reaches this server: sound, picture and a shared screen go from browser to browser, encrypted between them (DTLS-SRTP). Nothing is recorded.",
                  ),
                  { label: label(t("What is said and shown in a call")) },
                )}
              </li>
              <li>
                {parts(
                  t(
                    "{label}: to connect, the browsers in a call tell each other the network addresses they can be reached at. Those pass through this server, which hands them on and does not keep them, and the browsers of the other people in the call receive them.",
                  ),
                  { label: label(t("Network addresses in a call")) },
                )}
              </li>
            </>
          )}
          <li>
            {parts(t("{label}: the server, and any proxy in front of it, may record requests with the address they came from, to keep the service running and to stop abuse."), {
              label: label(t("Access logs")),
            })}
          </li>
        </ul>

        <h2>{t("In your browser")}</h2>
        <p>
          {t(
            "Two cookies at most, both needed for the app to work and neither used to follow you: one keeps you signed in, one protects forms against forgery. Neither is set while you read the public pages without being signed in: the sign-in cookie comes when you sign in, the other with the first page that has a form. Your browser also remembers, on your device only, the drafts you have not sent, the hour you pinned the square to, the emoji you used lately and whether you want notifications.",
          )}{" "}
          {t("A copy of a draft is kept on this server too, for your other devices, unless you choose otherwise in your settings; signing out forgets the drafts this browser kept.")}
        </p>
        <p>
          {t("A third cookie is set only if you choose a language in the header of these pages: it holds the two letters of that language, for a year, and nothing about you.")}{" "}
          {t(
            "For the day there is no connection, your browser also keeps, on your device only, the names of your workspaces, rooms and conversations as they last were, and what you wrote and could not send yet. Nothing anybody else wrote is kept there. Signing out empties it, and so does a sign-in that has ended.",
          )}
        </p>
        <p>
          {t("Who is in a workspace right now, and who has not touched it for a while, is shown to the people of that workspace and held in memory only: no record is kept of when anybody came or went.")}
        </p>

        <h2>{t("Who can read it")}</h2>
        <ul>
          <li>{t("A message is read by the people who may read its room: every member for a public room, the people added for a private one, the two of you face to face.")}</li>
          <li>{t("An owner of a workspace can export its public rooms and the private rooms they are in. Nobody can export a conversation face to face but the two people in it.")}</li>
          <li>{t("Your name, username, picture, status and role are seen by the people you share a workspace with. Your email address is not shown to them.")}</li>
          <li>
            {t(
              "A workspace's owners and admins see statistics of it, which are counts: messages, files, calls and members by day or week, and by public room. They never say who wrote what or how much any one person wrote, and a count among fewer than {n} people is held back, and left out of every total.",
              { n: instance.statsMinCount },
            )}
          </li>
          <li>{t("{operator} has the access to the database and its backups that running a server implies.", { operator })}</li>
        </ul>

        <h2>{t("Who else is involved")}</h2>
        <p>{t("Nobody, unless this server uses one of these:")}</p>
        <ul>
          {instance.mail && <li>{t("A mail relay delivers the letters this server sends you: confirmations, password resets, invites. It sees your address and the letter.")}</li>}
          {instance.gifs && <li>{t("Gif search is answered by GIPHY. The search goes from this server, not from your browser: GIPHY sees the words searched and not who searched them.")}</li>}
          {instance.sso && (
            <li>
              {t("Signing in with {sso} is answered by that provider: it tells this server who you are and your email address, and learns that you signed in here.", { sso: instance.sso })}
            </li>
          )}
          {instance.voice && instance.voiceStun && (
            <li>{t("When you join a call, your browser asks a STUN server chosen by whoever runs this server which address it is seen at. That server sees your address, and nothing of the call.")}</li>
          )}
          {instance.voice && instance.voiceRelay && (
            <li>
              {t(
                "A call between browsers that cannot reach each other directly goes through a relay (TURN) set up for this server. It sees the addresses of the two browsers and how much passes between them. What passes is encrypted between the browsers: the relay cannot hear or see it.",
              )}
            </li>
          )}
          <li>
            {t(
              "If you turned notifications on, your browser's maker (Google, Mozilla, Apple, Microsoft) carries them to you when no tab is open. What it carries is sealed for your browser: it sees that something was sent and when, not what.",
            )}{" "}
            {t(
              "How much a notification or a letter says is your choice, in your settings: everything, who wrote and where, or only that something waits. A workspace, and whoever runs this server, may allow less, never more. Signing out of a browser ends its notifications.",
            )}
          </li>
          <li>
            {t(
              "A page somebody links to in a message may be read by this server, once, to show its title under the link. The site linked sees a request from this server, not from you or from whoever wrote the message.",
            )}
          </li>
          <li>{t("A workspace's admins can connect services of their own to a room. What is said in that room is then sent to the address they chose. Ask them which rooms.")}</li>
        </ul>

        <h2>{t("How long")}</h2>
        <p>
          {t(
            'Until you delete it. Deleting a message removes it and its files. A file uploaded and never sent is removed after a day. Deleting your account removes the account, your profile, your reactions and your place in every workspace, and the workspaces only you were in; what you said in rooms other people still read stays there, signed "deleted user". Backups, where the operator keeps them, age out on the operator\'s schedule.',
          )}
        </p>

        <h2>{t("What you can do")}</h2>
        <ul>
          <li>{parts(t("{label}: {settings} → Your data downloads everything you wrote as one file."), { label: label(t("Take a copy")), settings })}</li>
          <li>{parts(t("{label}: your name, address, picture and password are yours to change in {settings}."), { label: label(t("Correct it")), settings })}</li>
          <li>{parts(t("{label}: delete your account from the same page, without asking anybody."), { label: label(t("Leave")) })}</li>
          <li>
            {email
              ? parts(
                  t(
                    "{label}: for anything else - what is held, why, a correction, an objection - write to {operator} at {email}. Where the GDPR applies, the data is processed to provide the service you signed up for and to keep it secure, and you may also complain to your data protection authority.",
                  ),
                  { label: label(t("Ask us")), operator, email },
                )
              : parts(
                  t(
                    "{label}: for anything else - what is held, why, a correction, an objection - write to {operator}. Where the GDPR applies, the data is processed to provide the service you signed up for and to keep it secure, and you may also complain to your data protection authority.",
                  ),
                  { label: label(t("Ask us")), operator },
                )}
          </li>
        </ul>

        <p className="quiet">
          {parts(t("This page describes piazza {version} as it ships. The {source} is public: every sentence here can be checked against it.", { version: instance.version }), {
            source: <a href={REPO}>{t("source")}</a>,
          })}
        </p>
      </article>
    </Plaza>
  );
}
