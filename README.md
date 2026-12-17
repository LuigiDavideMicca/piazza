# piazza

[![ci](https://github.com/LuigiDavideMicca/piazza/actions/workflows/ci.yml/badge.svg)](https://github.com/LuigiDavideMicca/piazza/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/LuigiDavideMicca/piazza)](https://github.com/LuigiDavideMicca/piazza/releases)
[![licence](https://img.shields.io/badge/licence-AGPL--3.0-a44f2b)](LICENSE)
[![image](https://img.shields.io/badge/image-ghcr.io-4f6f45)](https://github.com/LuigiDavideMicca/piazza/pkgs/container/piazza)

**Where the village talks.** Workspace chat you host yourself: rooms, private rooms, direct conversations, threads, calls, files, search and presence. One command to run, no seat pricing, nothing leaves your server. Sign in with your company's directory - LDAP, Active Directory, SAML or OpenID Connect - and move in from Slack, Mattermost or Discord, history and files included: all of it free, in the one edition there is.

**Try it: [piazza.luigimicca.com](https://piazza.luigimicca.com)**

![A room in piazza: the village skyline above, rooms on the left, a conversation with reactions](docs/screenshots/room.png)

```bash
curl -fsSL https://raw.githubusercontent.com/LuigiDavideMicca/piazza/main/deploy/install.sh | sh
```

That needs a machine with Docker. It installs piazza 0.9.0: it fetches the release's compose file, Caddyfile and example `.env`, checks each against the release's signed `SHA256SUMS` (and the signatures too, where cosign is installed), writes a `piazza/` directory with a `.env` holding fresh secrets and the image named by its digest, starts the app on port 3000 of this machine with its database and a nightly backup, and tells you where to go. The first account you create is the instance's admin. With a domain: `... | PIAZZA_DOMAIN=chat.example.com sh` and it comes up on https with a certificate. [Self-hosting](docs/self-hosting.md) is the whole story.

piazza is built on [borgo](https://borgo.luigimicca.com), a framework with React pages and a Go server, by [Luigi Micca](https://luigimicca.com). It is free software under the [AGPL-3.0](LICENSE).

## What it does

- **Workspaces**, any number per person, each with four roles: owner, admin, member, guest. A guest sees the rooms they were let into, and the people in them, and nothing else. Its owner decides whether members or only admins open rooms, invite, call a whole room, pin and add emoji, and which rooms a newcomer starts in.
- **Roles of your own, and moderators**: an owner names roles - *HR*, *Support lead* - from a fixed list of what they may do, and gives them to members and admins; an admin names the moderators of a room, who keep its topic, its messages, its pins, its reports and who is in it. A role only adds: it never does an owner's work, and never opens a private room its holder is not in.
- **Rooms**: public ones every member reads, and may leave and join again, private ones an admin opens and fills, and conversations face to face or between up to nine people; adding somebody opens a new conversation of all of them, and what was said before stays with whoever heard it. Topics, archiving, a directory. Each reader keeps a room at the top of their own list and tells it how to ring: for everything, only when they are named, or never. A room of announcements is written in by the admins and read by everybody; a room can be made private, or opened again. Up to ten links stay at the top of a room, each shown with the domain it really goes to.
- **Talking aloud**: a call in a conversation face to face or in a room - voice, a camera, a shared screen - for up to six people (twelve at most). The browsers connect to each other and encrypt what they send between themselves: the server introduces them and receives no sound and no picture. Face to face the other person is rung; a room only says a call is on, and whoever likes joins. Folded to a bar, it goes on while you read. No third party's server is contacted unless you name one; a relay of your own is one compose profile away. [What connects, and what does not](docs/self-hosting.md#calls).
- **Groups**: `@handle` names several people at once, those of them who read the room.
- **Invites**: a link per role for one person, good for a week, or for up to 500 people and open from a day to thirty; taken back at any time, and kept as a hash, so shown once. Up to a hundred addresses pasted at once, each sent its own invite by email when the server has a relay. An invite can name the rooms to land in.
- **Messages**: `**bold**`, `*italic*`, `~~struck~~`, `` `code` ``, fenced blocks coloured by the language they name, `>` quotes, lists, headings, tables and `:shortcodes:`; a workspace's own emoji; edits (`↑` reaches for your last one) that keep what was said before; deletion by the author or an admin; pins; any emoji as a reaction, the workspace's own too; `@mentions` with completion.
- **The three dots on a message**: keep it for later, mark the room unread from it, copy its address, carry it to another room, be reminded of it.
- **Later**: a message sent at a time you choose, reminders, and questions with two to ten choices.
- **The card under a link**: the title and description of the linked page, read by the server and by nobody's browser.
- **Files**: paste, drop or pick up to ten per message. Pictures show inline and open larger in place, a pdf is read in place, gifs move, audio and video play where they were posted, everything else downloads. A file is as private as the room it was sent in, and a page lists every file you can read.
- **Gifs**: search through the server (see [gifs](#gifs)), sent as a file of the app's own.
- **Realtime**: messages, edits, reactions, who is writing, unread and mention counts, and who is here, as they happen. A tab that slept asks for what it missed.
- **Threads**: an answer is written in the thread of what it answers and stays there, unless its author says it in the room as well; the message says how many answers, when the last, and whose. A thread opens beside the room with a field of its own. Whoever wrote in it, was named in it or asked to follows it: new answers are unread for them until they open it, counted beside the rooms and listed on a page of threads.
- **Search** over exactly the rooms the searcher may read, the best match first or the newest (`sort:new`), a page at a time: every word in any order, `"words in a row"` between quotes, one character or two of Chinese, Japanese or Korean answered from an index like any word, accents left out or typed (`perche` finds `perché`), and `from:`, `in:`, `has:file`, `has:link`, `before:` and `after:` among the words. [docs/search.md](docs/search.md) says how it is built and what it costs.
- **What waits**: one list, across rooms and their threads, of where you were named or called and have not read yet; words of your own that call you as your name does.
- **Not being rung**: quiet hours on the clock of the place you name, quiet from now for a while, a status that ends by itself.
- **Accounts**: sign in by username or address, or through an identity provider - OpenID Connect, SAML 2.0, an LDAP directory or Active Directory ([how](docs/ldap-and-saml.md)), signed out here when signed out there; a second step at sign-in with any authenticator app, set up from a QR code drawn in the browser, or with a passkey, which also signs in by itself; the list of browsers you are signed in with, signed out one at a time; a password reset by mail, or by a link the admin hands over where there is no mail; a confirmed address; a password change that signs every other browser out; your recent sign-ins, failed ones too, with the network they came from and what to do when one was not you.
- **For whoever keeps a workspace**: a record of what was done to it, a say in how long messages are kept, and [bots and webhooks](docs/integrations.md) - bots that listen to their rooms as things happen, and [the api, route by route](docs/api-reference.md).
- **A security log**: sign-ins and failed ones, keys made and used, and what owners and admins did, each with the network it came from cut to its /24 or /48; read by each person for their own account, by a workspace's owners for theirs, by the instance's admins for all of it; filtered and downloaded as CSV or JSON, kept a year. Never a password, a token or a message: [the security log](docs/security-log.md).
- **Yours to leave**: an account exports everything it wrote and deletes itself; an owner exports the whole workspace as a zip piazza reads back, and closes it. A workspace comes in from such a zip, from Slack's export with its files, from Mattermost's bulk export or from a Discord server exported by DiscordChatExporter ([moving in](docs/moving-in.md) says what comes across from each, and what does not). No form, nobody to ask.
- **Around it**: `Ctrl K` to go anywhere, a draft for each room and thread that follows you to your other devices (or stays on the one, if you say so in settings), a line above what is new, every room read at once (`Shift Esc`), browser notifications for mentions and direct messages, with every tab closed too, an email for the ones you missed and a letter a day about what waits, `?` for the list of keys, a count in the tab's title, a layout that fits a phone and installs to its home screen, and an app of its own on a desk - its own title bar, `web+piazza:` links, shortcuts on its icon, a page or a link shared to it from another app ([docs/desktop.md](docs/desktop.md)). Light, dark, as the system says or - as everybody starts - dark at night and light by day; roomy or compact; more contrast when asked. The interface is in eleven languages - English, German, French, Italian, Spanish, Portuguese, Russian, Chinese, Japanese, Korean and Afrikaans - chosen in settings, or else the first of them the browser asks for.

| A thread, beside the room | What the three dots hold |
| --- | --- |
| ![A thread open beside the room: the message that started it, its answers, and a way to stop following](docs/screenshots/thread.png) | ![The menu on a message: keep for later, unread from here, copy its address, carry to another room, remind me of it](docs/screenshots/more.png) |

| Search, with its filters | Reminders and messages sent later |
| --- | --- |
| ![Search results for from:piero.b notes, with the filters listed under the field](docs/screenshots/search.png) | ![The Later page: a reminder and a message waiting to be said](docs/screenshots/later.png) |

| What waits for you | Anywhere, from the keyboard |
| --- | --- |
| ![One list, across rooms, of where you were named or answered](docs/screenshots/waiting.png) | ![Ctrl K: rooms and people by a few letters](docs/screenshots/go-anywhere.png) |

| The account: a second step, the browsers signed in | In your language |
| --- | --- |
| ![Settings: language, a second step at sign-in, the list of browsers signed in](docs/screenshots/account.png) | ![The same room with the interface in Italian](docs/screenshots/room-italian.png) |

| At night | On a phone |
| --- | --- |
| ![The same room after dark: the square keeps the visitor's hour](docs/screenshots/room-night.png) | <img src="docs/screenshots/phone.png" alt="piazza on a phone" width="280"> |

How to write, mention somebody, follow a thread, find things again and get around with the keyboard: [using piazza](docs/using-piazza.md).

## What whoever runs it decides

One image serves a family server and a public one; the difference is the `.env`. [Configuration](docs/configuration.md) lists every variable. [How big a server](docs/sizing.md): measured, 2,200 people connected at once and about 35 messages a second on 2 cores, the app under 200 MiB - a lower bound, with the method to measure your own.

- **Who comes in**: `SIGNUPS` is `open`, `invite` (only the holder of an invite link) or `closed`. `WORKSPACE_CREATION` lets `anyone` open a workspace, or `admins` only. `SIGNUP_DOMAINS` keeps new accounts to addresses at some domains, and `OIDC_ISSUER` with its client id and secret, `SAML_IDP_METADATA_URL` or `LDAP_URL` add sign-in through an identity provider or a directory, `SIGNIN=provider` makes it the only door, and `SCIM=on` lets the provider keep each workspace's people and groups ([the directory](docs/directory.md)). `PASSKEYS` says whether a passkey signs in by itself or only after a password. `REQUIRE_TWO_STEP` asks a second step at sign-in of the `admins` or of `everyone`, and `SSO_SECOND_STEP` says whether it is asked after the provider too.
- **What the server reaches**: it fetches the pages messages link to unless `LINK_PREVIEWS=false`, and `OUTGOING_HOOKS` says where a workspace's webhooks may post - the public internet only, by default.
- **Calls**: `VOICE=off` for none; `VOICE_MAX` people in one; and whether browsers are told about a STUN server or a relay (`VOICE_STUN_URLS`, `VOICE_TURN_URLS` with `VOICE_TURN_SECRET`) - none, as shipped.
- **What it may hold**: megabytes per file, per workspace and per account in a day, the free disk it always keeps, people per workspace, workspaces per account.
- **A demo**: `DEMO=on` puts *Try the demo* on the landing page - one click, no address and no password, into a made-up company's workspace with a week of talk in it, wiped and made again every night. What a visitor may do is a list, and nothing they do reaches past the demo: [the demo](docs/demo.md).
- **Mail**: any SMTP relay. With one, resets and confirmations go by letter; without, the admin page writes reset links by hand.
- **The admin page**, `/admin`: who is here and what each workspace weighs; suspend or delete an account, write a reset link, take the second step off an account whose phone and codes are lost, close a workspace. What is done to somebody else's account waits until the admin shows again that it is them, and the account is sent a letter saying what was done. It counts messages and never shows one.
- **Attempt limits** on signing in, signing up, resets, messages and uploads, in the app itself.
- **Privacy and terms pages**, written from what the software does and from who you say you are. Running it for strangers? Read [hosting for others](docs/hosting-for-others.md) first.

## Attacked before you trust it

Before 0.9 went out, 0.8.0 was attacked on three fronts: every route as a member, a guest, an outsider and an admin of another workspace; every parser fed hostile archives, pictures and pages; and a public instance looked at from outside. The rooms, the messages and the files held - 320 tries at somebody else's private room, conversation or file got nowhere, and nothing was found for cross-site scripting, a server made to fetch an address inside, or SQL. What gave way was at the edges: 43 findings, 3 of them high (an account taken over through the identity provider's first sign-in, a 65 KB archive that took the server down, a call relay two years behind). 0.9 closes every one that is piazza's or in what it ships, and each is held by a test or a probe as it was reproduced. It was our own round, not an outside audit.

What runs is locked down as shipped: every container without the capabilities it does not need, with a ceiling on memory and processes, most of them on a file system they cannot write outside their volumes; the app's port open to this machine only; the image signed, with a list of everything in it, and built only after `govulncheck` and Trivy pass ([verifying a release](docs/verifying-a-release.md)). Files are sealed where they are kept, with the key the installer writes, and backups before they leave the machine ([files at rest](docs/files-at-rest.md)). Where to report a vulnerability: [SECURITY.md](SECURITY.md).

## The square

The theme is the village. Every person is a house on the horizon of every page, and their window is lit while they are here. The campanile's clock tells the time on the visitor's wall, and its bell swings when something is said in another room. The colours are one of four hours - *alba*, *giorno*, *tramonto*, *notte* - chosen by the visitor's clock, so midnight never paints as noon; the footer of the sidebar pins an hour for whoever prefers one. The paper follows the hour too, dark at night and light by day, until somebody picks light, dark or the system's in their settings; the sky keeps the hour either way. A face without a picture is a maiolica tile glazed by the person's id.

## Develop it

Prerequisites: [Bun](https://bun.sh) >= 1.4.5, [Go](https://go.dev) >= 1.27.5, Docker for the database.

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

Search is off until `GIPHY_API_KEY` is set ([developers.giphy.com](https://developers.giphy.com)). Only the server talks to GIPHY: the browser gets previews from `/api/gifs/...`, and a picked gif is fetched through the app and uploaded like any other file, so a message never points at somebody else's server and the page's content security policy stays `'self'`.

### Check it

The probes attack a running app from outside, as two or three people and a stranger would:

```bash
bun probes/square.ts      http://localhost:3000   # invites, roles, guests, dms, unread, mentions, files on messages, search, presence
bun probes/faces.ts       http://localhost:3000   # profiles, pictures, passwords and sessions, answers, pins, reactions, gifs
bun probes/identity.ts    http://localhost:3000   # signup refusals, the page guard, csrf
bun probes/attachments.ts http://localhost:3000   # what a file is, who may have it back
bun probes/realtime.ts    http://localhost:3000   # who may hold a topic
bun probes/instance.ts    http://localhost:3000   # mail, resets, limits, mute, exports, deletion, the admin api
bun probes/talk.ts        http://localhost:3000   # conversations of several, the three dots, threads: where an answer is, who it waits for, who cannot read it
bun probes/later.ts       http://localhost:3000   # messages sent later, reminders, questions with choices
bun probes/rooms.ts       http://localhost:3000   # how a room rings, announcements, private and open, quiet hours, groups
bun probes/perms.ts       http://localhost:3000   # what a workspace lets its members do, leaving and joining a room, where newcomers start
bun probes/find.ts        http://localhost:3000   # search: its order, phrases, filters, scripts, pages and what it keeps out of; the list of files
bun probes/guard.ts       http://localhost:3000   # the second step at sign-in, the browsers signed in
bun probes/record.ts      http://localhost:3000   # the record of a workspace, how long it keeps what is said
bun probes/push.ts        http://localhost:3000   # the subscriptions of closed browsers
bun probes/calls.ts       http://localhost:3000   # words that call somebody, the letter a day
bun probes/sso.ts         http://localhost:3000   # signing in through an identity provider, and whose the second step is after it
bun probes/owed.ts        http://localhost:3000   # a server that asks for a second step: who is held, and what stays open to them
bun probes/governance.ts  http://localhost:3000   # an admin's deletion in the log, what a token may call, retention and holds, reports, the server's settings
bun probes/bots.ts        http://localhost:3000   # bots, tokens and webhooks
bun probes/roles.ts       http://localhost:3000   # roles of a workspace's own and room moderators, and every way up them
bun probes/movein.ts      http://localhost:3000   # workspaces brought in from Mattermost, Discord and Slack with its files
bun probes/demo.ts        http://localhost:3000   # the demo: a visitor walks in, then tries 33 forbidden things
bun probes/ldap.ts        http://localhost:3000   # signing in against an OpenLDAP (probes/ldap/up.sh starts one)
bun probes/saml.ts        http://localhost:3000   # signing in through a SAML provider (go run ./probes/samlidp)
```

Beside them: `go test ./access ./linkpreview ./oidc ./totp ./secondstep ./sealed ./query ./slackhook ./voice ./thread ./webpush ./audit ./policy ./picture ./storage ./archive ./filetext ./backup` for the packages that stand alone; `go test ./db ./jobs ./api`, which want a database (`DATABASE_URL`, and most are skipped without one), and `go test ./lang` after a build; `bun test lib` for the formatter, the search box, the slash commands, drafts, the QR code and the rest of what the browser computes; and `bunx playwright test`, which builds piazza, starts it on this machine and drives the interface in a real browser, a phone's among them. `bun scripts/govulncheck.ts` asks the Go vulnerability database about the code piazza calls.

They create many accounts from one address, so start the app with `RATE_LIMITS=0` for them. `realtime`, `square`, `talk`, `rooms` and `later` open sockets from bun, which does not send the `Origin` a browser would: add `BORGO_WS_ALLOW_NO_ORIGIN=1`. `identity` checks csrf, which `borgo dev` leaves off: run it against `bun run start`, or with `BORGO_CSRF=1`. `instance` runs its own mail relay and expects the limits named at the top of the file, and `calls` wants the app started the same way. `sso` plays the provider itself and `bots` the receiver: the top of each file names the variables the app is started with. `.github/workflows/ci.yml` is all of this, written down.

### Layout

- `pages/` - the routes. `index` (the landing), `about`, `privacy`, `terms`, `login`, `login/code` (the second step after the identity provider), `two-step` (setting one up where the server asks for it), `signup`, `forgot`, `reset/[token]`, `verify/[token]`, `invite/[token]`, `app` (your workspaces), `import` (a workspace from an archive), `settings` (you), `admin` (the instance), `demo` (the door to the demo), `open` (where a `web+piazza:` link lands), `share` (what was shared to piazza), `accessibility`, and under `w/[slug]/`: `c/[channel]` (a room), `rooms`, `people`, `search`, `inbox` (waiting for you), `threads` (the threads you follow), `saved` (kept for later), `later`, `files`, `statistics`, `security` (the workspace's security log), `settings`.
- `components/` - `Shell` is the frame around every workspace page, `Room` and `Composer` the conversation, `Skyline` the horizon, `EmojiPicker`, `GifPicker`, `ProfileCard`, `MessageMore` (the three dots), `ComposerPanels` (send later, ask the room), `Poll`, `TwoStep`, `Integrations`, `EmojiShelf`, `Shortcuts`; and since then `Thread`, `Voice` (a call) and `VoiceMessage`, `Commands` (the slash menu), `Sections` (of the sidebar), `SecurityLog`, `Statistics`, `Transfers` (exports and imports), `Sheet`, `FileRows`, `FoundList`, and `Site`, the frame of the public pages.
- `api/` - the Go routes: `users`, `account` (resets, confirmation, export, deletion), `profile`, `channels`, `workspace`, `members`, `messages`, `attachments`, `gifs`, `presence`, `admin`, and `realtime.go`, which says who may hold a topic; and what 0.4 added: `keep` (kept, unread, carried, followed), `later`, `polls`, `preview`, `rooms` (how a room rings, quiet hours, groups), `files`, `emoji`, `security` (the second step, the browsers signed in), `sso`, `record` (the record and retention), `integrations` and `middleware` (bots, tokens, webhooks), `calls` (words that call, the letter a day), `push`. And since: `threads`, `voice` and `voicemessages`, `search`, `people`, `audit` (the security log), `policy` and `secondstep` (sessions, passwords, who owes a second step), `sealing`, `storage` and `pictures`, `filewords` (the words inside files), `export`, `import` and `transfer` (a workspace out and in), `claim`, `drafts`, `sections`, `commands`, `statistics`, `letters` and `notify`, `work` (the queue of what is done after a request), `schedule` (what runs on the clock). And from 0.9: `ldap`, `saml` and `backchannel` (the other ways in, and out), `roles` (roles of a workspace's own and room moderators), `roomlinks`, `look` (how piazza looks), `slackfiles`, `adminconfirm` (*Confirm it is you*), `disk` (what an account may put on the disk, and what the disk keeps free), and `demo` with `demoroutes`, the list of what a visitor may call. `perm.go` is the one place a role is read, and a permission decided, `instance.go` what the operator decided, `limit.go` the attempt limits, `tongue.go` the language a page is in, `mail.go` the letters.
- `middleware.ts` - who reaches `/app`, `/settings`, `/admin` and a workspace's pages.
- `db/` - `database/sql` over pgx, and the migrations, which borgo's `migrate` applies.
- `i18n.ts` - the languages, and how a page's is decided: borgo's front, from a person's setting, the cookie, the browser.

What borgo does for piazza beyond the pages and the routes: the sessions and the sign-in, the queue of work and the schedule, the stores of files, the migrations, the attempt limits shared through the database, signing in through a provider (OpenID Connect), sockets, metrics, traces and Web Vitals.
- `access/`, `linkpreview/`, `totp/`, `secondstep/`, `sealed/`, `query/`, `slackhook/`, `voice/`, `thread/`, `webpush/`, `audit/`, `policy/`, `storage/`, `picture/`, `archive/`, `filetext/`, `backup/`, `lang/` - Go packages that stand alone, each with its tests: who may do what and who is in a room, the fetcher of linked pages, RFC 6238, who owes a second step and what stays open to them, the encryption of the secrets the database keeps and of the files where they are kept, what the search box reads and the statement it writes, what a tool posts to a webhook in Slack's format, who may join a call, the rules of a thread, web push, what the security log may hold, how long a session lasts and which passwords are refused, which store the files are kept in (the disk or a bucket) and which keys piazza makes, the small copies of pictures, the readers of a workspace archive and of Slack's, Mattermost's and DiscordChatExporter's exports, what is read out of a pdf, a docx or a text file, a backup sealed with age, and the words of every language for the Go side.
- `lib/` - what the pages share: the formatter and the highlighter, the search box, slash commands, drafts, the languages, uploads, recording, the QR code.
- `locales/` - the words of each language beside English. `scripts/` writes them for both halves at build.
- `e2e/` - the browser tests.
- `deploy/` - the installer, and the backup and restore scripts, which seal a backup before it is written and open it again.
- `probes/` - the checks above, and the ones `ci.yml` runs beside them: `audit`, `data`, `door`, `filewords`, `jobs`, `letters`, `limits`, `own`, `people`, `pictures`, `policy`, `recordings`, `voice`. The top of each file says what it attacks and how the app is started for it.
- `docs/` - for whoever runs it: self-hosting, configuration, hosting for others, [verifying a release](docs/verifying-a-release.md), and [templates](docs/legal/) of the papers a customer may ask for.

## What it does not do

Messages encrypted end to end, or their bodies sealed at rest: search reads them where they are kept, and whoever runs the server can read them. Federation between servers. Calls of more than twelve people, recording a call, and calling from outside the workspace: a call is a mesh between browsers, with no media server. Native apps, or one in a store: the apps on a phone and on a desk are piazza installed from the browser, with no tray icon, and on a desk nothing rings once the browser is closed altogether. More than one instance of the app behind a balancer: presence, the realtime relay and the page cache live in the process. Notifications with every tab closed are checked against the example in the web push standard and, since 0.8, in a browser up to the moment the push service hands the message over; the push services of real browsers, and an iPhone in a hand, are checked by a person before each release: [docs/phone.md](docs/phone.md) lists what.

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
