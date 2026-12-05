# piazza

[![ci](https://github.com/LuigiDavideMicca/piazza/actions/workflows/ci.yml/badge.svg)](https://github.com/LuigiDavideMicca/piazza/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/LuigiDavideMicca/piazza)](https://github.com/LuigiDavideMicca/piazza/releases)
[![licence](https://img.shields.io/badge/licence-AGPL--3.0-a44f2b)](LICENSE)
[![image](https://img.shields.io/badge/image-ghcr.io-4f6f45)](https://github.com/LuigiDavideMicca/piazza/pkgs/container/piazza)

**Where the village talks.** Workspace chat you host yourself: rooms, private rooms, direct conversations, files, search and presence. One command to run, no seat pricing, nothing leaves your server.

**Try it: [piazza.luigimicca.com](https://piazza.luigimicca.com)**

![A room in piazza: the village skyline above, rooms on the left, a conversation with reactions](docs/screenshots/room.png)

```bash
curl -fsSL https://raw.githubusercontent.com/LuigiDavideMicca/piazza/main/deploy/install.sh | sh
```

That needs a machine with Docker. It writes a `piazza/` directory with a compose file and a `.env` holding fresh secrets, starts the app on port 3000 with its database and a nightly backup, and tells you where to go. The first account you create is the instance's admin. With a domain: `... | PIAZZA_DOMAIN=chat.example.com sh` and it comes up on https with a certificate. [Self-hosting](docs/self-hosting.md) is the whole story.

piazza is built on [borgo](https://github.com/LuigiDavideMicca/borgo), a framework with React pages and a Go server, by [Luigi Micca](https://luigimicca.com). It is free software under the [AGPL-3.0](LICENSE).

## What it does

- **Workspaces**, any number per person, each with four roles: owner, admin, member, guest. A guest sees the rooms they were let into, and the people in them, and nothing else.
- **Rooms**: public ones every member reads, private ones an admin opens and fills, and conversations face to face. Topics, archiving, a directory, and a mute for the rooms that can wait.
- **Invites**: single-use links per role, good for a week, revocable, sent by email when the server has a relay.
- **Messages**: `**bold**`, `*italic*`, `~~struck~~`, `` `code` ``, fenced blocks and `>` quotes; answers that quote what they answer; edits (`↑` reaches for your last one); deletion by the author or an admin; pins; any emoji as a reaction; `@mentions` with completion.
- **Files**: paste, drop or pick up to ten per message. Pictures show inline and open closer in place, gifs move, audio and video play where they were posted, everything else downloads. A file is as private as the room it was sent in.
- **Gifs**: search through the server (see [gifs](#gifs)), sent as a file of the app's own.
- **Realtime**: messages, edits, reactions, who is writing, unread and mention counts, and who is here, as they happen. A tab that slept asks for what it missed.
- **Threads**: a message says how many answers it has, and the count opens the whole conversation in one place.
- **Search** over exactly the rooms the searcher may read, a page at a time.
- **Accounts**: sign in by username or address; a password reset by mail, or by a link the admin hands over where there is no mail; a confirmed address; a password change that signs every other browser out.
- **Yours to leave**: an account exports everything it wrote and deletes itself; an owner exports a workspace's rooms and closes it. No form, nobody to ask.
- **Around it**: `Ctrl K` to go anywhere, drafts kept per room, a line above what is new, browser notifications for mentions and direct messages, an email for the ones you missed, a count in the tab's title, a layout that fits a phone and installs to its home screen.

| At night | On a phone |
| --- | --- |
| ![The same room after dark: the square keeps the visitor's hour](docs/screenshots/room-night.png) | <img src="docs/screenshots/phone.png" alt="piazza on a phone" width="280"> |

How to write, mention somebody, follow a thread and get around with the keyboard: [using piazza](docs/using-piazza.md).

## What whoever runs it decides

One image serves a family server and a public one; the difference is the `.env`. [Configuration](docs/configuration.md) lists every variable.

- **Who comes in**: `SIGNUPS` is `open`, `invite` (only the holder of an invite link) or `closed`. `WORKSPACE_CREATION` lets `anyone` open a workspace, or `admins` only.
- **What it may hold**: megabytes per file and per workspace, people per workspace, workspaces per account.
- **Mail**: any smtp relay. With one, resets and confirmations go by letter; without, the admin page writes reset links by hand.
- **The admin page**, `/admin`: who is here and what each workspace weighs; suspend or delete an account, write a reset link, close a workspace. It counts messages and never shows one.
- **Attempt limits** on signing in, signing up, resets, messages and uploads, in the app itself.
- **Privacy and terms pages**, written from what the software does and from who you say you are. Running it for strangers? Read [hosting for others](docs/hosting-for-others.md) first.

## The square

The theme is the village. Every person is a house on the horizon of every page, and their window is lit while they are here. The campanile's clock tells the time on the visitor's wall, and its bell swings when something is said in another room. The colours are one of four hours - *alba*, *giorno*, *tramonto*, *notte* - chosen by the visitor's clock, so midnight never paints as noon; the footer of the sidebar pins an hour for whoever prefers one. A face without a picture is a maiolica tile glazed by the person's id.

## Develop it

Prerequisites: [Bun](https://bun.sh) >= 1.4, [Go](https://go.dev) >= 1.27, Docker for the database.

```bash
bun install
go mod tidy
docker compose -f docker-compose.dev.yml up -d   # postgres 18 on localhost:5433
cp .env.example .env                             # then set SESSION_SECRET and
                                                 # DATABASE_URL=postgres://piazza:piazza@localhost:5433/piazza?sslmode=disable
bun run dev
```

Open http://localhost:3000. The app refuses to boot on a malformed variable and names it. Migrations in `db/migrations/` run before the port opens.

- `bun run dev` - both halves with watch and fast refresh
- `bun run build`, `bun run start` - the production build, and the server that runs it
- `bun run doctor` - what is wrong with this machine, with a fix beside each line
- `docker compose up -d --build` - the whole thing in containers, built from this checkout

### Gifs

Search is off until `GIPHY_API_KEY` is set ([developers.giphy.com](https://developers.giphy.com)). Only the server talks to giphy: the browser gets previews from `/api/gifs/...`, and a picked gif is fetched through the app and uploaded like any other file, so a message never points at somebody else's server and the page's content security policy stays `'self'`.

### Check it

The probes attack a running app from outside, as two or three people and a stranger would:

```bash
bun probes/square.ts      http://localhost:3000   # invites, roles, guests, dms, unread, mentions, files on messages, search, presence
bun probes/faces.ts       http://localhost:3000   # profiles, pictures, passwords and sessions, answers, pins, reactions, gifs
bun probes/identity.ts    http://localhost:3000   # signup refusals, the page guard, csrf
bun probes/attachments.ts http://localhost:3000   # what a file is, who may have it back
bun probes/realtime.ts    http://localhost:3000   # who may hold a topic
bun probes/instance.ts    http://localhost:3000   # mail, resets, limits, mute, exports, deletion, the admin api
```

They create many accounts from one address, so start the app with `RATE_LIMITS=0` for them. `realtime`, `square` and `faces` open sockets from bun, which sends no `Origin` a browser would: add `BORGO_WS_ALLOW_NO_ORIGIN=1`. `identity` checks csrf, which `borgo dev` leaves off: run it against `bun run start`, or with `BORGO_CSRF=1`. `instance` runs its own mail relay and expects the limits named at the top of the file. `.github/workflows/ci.yml` is all of this, written down.

### Layout

- `pages/` - the routes. `index` (the landing), `about`, `privacy`, `terms`, `login`, `signup`, `forgot`, `reset/[token]`, `verify/[token]`, `invite/[token]`, `app` (your workspaces), `settings` (you), `admin` (the instance), and under `w/[slug]/`: `c/[channel]` (a room), `rooms`, `people`, `search`, `settings`.
- `components/` - `Shell` is the frame around every workspace page, `Room` and `Composer` the conversation, `Skyline` the horizon, `EmojiPicker`, `GifPicker`, `ProfileCard`.
- `api/` - the Go routes: `users`, `account` (resets, confirmation, export, deletion), `profile`, `channels`, `workspace`, `members`, `messages`, `attachments`, `gifs`, `presence`, `admin`, and `realtime.go`, which says who may hold a topic. `perm.go` is the one place a role is read, `instance.go` what the operator decided, `limit.go` the attempt limits, `mail.go` the letters.
- `middleware.ts` - who reaches `/app`, `/settings`, `/admin` and a workspace's pages.
- `db/` - `database/sql` over pgx and a migration runner.
- `deploy/` - the installer, and the backup and restore scripts.
- `probes/` - the checks above.

## What it does not do

Threads, voice and video, link previews, custom emoji, message scheduling, SSO and two-factor sign-in, email notifications for what you missed, native apps, more than one language, and more than one instance of the app behind a balancer: presence, the realtime relay, the attempt limits and the page cache live in the process, as borgo's do.

## Also a stress test

piazza began as a way to find out what breaks, and what is missing, when something real is built on borgo the way a stranger would build it - from the registry, reading the docs and not the framework's source. [FRICTION.md](FRICTION.md) is what that found, entry by entry, and what borgo changed because of it.

## Support it

piazza is free and has no paid tier. If it is useful to you, [sponsoring it](https://github.com/sponsors/LuigiDavideMicca) pays for the time to keep it maintained.

### Sponsors

Nobody yet: [be the first](https://github.com/sponsors/LuigiDavideMicca), and your name goes here.

## Somebody to run it for you

Want a piazza installed, kept up to date and backed up for your team, or changed to fit how you work? Write to [Luigi Micca](https://luigimicca.com).

---

Built by [Luigi Micca](https://luigimicca.com). The write-up, [what a working app still lacked before strangers could use it](https://luigimicca.com/en/blog/the-app-worked-then-i-had-to-host-it), is on my site.
