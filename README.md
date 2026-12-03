# piazza

Workspace chat you host yourself: rooms, private rooms, direct conversations, presence, search. One Go binary, one Bun server, one Postgres.

It is also a stress test. piazza is built on [borgo](https://github.com/LuigiDavideMicca/borgo) the way a stranger would build on it - from the registry, reading the docs and not the framework's source - to find out what breaks and what is missing when an app has a schema, permissions and a deploy. **[FRICTION.md](FRICTION.md) is the deliverable; the app is the instrument.**

## What it does

- **Workspaces**, any number per person, each with four roles: owner, admin, member, guest. A guest sees the rooms they were let into, and the people in them, and nothing else.
- **Rooms**: public ones every member reads, private ones an admin opens and fills, and conversations face to face. Topics, archiving, a directory.
- **Invites**: single-use links per role, good for a week, revocable.
- **Messages**: `**bold**`, `*italic*`, `~~struck~~`, `` `code` ``, fenced blocks and `>` quotes; answers that quote what they answer; edits; deletion by the author or an admin; pins; any emoji as a reaction; `@mentions` with completion.
- **Files**: paste, drop or pick up to ten per message, 25 MB each. Pictures show inline, gifs move, everything else downloads. A file is as private as the room it was sent in.
- **Gifs**: search through the server (see [gifs](#gifs)), sent as a file of the app's own.
- **Realtime**: messages, edits, reactions, who is writing, unread and mention counts, and who is here, as they happen. A tab that slept asks for what it missed.
- **Search** over exactly the rooms the searcher may read.
- **Profiles**: a picture, a name, a status, a few words; a password change that signs every other browser out.
- **Around it**: `Ctrl K` to go anywhere, drafts kept per room, a line above what is new, browser notifications for mentions and direct messages, a count in the tab's title.

And the three ways a page can be served, in one app: `/` is static (baked by `borgo export`), `/about` is rendered once and shared until its numbers move, everything else is rendered per request behind a session.

## The square

The theme is the village. Every person is a house on the horizon of every page, and their window is lit while they are here. The campanile's clock tells the time on the visitor's wall, and its bell swings when something is said in another room. The colours are one of four hours - *alba*, *giorno*, *tramonto*, *notte* - chosen by the visitor's clock from a script in the document's head, so midnight never paints as noon; the footer of the sidebar pins an hour for whoever prefers one. A face without a picture is a maiolica tile glazed by the person's id.

## Run it

Prerequisites: [Bun](https://bun.sh) >= 1.4, [Go](https://go.dev) >= 1.27, Docker for the database.

```bash
bun install
go mod tidy
docker compose -f docker-compose.dev.yml up -d   # postgres 18 on localhost:5433
bun run dev
```

Open http://localhost:3000. `.env` holds `SESSION_SECRET` (32 characters or more: `openssl rand -base64 48`), `DATABASE_URL` and, for the production compose, `POSTGRES_PASSWORD`. It is gitignored; the app refuses to boot on a malformed value and names it. Migrations in `db/migrations/` run before the port opens.

- `bun run dev` - both halves with watch and fast refresh
- `bun run build`, `bun run start` - the production build, and the server that runs it
- `bun run export` - the static pages into `dist/site/`
- `bun run doctor` - what is wrong with this machine, with a fix beside each line

### Gifs

Search is off until `GIPHY_API_KEY` is set ([developers.giphy.com](https://developers.giphy.com)). Only the server talks to giphy: the browser gets previews from `/api/gifs/...`, and a picked gif is fetched through the app and uploaded like any other file, so a message never points at somebody else's server and the page's content security policy stays `'self'`. Without a key the picker says so; a gif pasted or dropped is sent as a picture either way.

## Deploy

```bash
docker compose up -d --build
```

Postgres 18 on the `pgdata18` volume, attachments and faces on `attachments` (mounted at `/data/uploads`), the app on port 3000 running its own migrations. Serving over https? Uncomment `SESSION_SECURE: "1"`.

Two things to know before more than one instance: presence, the realtime relay and the page cache live in the process, as borgo's do, so a second instance sees none of the first one's sockets.

## Check it

The probes attack a running app from outside, as two or three people and a stranger would:

```bash
bun probes/square.ts      http://localhost:3000   # invites, roles, guests, dms, unread, mentions, files on messages, search, presence
bun probes/faces.ts       http://localhost:3000   # profiles, pictures, passwords and sessions, answers, pins, reactions, gifs
bun probes/identity.ts    http://localhost:3000   # signup refusals, the page guard, csrf
bun probes/attachments.ts http://localhost:3000   # what a file is, who may have it back
bun probes/realtime.ts    http://localhost:3000   # who may hold a topic
```

`realtime`, `square` and `faces` open sockets from bun, which sends no `Origin` a browser would: start the app with `BORGO_WS_ALLOW_NO_ORIGIN=1` for them. The gif checks in `faces` run when the app is started against the stand-in the probe serves (the three variables are at the top of the file).

`bun probes/loc.ts` counts the app's code lines the way FRICTION.md quotes them.

## Layout

- `pages/` - the routes. `index.tsx` static, `about.tsx` cached, `login`, `signup`, `invite/[token]`, `app` (your workspaces), `settings` (you), and under `w/[slug]/`: `c/[channel]` (a room), `rooms`, `people`, `search`.
- `components/` - `Shell` is the frame around every workspace page, `Room` and `Composer` the conversation, `Skyline` the horizon, `EmojiPicker`, `GifPicker`, `ProfileCard`.
- `api/` - the Go routes: `users`, `profile`, `channels`, `members`, `messages`, `attachments`, `gifs`, `presence`, and `realtime.go`, which says who may hold a topic. `perm.go` is the one place a role is read.
- `middleware.ts` - who reaches `/app`, `/settings` and a workspace's pages.
- `db/` - `database/sql` over pgx and a migration runner.
- `public/phase.js` - the hour of the square.
- `probes/` - the checks above.

## What it does not do

Threads, voice and video, link previews, custom emoji, message scheduling, exports, SSO, an account's deletion, email of any kind (invites are links you send yourself), rate limits of its own, and more than one instance. Mobile layouts are written and not yet checked on a phone.

---

borgo is built by [Luigi Micca](https://luigimicca.com).
