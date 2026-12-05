# piazza 0.4.0

0.3 was a chat a team could host. 0.4 is the one a team can stay in all day. Most of it is about what happens after a message is said: keeping it, being reminded of it, carrying it elsewhere, finding it again, and deciding when it may ring you. The rest is for whoever is responsible for the place: a second step at sign-in, an identity provider, a record of what was done to a workspace, a say in how long things are kept, and bots and webhooks for everything that is not a person.

Nothing has to be configured to update. The migrations run by themselves, every new setting has a default, and a server that sets none of them behaves as it did, with the new features on.

```bash
curl -fsSL https://raw.githubusercontent.com/LuigiDavideMicca/piazza/main/deploy/install.sh | sh
```

from the directory above your `piazza/` updates an existing install. Read [Upgrading from 0.3](#upgrading-from-03) first: the installer behaves differently from the one you ran last time.

## Talking

**The three dots on a message** open what is done with it besides answering: *Keep for later*, *Unread from here*, *Copy its address*, *Carry to another room*, *Remind me of it*, and, on an edited message, *What it said before*. A carried message is a copy, with who said it and where; an edit or a deletion at the source does not reach it. What a message said before each edit is kept and shown to whoever can read the room.

**Following a conversation.** Whoever starts a conversation follows it from its first answer, and so does whoever answers: a new answer reaches them as a mention would. The thread says whether you follow it and lets you stop, or start.

**Send later, reminders, questions.** The clock beside the composer keeps what you wrote for a time of your choosing, up to a year ahead; whether you may still write in that room is asked then, not when you wrote it. A reminder is about a message or a note of your own, rings in your open tabs, and waits until you put it away. *Ask the room* is a question with two to ten choices, one answer or several, votes in the open.

**More to write with.** Lists, headings, code coloured by the language named after the fence, and `:tada:` for the emoji by that name. A workspace can add up to 200 emoji of its own. A pdf opens in place, as a picture does.

**The card under a link** shows the title, a line of description and the site of the linked page. The server reads the page, once; no reader's browser does, and the card has no picture, so the site at the other end never learns who reads a room.

**Conversations between several people**: up to nine, opened from the People page, and found again by the same people.

## Rooms and people

Each reader keeps the rooms that matter **at the top** of their own list and tells each room **how to ring**: for everything, only when they are named, or never. A room can be made **a room of announcements**, where the workspace's admins write and everybody reads and reacts. A room can be **made private**, keeping whoever has been in it, or **opened** to the workspace with its past.

**Groups** give several people one handle: `@strings` names each of them who reads the room, and lets nobody in.

**Quiet hours** are read on the clock of the place you name. Between them nothing rings, no closed browser is notified and no letter is written; what is said is still counted and waits. A status can end by itself, and a profile card shows what time it is where somebody is.

**Nine languages.** The interface is in English, Italian, Spanish, Portuguese, Russian, Chinese, Japanese, Korean and Afrikaans. You choose yours in settings; until you do, the pages follow what your browser asks for, and dates are written in the same language. The landing, About, privacy and terms pages, the letters the server sends, what the api says when it refuses and the lines of a workspace's record stay in English.

## Finding things

Search takes filters among its words: `from:ada`, `in:general`, `has:file`, `has:link`, `before:2026-03-01`, `after:2026-01-31`. A filter alone is a search, and a filter is never a way into a room you cannot read.

Four pages sit at the top of the sidebar. *Waiting for you* is one list, across rooms, of where you were named, called or answered and have not read yet. *Kept for later* is what you kept. *Later* holds your reminders and what waits to be said. *Files* is every file sent in a room you can read.

`?` opens the list of every key, from anywhere that is not a place to type.

## Notifications

**With every tab closed.** Turning notifications on now also subscribes the browser to web push. When you are named, called by one of your words, answered in a conversation you follow or written to face to face, and no tab of yours is open, the browser is sent a few words. They are encrypted for that one browser, so the push service carries what it cannot read, and the server signs its requests with a key it made itself, so there is no account to open anywhere and nothing to configure.

**Words that call you**: up to twenty of your own in a workspace. A message that says one waits for you as if it named you.

**A letter a day about what waits**, if you ask for it: how much is unread, in which rooms, and the way there. Nothing of what was said is in the letter.

## Security

**A second step at sign-in.** A code from any authenticator app, asked after the password, with ten codes for a lost phone. Turning it on signs out the browsers that were signed in with the password alone.

**The browsers you are signed in with** are listed, each with what it says it is, where from and when, and can be signed out one at a time.

**An identity provider.** With `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` and `PUBLIC_URL` set, the sign-in page offers the provider that an organisation already has. `SIGNUP_DOMAINS` keeps new accounts to addresses at some domains, whichever way they are made.

**A record, and a say in how long things are kept.** A workspace records who joined, left and was removed, which roles and rooms changed, the invites, emoji and groups; its admins read it in the settings. Its owner decides how long messages are kept: past that they are deleted with their files, for everybody and for good. A pinned message stays.

## Bots and webhooks

A **bot** is an account of one workspace that a script speaks as, with a token, against the same api the pages use: it is a member and no more. An **incoming webhook** is an address that writes in the room an admin pointed it at. An **outgoing webhook** posts what is said in a room, or what begins with a word, to an address, signed, and says in the room what the address answers. `OUTGOING_HOOKS` says where they may post: the public internet only, by default. [docs/integrations.md](https://github.com/LuigiDavideMicca/piazza/blob/v0.4.0/docs/integrations.md) is the guide.

## For whoever runs a server

- `/readyz` answers 503 and names postgres when the database does not answer. Point the uptime monitor there; `/healthz` still says only that the processes are up.
- The version the app reports is the tag its image was built from, and an image is built only from a commit the checks passed on. One of those checks builds the image, starts it and asks it for its pages, so what is pushed has been run.
- The server now makes requests of its own: to the pages messages link to (`LINK_PREVIEWS=false` stops it), to browsers' push services, and to the addresses of outgoing webhooks. None of them reaches an address that is not on the public internet unless you say `OUTGOING_HOOKS=any`.
- An instance admin can take a second step off the account of somebody who lost the phone and the codes, with a button on the admin page.
- The privacy page says what 0.4 keeps and who else is involved: the browsers signed in, what a message said before an edit, the second step, push subscriptions and the push service, the identity provider, and the pages the server reads for a link.
- A workspace's export is written as it is read, and no longer held whole in memory first.

## Upgrading from 0.3

The migrations `0011` to `0022` run by themselves before the port opens. Nothing needs to be set.

**The installer, run again:**

- dumps the database into `backups/` before it changes anything, and stops if the dump fails. `PIAZZA_NO_BACKUP=1` goes on without one. The files are put beside the dump when the app is running.
- keeps your `.env`.
- replaces `docker-compose.yml` and `Caddyfile` this once, keeping yours beside them as `docker-compose.yml.before-v0.4.0` and `Caddyfile.before-v0.4.0`, because the 0.3 installer left no trace of what it wrote. If you edited them, run it with `PIAZZA_KEEP=1`: yours stay in place and the release's are written as `.new`. From the next release on it can tell by itself, and keeps a file edited by hand.

**By hand:** take the new `docker-compose.yml` before `docker compose pull && docker compose up -d`. It names the settings 0.4 adds, and an old one passes none of them to the app. The `Caddyfile` did not change.

**What changes for the people already there:**

- Every invite now needs its writer to still be an admin of the workspace, and one that makes an admin needs its writer to still be an owner. An invite written by somebody since demoted or removed has stopped working.
- The mute switch became a choice of three. A room that was muted is on *only when you are named*, which is what mute did.
- Nobody is signed out. A browser signed in before the update appears under *Where you are signed in* from its next sign-in.
- An admin who makes a room private is now in it.

## What is not in it

- **No calls**, voice or video.
- **No native apps.** piazza is a web app that fits a phone and installs to its home screen.
- **No QR code** for setting up the second step: the authenticator app is given a link to follow, or a key to type.
- **Web push has not met a real push service yet.** The encryption reproduces the example of its own standard to the byte, and the tests open what the server seals as a browser would. Against the push services of real browsers it is still to be tried on a deployed server: if notifications with every tab closed do not arrive on yours, that is the report to send.
- **The privacy page leaves two things out**: the record a workspace keeps of what was done to it, and an owner's say in how long messages are kept. Whoever hosts for others should add them; [hosting for others](https://github.com/LuigiDavideMicca/piazza/blob/v0.4.0/docs/hosting-for-others.md) lists what.
- **One instance of the app.** Presence, the realtime relay and the attempt limits live in the process.

The full list of changes is in [CHANGELOG.md](https://github.com/LuigiDavideMicca/piazza/blob/v0.4.0/CHANGELOG.md).
