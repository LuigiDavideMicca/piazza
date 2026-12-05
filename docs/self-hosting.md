# Self-hosting piazza

What you need, the one command, and the four things that come after it: a domain, mail, backups, updates.

## What it takes

- A machine that runs Docker: a small VPS, a mini pc under a desk, a Raspberry Pi 4 or 5 (the image is built for amd64 and arm64). 1 GB of memory is enough for a team; the disk is whatever your files will weigh.
- For https: a domain whose DNS points at the machine, and ports 80 and 443 reachable from the internet.

piazza is three containers: the app (one Go binary answering the port, one Bun process rendering pages behind it), Postgres 18, and - when you ask for https - Caddy in front.

## Install

```bash
curl -fsSL https://raw.githubusercontent.com/LuigiDavideMicca/piazza/main/deploy/install.sh | sh
```

It creates `./piazza/` with `docker-compose.yml`, `Caddyfile` and a `.env` whose `SESSION_SECRET` and `POSTGRES_PASSWORD` it generated, pulls the image and starts everything. Read the script before piping it into a shell if you would rather: it is short.

Open `http://<the machine>:3000` and **create the first account: it is the instance's admin**, and it is let in whatever `SIGNUPS` says.

By hand, the same thing:

```bash
mkdir piazza && cd piazza
curl -fsSLO https://raw.githubusercontent.com/LuigiDavideMicca/piazza/main/docker-compose.yml
curl -fsSLO https://raw.githubusercontent.com/LuigiDavideMicca/piazza/main/Caddyfile
curl -fsSL https://raw.githubusercontent.com/LuigiDavideMicca/piazza/main/.env.example -o .env
# set SESSION_SECRET (openssl rand -base64 48) and POSTGRES_PASSWORD (openssl rand -hex 24) in .env
docker compose up -d
```

## A domain and https

With the DNS already pointing at the machine:

```bash
curl -fsSL .../deploy/install.sh | PIAZZA_DOMAIN=chat.example.com sh
```

or, on an install that exists, set in `.env`:

```ini
PIAZZA_DOMAIN=chat.example.com
PUBLIC_URL=https://chat.example.com
SESSION_SECURE=1
PIAZZA_BIND=127.0.0.1
```

and start with the profile: `docker compose --profile https up -d`. Caddy obtains the certificate and renews it. `SESSION_SECURE=1` marks the cookies Secure; `PIAZZA_BIND=127.0.0.1` stops port 3000 from being reachable around the proxy.

**Behind a proxy of your own** (nginx, Traefik, a tunnel): skip the profile, point the proxy at port 3000, pass WebSocket upgrades on `/ws`, allow request bodies as large as `MAX_UPLOAD_MB`, and write `X-Forwarded-For` and `X-Forwarded-Proto` from the connection rather than passing the client's own. The app counts its attempt limits against the last public address in `X-Forwarded-For`, and believes that header only from a private address.

## Mail

Without mail everything works, and two things are done by hand: a forgotten password is reset with a link the admin writes from `/admin`, and invites are links you send yourself.

With any SMTP relay - a transactional service's free tier, a mailbox you already pay for - set:

```ini
PUBLIC_URL=https://chat.example.com
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USERNAME=...
SMTP_PASSWORD=...
MAIL_FROM=piazza <chat@example.com>
```

Port 465 speaks TLS from the first byte; any other port upgrades with STARTTLS when the relay offers it. Then password resets and address confirmations go by letter, an invite can be written to an address, and **a new account confirms its address before it may open a workspace**. Set up SPF and DKIM for the sending domain as your relay documents, or the letters land in spam.

## Who may come in

```ini
SIGNUPS=invite              # open | invite | closed
WORKSPACE_CREATION=admins   # anyone | admins
```

A server for one team: create your account, open the workspace, set `SIGNUPS=invite` and invite everybody from the People page. Nobody else can make an account, and nobody but you opens a second workspace.

## Backups

Two things hold everything: the database, and the volume with the files.

`docker compose --profile backup up -d` (the installer starts it) writes a compressed dump of the database and a tarball of the files into `./backups/` every night, and keeps the last fourteen of each. That covers every message, account and file, and **not a disk that dies**: `deploy/backup.sh` writes the same two and copies them elsewhere with [rclone](https://rclone.org) when given a destination:

```bash
curl -fsSLO https://raw.githubusercontent.com/LuigiDavideMicca/piazza/main/deploy/backup.sh
sh backup.sh                      # into ./backups
sh backup.sh remote:my-bucket     # and off this machine
# nightly, from cron:
15 3 * * *  cd /srv/piazza && sh backup.sh remote:my-bucket >> backups/backup.log 2>&1
```

Any S3-compatible bucket with a free tier is enough for a team's worth of chat.

**Restore** with `deploy/restore.sh <dump> [files.tar.gz]`. It replaces what the database holds and asks before it does. Try it once on another machine before the day it matters: a backup nobody has restored is a hope.

## Updates

```bash
cd piazza
docker compose --profile backup --profile https pull
docker compose --profile backup --profile https up -d
```

(with the profiles you use). The app runs its own migrations before it opens the port, so there is no other step. Running the installer again does the same and keeps your `.env`. `:latest` is the latest release; to stay on a version, set `PIAZZA_IMAGE=ghcr.io/luigidavidemicca/piazza:0.2` in `.env`, and to run what was merged today, `:edge`. [CHANGELOG.md](../CHANGELOG.md) says what each version changes, and when one needs something from you.

**Going back.** Migrations only go forward: a new version changes the database and no version changes it back. So take a backup before you update - `sh backup.sh`, a few seconds - and that backup is the way back: set `PIAZZA_IMAGE` to the version you were on, run `sh restore.sh` on the dump and the files; what was said in between is lost. An older image started on a database a newer one has migrated does not guess: it refuses to start and names the migrations it does not know, in `docker compose logs app`.

## Looking after it

- `GET /readyz` answers 200 while piazza can do its work, which includes a database that answers, and 503 naming what failed otherwise: point an uptime monitor at it. `GET /healthz` answers 200 while the app's two processes are up and asks nothing else; it is what the container's own health check uses, because restarting the app does not bring a database back.
- `docker compose logs -f app` is where a refused boot explains itself: a missing or malformed variable is named.
- `/admin` shows who is here and what each workspace weighs.
- `BORGO_METRICS=1` exposes `/metrics` in Prometheus format on the public port: only behind a proxy that keeps it private.
- One instance of the app. Presence, the realtime relay, the attempt limits and the page cache live in the process: a second container behind a balancer would see none of the first one's sockets.

## Without Docker

`bun install && bun run build`, then `bun run start` under a supervisor, with a Postgres you run yourself (piazza is developed against 18) and the variables of [configuration](configuration.md) in the environment. [borgo's deploy guide](https://github.com/LuigiDavideMicca/borgo/blob/main/docs/deploy.md) has the systemd unit and the proxy configs.
