# Self-hosting piazza

What you need, the one command, and what comes after it: a domain, mail, who may come in, what the server does by itself, backups, updates.

## What it takes

- A machine that runs Docker: a small VPS, a mini pc under a desk, a Raspberry Pi 4 or 5 (the image is built for amd64 and arm64). [How big a server](sizing.md) has what was measured: 2,200 people connected at once and about 35 messages a second, on 2 cores, with the app under 200 MiB. The disk is whatever your files will weigh.
- For https: a domain whose DNS points at the machine, and ports 80 and 443 reachable from the internet.

piazza is three containers: the app (one Go binary answering the port, one Bun process rendering pages behind it), Postgres 18, and - when you ask for https - Caddy in front. The backup profile, which the installer starts, adds a fourth that writes the nightly backups.

## Install

```bash
curl -fsSL https://raw.githubusercontent.com/LuigiDavideMicca/piazza/main/deploy/install.sh | sh
```

It creates `./piazza/` with `docker-compose.yml`, `Caddyfile` and a `.env` whose `SESSION_SECRET` and `POSTGRES_PASSWORD` it generated, pulls the image and starts everything. Read the script before piping it into a shell if you would rather: it is short.

What it fetches is checked: each file against the `SHA256SUMS` of the release it belongs to, and the image is written in `.env` as `PIAZZA_IMAGE=ghcr.io/luigidavidemicca/piazza@sha256:...`, the digest it pulled, so that what runs is what was checked. With [cosign](https://docs.sigstore.dev/cosign/system_config/installation/) installed it checks `SHA256SUMS` and the image against the signature of piazza's release workflow too ([verifying-a-release.md](verifying-a-release.md)), and changes nothing when either does not match.

Without a domain the app listens on `127.0.0.1:3000`, this machine only: open `http://localhost:3000` there (or through an ssh tunnel, `ssh -L 3000:localhost:3000 the-machine`) and **create the first account: it is the instance's admin**, and it is let in whatever `SIGNUPS` says. To reach it from other machines, give it a domain (below); `PIAZZA_BIND=0.0.0.0` in `.env` opens the port to every address, as plain http, which is for a network of your own and not for the internet - a port docker publishes goes around the machine's firewall.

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
REQUIRE_TWO_STEP=off        # off | admins | everyone
```

A server for one team: create your account, open the workspace, set `SIGNUPS=invite` and invite everybody from the People page. Nobody else can make an account, and nobody but you opens a second workspace.

An invite is worth what its writer is worth today: it lets somebody in only while whoever wrote it is still an admin of that workspace, and one that makes an admin only while its writer is still an owner.

Invites written from 0.6 on are kept as the SHA-256 of their link, never the link: a copy of the database opens no door, and the People page cannot show a link twice. Links written before 0.6 keep working until they expire. With `SIGNUPS=invite`, a link for many people starts at most as many accounts as it lets people in, and belongs to none of them: anybody holding it signs up while it has room.

```ini
SIGNUP_DOMAINS=example.com,example.org
```

limits new accounts to addresses at those domains, by password or through an identity provider. The sign-up page says which they are. Unset, any address will do.

## Signing in through an identity provider

piazza can hand the sign-in to a provider that speaks OpenID Connect: Google Workspace, Microsoft Entra, Okta, Keycloak and the like. Passwords keep working beside it, unless you say otherwise: [only through the provider](#only-through-the-provider).

1. Set `PUBLIC_URL` to the address people reach piazza at. The provider sends them back to it, so it has to be the real one.
2. At the provider, register piazza as a web application - the kind that has a client secret - and give it this redirect address, exactly:

   ```
   https://chat.example.com/api/sso/callback
   ```

   that is, `PUBLIC_URL` followed by `/api/sso/callback`. piazza asks for the scopes `openid email profile`.
3. Put what the provider gave you in `.env`:

   ```ini
   OIDC_ISSUER=https://accounts.example.com
   OIDC_CLIENT_ID=...
   OIDC_CLIENT_SECRET=...
   OIDC_NAME=Example
   ```

   The issuer is written exactly as the provider writes it in its tokens; piazza reads the rest from `/.well-known/openid-configuration` under it. It has to be `https`. `OIDC_NAME` is what the button says after "Continue with"; without it the button says "Continue with single sign-on".
4. `docker compose up -d`. The sign-in and sign-up pages now have the button.
5. Optional, for a provider that speaks back-channel logout (Keycloak, Auth0, Okta, Authentik; not Entra ID): give it `PUBLIC_URL/api/sso/backchannel` as the client's back-channel logout address, and somebody who signs out there, or is disabled there, is signed out of piazza at once. [How it works](directory.md#signed-out-at-the-provider-back-channel-logout).

If the three `OIDC_` values are set and `PUBLIC_URL` is not, the app refuses to start and says so in the log.

What happens to somebody who comes through the provider:

- The provider has to say their address is verified. One it has not verified names no account.
- If an account has that address, they are signed into it, and from then on they are found by who they are at the provider, whatever address they carry later.
- If no account has it, a new one is made only where `SIGNUPS=open` (or on an empty instance, where the first account is always let in). With `invite` or `closed` they are sent back with a line saying so. An invite link does not change this: an invited person makes their account with a password from the link, and can use the provider's button afterwards.
- With `SIGNUP_DOMAINS` set, the first sign-in through the provider is refused for an address at another domain, even if an account with that address already exists.
- An account made this way has no password until its owner sets one from "Forgot your password?", which needs mail.
- A second step set in piazza is not asked of somebody who came through the provider: there, the second step is the provider's to ask. That is `SSO_SECOND_STEP=provider`, the default. With `SSO_SECOND_STEP=piazza`, an account that has a second step here is asked for its code after the provider too, and `REQUIRE_TWO_STEP` applies to whoever comes through the provider as it does to everybody else. piazza does not read what the provider's token says about how somebody signed in there (`amr`, `acr`): with `provider`, make the second step mandatory at the provider itself.

piazza believes a token only if the provider signed it with RS256 or ES256, with a key its discovery document lists. A provider set to sign with another algorithm - HS256 with the client's secret among them - signs nobody in.

The provider can also say who is in a workspace, with which role and in which rooms: from the groups its tokens carry (`OIDC_GROUPS_CLAIM`), over SCIM (`SCIM=on`), or both, and it can be made to vouch for each account again every so often (`OIDC_RECHECK`). [directory.md](directory.md) has the setting up, provider by provider.

### Only through the provider

```ini
SIGNIN=provider
INSTANCE_ADMINS=yourname
```

From then on the provider is the only door. The server refuses, whatever a page or a script asks: a password signs nobody in, makes no account, is not reset by a letter or by a link written from `/admin`, and is not changed from Settings. A browser signed in with a password before is signed out at its next request. New accounts come through the provider, so `SIGNUPS` is `open` (with `SIGNUP_DOMAINS` to keep them to your organisation) or `closed`; `invite` is refused at start, because an invite makes an account with a password.

The accounts `INSTANCE_ADMINS` names are the exception, and the reason to name at least one: on the day the provider is down, or its client secret has expired, they still sign in with their password - and their second step, which they should have - to `/admin`. Each time they do is a line in the log and in the admin log. Give that account a password before you switch, and keep it somewhere that does not depend on the provider. An admin made from `/admin` is not one of them, and a name added to `INSTANCE_ADMINS` takes effect at the next start: whoever holds `.env` holds this door. The sign-in page keeps their form folded away under *Sign-in for the instance's admins*, and says to everybody else that the provider is the way in.

A limit of this release: an account the provider made has no password, and under `SIGNIN=provider` it cannot set one, so the two things Settings asks a password for - changing the address and deleting the account - are not open to it. An instance admin deletes an account from `/admin`. An account that had a password before the switch still confirms those two with it.

## How long somebody stays signed in

```ini
SESSION_LIFETIME=12h   # from signing in
SESSION_IDLE=30m       # without being used; off by default
```

As shipped, a browser stays signed in fourteen days and is never signed out for sitting unused. Shorter values are checked at every request, and a browser whose time is over loses its open sockets within a quarter of a minute. A workspace's owner can ask for less for the people in it, from the workspace's settings, never for more. [Configuration](configuration.md#how-long-somebody-stays-signed-in) has the details, and the password rules are [beside them](configuration.md#passwords).

## What the server does by itself

Three things in 0.4 make the server open connections of its own. (A call is not a fourth: the server opens no connection for one, and tells browsers about no other server unless you named it. See [calls](#calls).) Each can be switched off or narrowed.

**The card under a link.** When a message carries a link, the server fetches that page once and keeps its title, a line of description and the site's name. No reader's browser fetches anything. The address is one a member typed, so it is treated as hostile: only `http` and `https` on ports 80 and 443, no name and password in the address, at most a quarter of a megabyte read, three redirects, two links per message, eight fetches at a time. An address that is not on the public internet - this machine, a private or link-local network, a cloud's metadata service - is never fetched, by any spelling, nor reached by a redirect: what a name resolves to is checked, and that address is the one dialled. The site at the other end sees your server's address and nothing about who reads the room.

```ini
LINK_PREVIEWS=false
```

and the server fetches nothing a message asked for.

**Notifications to a closed browser.** Web push needs nothing configured and no account anywhere. The first time a browser asks, the server makes a key pair, keeps it in the database - sealed, like every secret there, with the [key in `.env`](#the-key-that-is-not-in-the-backup) - and uses it from then on; it is in every database backup, and a restore beside the same `.env` brings it back. Do not delete it: every browser is subscribed under that key, and with a new one no closed browser is reached until its person next opens piazza, when the browser subscribes again by itself. What is sent is encrypted for the one browser it is meant for and goes through that browser's own push service (Google's, Mozilla's, Apple's), so the server needs to reach those over https from where it runs. Browsers allow push only on a page served over https: on a plain `http://` address the switch in Settings says it cannot be done, and notifications keep working while a tab is open. `OPERATOR_EMAIL`, when set, is the address the push service is given for whoever runs this server; otherwise `PUBLIC_URL` is.

**Outgoing webhooks.** An admin of a workspace can have piazza post what is said in a room to an address. `OUTGOING_HOOKS` says where such an address may be: `public` (the default) for the public internet only, with the same checks as the cards; `any` for private addresses too, on a server that belongs to the organisation whose services it calls; `off` for none. [Bots and webhooks](integrations.md) has the rest.

The `.env` the installer wrote before 0.4 has none of these names in it, and the installer keeps an existing `.env` as it is: add the lines you want by hand. `.env.example` lists them, and [configuration](configuration.md) has each of them.

## Calls

People talk aloud in piazza - voice, a camera, a shared screen - in a conversation face to face and in a room. A call is made between the browsers of the people in it: each connects to each of the others, and what they send is encrypted from one browser to the other (DTLS-SRTP). Your server introduces them and carries none of it. It needs no extra port for that, and no extra process.

**What your server learns of a call:** who started it, in which room, when it began and ended, how many people were in it at most - kept beside the line the call leaves in the room, and deleted with it - and, while the call is being set up, the network addresses the browsers tell each other they can be reached at, which pass through the server's memory and are not written down. **What it does not:** the sound, the picture, the screen. Nothing is recorded, by the server or by the page.

**How many.** Six people by default, `VOICE_MAX` up to twelve. In a call of six every browser sends its voice and picture five times; that is what a laptop and a home connection carry. Past twelve a call needs a server that receives everybody's media and forwards it (an SFU). piazza does not have one in this release.

**Https.** Browsers give a page the microphone, the camera and the screen only over https, or on `localhost`. With the `https` profile, or a proxy of your own that passes WebSocket upgrades on `/ws`, nothing else is needed: signalling is ordinary requests to the app and events on the socket it already has. The shipped Caddyfile needs no change.

### Which calls connect

As shipped, **no browser is told about any server outside the call**: not a STUN server, not a relay. Nothing about who calls whom, and from which address, leaves your server and the browsers in the call. The price is that two browsers find each other only where one can reach the other's address directly:

- on the same network - an office, a home, a VPN - always;
- between machines with public addresses, or where one side's router lets the other in (IPv6 without a firewall in the way, a forwarded port): usually;
- between two homes, two mobile networks, or a home and an office behind ordinary NAT: **no**. The two people see each other in the call, "connecting…", and after a few tries the page says their browsers could not reach each other.

Two things widen that, and both are yours to decide.

**A STUN server** tells a browser the public address its router gives it, which is enough for most home routers to let a call through. It sees the address of everybody who joins a call, and nothing else. Public ones exist; naming one tells its owner who uses your server, which is why piazza names none. Your own relay, below, answers STUN too.

```ini
VOICE_STUN_URLS=stun:turn.example.com:3478
```

**A relay (TURN)** carries a call between two browsers that cannot reach each other at all - strict NAT, a network that allows only the web. It carries it encrypted, as the browsers sent it: it sees the two addresses and how much goes through, and cannot hear or see the call. It costs bandwidth: a video call through it is one to three megabits a second for each pair of people.

### A relay of your own: the `voice` profile

The compose file runs [coturn](https://github.com/coturn/coturn) for you. In `.env`:

```ini
# openssl rand -hex 24
VOICE_TURN_SECRET=...
# the name or address browsers reach this machine at
VOICE_TURN_URLS=turn:chat.example.com:3478,turn:chat.example.com:3478?transport=tcp
VOICE_STUN_URLS=stun:chat.example.com:3478
# only where the machine sits behind NAT and does not know its own public address:
# VOICE_TURN_EXTERNAL_IP=203.0.113.7
# the machine's own public addresses: the relay listens and relays on these alone,
# and never relays to them (ip -brief address shows them)
VOICE_TURN_LISTEN_IPS=203.0.113.7,2001:db8:1234::1
```

then `docker compose --profile voice up -d` (with the other profiles you use: `--profile https --profile voice`). The relay and the app are given the same secret from the same line. The app never sends the secret to a browser: whoever joins a call gets a credential made from it that names them and stops working after an hour; a call that goes on is handed a fresh one every 45 minutes, and a browser that has to reconnect asks for a new one.

**Ports to open** on the machine's firewall, and at your provider's:

| Port | For |
| --- | --- |
| `3478` udp and tcp | STUN, and the way onto the relay |
| `49160`-`49200` udp | the relayed calls themselves: two ports for each pair of people relayed. Forty-one ports are about twenty pairs at once; widen the range in `docker-compose.yml` for more |

The relay runs on the host's network (`network_mode: host`), because publishing a range of UDP ports through Docker is slow and hides the addresses the relay must see; that works on Linux, which is where a server runs. It starts only when `VOICE_TURN_SECRET` is set.

A relay is a way out from your machine for whoever holds a credential, and anybody who can sit in a call can get one. So, as shipped, it relays UDP only - what browsers use - and never to a private, loopback, link-local, shared, documentation or reserved address, to a multicast one, to an IPv6 address that stands for an IPv4 one (`::ffff:a.b.c.d`, NAT64, 6to4, Teredo), nor to the addresses in `VOICE_TURN_LISTEN_IPS`; `VOICE_TURN_DENY_IPS` adds your own. It does not say its version, and does not offer the NAT discovery of RFC 5780. The image is coturn 4.19.2, named by digest; versions before 4.13 let an IPv4 address written the IPv6 way past the list of refused peers. **After changing the relay, make a real call through it** - from a phone on a mobile network to a computer on another - before you count on it.

Caddy is not in the path: the relay speaks its own protocol on its own port. A `turns:` address (TURN over TLS, port 5349, for networks that pass only TLS) needs a certificate given to coturn, which the profile does not set up; `turn:...?transport=tcp` on 3478 already passes most firewalls that block UDP.

**Without the relay, and with nothing configured, calls work on the same network and between machines whose addresses reach each other, and fail across ordinary NAT.** Say so to the people you run it for, or run the relay.

To have no calls at all: `VOICE=off`.

## The containers

Each service of the compose file is held to what it needs, and a bug in one of them gets no further than that:

| Service | Capabilities | Writes | Memory (`.env`) | Processes |
| --- | --- | --- | --- | --- |
| app | none | its volumes (`/data/uploads`, `/data/tmp`), `/tmp` and the cache of pages in memory | 1 GB (`PIAZZA_MEMORY`), Go told to give back from 640 MiB (`GOMEMLIMIT`) | 512 |
| db | what its entrypoint takes to become postgres | its volume | 768 MB (`PIAZZA_DB_MEMORY`) | 256 |
| caddy | binding 80 and 443 | its volumes | 256 MB (`PIAZZA_CADDY_MEMORY`) | 128 |
| turn | none | nothing | 256 MB (`PIAZZA_TURN_MEMORY`) | 128 |
| backup | reading the app's files | `./backups`, `/tmp` | 512 MB (`PIAZZA_BACKUP_MEMORY`) | 64 |

None of them may gain a privilege (`no-new-privileges`). Every log is rotated by docker, five files of 50 MB per service. The app's code in the image is root's, so the app reads it and cannot change it. caddy still runs as root inside its container, with one capability and no other: its volumes from before 0.9 are root's, and a caddy of another user would not read the certificates it already has.

caddy and the app share a network of their own, `edge` (`10.213.77.0/29`, caddy at `.6`); the app believes `X-Forwarded-For` from caddy's address and from itself, and from no one else (`BORGO_TRUSTED_PROXIES`). Where that network is taken on the machine, `PIAZZA_EDGE_SUBNET`, `PIAZZA_EDGE_RANGE` (the part docker hands out by itself, `10.213.77.0/30`) and `PIAZZA_EDGE_CADDY` (outside that part) move it. The app's port is published on `127.0.0.1` as shipped (`PIAZZA_BIND`): a port docker publishes goes around the machine's firewall.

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

### Sealed before they leave

From 0.8 `backup.sh` seals both files before it writes them: the dump goes from `pg_dump`, and the tarball from `tar`, through the app's own `backup-seal` into `piazza-<stamp>.dump.age` and `piazza-<stamp>.files.tar.gz.age`, and nothing plain is written on the way. They are [age](https://age-encryption.org) files, written by the specification's own Go implementation: the `age` command opens them on any machine, without piazza.

**Sealed to a key whose secret half is not on the server** - the way to choose. Make one, on the server or anywhere:

```bash
docker compose run --rm --no-deps app ./dist/api backup-key > piazza-backup-key.txt
```

It prints the public half, a long line beginning `age1pq1`: put it in `.env` as `BACKUP_RECIPIENTS=age1pq1...` and `docker compose up -d`. Then **take `piazza-backup-key.txt` off the server** - into a password manager, onto a key that lives in a drawer - and delete it there. The server can seal backups and cannot open them: somebody who breaks into it gets no old backup by it, and the bucket the backups go to holds nothing it can read. The key is a hybrid of ML-KEM-768 and X25519, as age makes them from 1.3, so that a backup recorded today is not opened by a quantum computer later. Several keys, separated by spaces or commas, are each able to open every backup; `age1...` keys from `age-keygen` are taken too, though age does not mix them with post-quantum ones.

**Or with a passphrase**: `BACKUP_PASSPHRASE_FILE`, the path inside the app's container of a file whose first line is it, mounted as `DATA_KEY_FILE` is in [files at rest](files-at-rest.md#the-key-in-a-file). Scrypt, at age's own work factor. The passphrase is on the server, so it keeps a copy that left the machine closed, and not the server itself.

**Without either**, `backup.sh` writes the backup plain, says so, and **does not copy it anywhere**: `BACKUP_ALLOW_PLAIN=1 sh backup.sh remote:...` copies it anyway, for a destination that seals what it is given itself, an [rclone crypt](https://rclone.org/crypt/) remote. A nightly cron line from before 0.8 that copies off the machine stops copying until one of the two is set: the line in `backups/backup.log` says why.

**The nightly profile seals too, from 0.9.** Its container runs piazza's own image, which carries `pg_dump` for Postgres 18 beside `backup-seal`, so that with `BACKUP_RECIPIENTS` or `BACKUP_PASSPHRASE_FILE` set it writes `piazza-<stamp>.dump.age` and `piazza-<stamp>.files.tar.gz.age` every night, as `backup.sh` does, and nothing plain on the way. Without either it writes them plain, as before, and says so in `docker compose logs backup` every night. A setting it cannot seal with - a recipient mistyped, a passphrase file it cannot read - writes nothing that night rather than a plain copy, and the log says why. With a passphrase, mount the file into the `backup` container too, at the same path as into the app's: the `services: backup:` of the override beside `services: app:`. Before 0.9 the profile ran in the Postgres image, which had no way to seal, and the copies it left are still in `./backups`: the log counts them each night, and they are deleted by hand once a sealed backup has been opened - piazza deletes no backup it did not write sealed. Either way its copies stay on the machine; what leaves it goes through `backup.sh`. An update that keeps `PIAZZA_IMAGE` pinned to a version before 0.9 leaves the profile without `pg_dump`, and it writes nothing and says so.

**Restore** with `deploy/restore.sh`. It replaces what the database holds and asks before it does. A sealed backup is opened first, with the key file (`-i`) or the passphrase file (`-p`), and nothing is stopped or replaced until both have opened whole:

```bash
sh restore.sh -i ~/piazza-backup-key.txt backups/piazza-20261216-031500.dump.age backups/piazza-20261216-031500.files.tar.gz.age
```

Without piazza, `age -d -i piazza-backup-key.txt piazza-<stamp>.dump.age > piazza.dump` (age 1.3 or later, for a post-quantum key) gives back the dump `pg_restore` reads. Try a restore once on another machine before the day it matters: a backup nobody has restored is a hope, and a key that opens it is part of the backup.

**With the files in a bucket** (`STORAGE=s3`, below) the two things are the database and the bucket. The nightly profile and `backup.sh` write the dump and no tarball, and say so in their log: the files are not on this machine to put in one. The bucket is backed up the bucket's way - turn on versioning, so that a file deleted or overwritten can be had back for as long as the service keeps old versions, or copy it to a second bucket on a schedule (`rclone sync s3remote:piazza-files backupremote:piazza-files`, or the service's own replication). With a `DATA_KEY` the files in it are sealed, and a copy of them is too. A restore is then the dump, put back with `restore.sh` and no tarball, beside a bucket that holds the files the dump names. A file in the bucket that the dump does not name is litter and harms nothing; a file the dump names and the bucket lacks is a broken picture in a message.

### The key that is not in the backup

A dump holds a few things sealed: the secrets of the authenticator apps, what outgoing webhooks sign with, the keys of web push, and the words read out of files. The tarball of the files, and the bucket, hold them sealed too. They open with one key, and the key is in `.env` - `DATA_KEY`, or `SESSION_SECRET` on an instance that set no `DATA_KEY`, which then seals no file - or in the file `DATA_KEY_FILE` names, and in no backup: whoever gets hold of a dump or a tarball alone gets none of them. Everything else in a dump reads without the key: messages, accounts, and passwords as the hashes they always were - which is why `backup.sh` seals the dump as a whole, with a key of its own.

So a restore needs two things, the dump and the `.env` it was taken under, and they are kept apart on purpose. Copy `.env` once to where the backups are not - a password manager is the right size for it - and again whenever a key in it changes. Restored beside another key, piazza starts and works, and what was sealed is lost: [configuration](configuration.md#the-key-to-what-the-database-keeps-sealed) says what that means for each kind and how each is set right.

**Changing the key**, because it leaked or because it is time:

1. Make a new one: `openssl rand -base64 32`.
2. In `.env`, in one change, move the current key to `DATA_KEY_PREVIOUS` and set the new one as `DATA_KEY`. On an instance that had no `DATA_KEY`, only add `DATA_KEY`: the key derived from `SESSION_SECRET` is still tried by itself.
3. `docker compose up -d`. As it starts the app opens with the old key whatever that key sealed and seals it with the new one, and says how many in `docker compose logs app`: `... sealed again with the current key`. The files are sealed again behind it, a few at a time, as [files at rest](files-at-rest.md#changing-the-key) says.
4. Take `DATA_KEY_PREVIOUS` out at the next change of `.env`, once that line of the log has been seen, `/admin` says the files are sealed with the new key and nothing is still being sealed, and no later line says a value or a file `cannot be opened`. Backups taken before step 3 still need the old key: keep it for as long as you keep them.

A key that leaked together with a dump has given away what that dump held sealed, and changing the key does not take that back: have the second steps set up again and the outgoing webhooks made again.

## Moving a workspace

A backup is the whole server. To move **one workspace** - to another piazza, or into a fresh one on this server - its owner takes its export and an instance admin brings it in.

**The export.** *Workspace settings → Take it with you → Prepare the export*. The server writes it in the background, as a job on the same queue as letters and webhooks (one at a time, up to six hours), and the page offers *Download the export* when it is ready. The link is the owner's alone, works once and for a day, and the file is deleted from the server once it has gone out whole; a download cut off may be started again within the day. `GET /api/w/{workspace}/export` still answers at once for a workspace of up to 20,000 messages and 64 MB of files, for scripts.

It is a zip: `workspace.json` (the rooms - public, private, archived - with who is in each, the people with their role, guests with their last day and whoever is deactivated, the groups, the workspace's own emoji, who may do what, how long things are kept, and from 0.9 what the [identity provider](directory.md) decided: the rules, the owner's word, and the people and groups it holds over SCIM under the ids it knows them by - never a SCIM token, nor its hash, which an owner makes again where the workspace lands), `rooms/<room>.jsonl` (each room's messages, one a line: threads and *also in the room*, reactions, earlier versions, polls with their votes, pins, what was carried in from another room), and `files/` and `emoji/`, the bytes themselves. It holds each person's address, which the pages of a workspace never show its owner: that is how an import finds them again, and it is why the file is to be kept as carefully as the addresses would be. Asking for it is written in the security log.

**What it does not hold: conversations face to face, and between a few people.** They belong to the people in them, as they did in 0.5 - each takes their own from *You → Take your data*. Not an instance admin either: there is no setting that puts them in, because a workspace's export is something its owner takes and carries elsewhere, and the people in a conversation never agreed to that. Moving a whole server, conversations included, is a backup and a restore.

A private room the owner is not in **is** in it: the export is the workspace, for whoever answers for it, and a restore that lost private rooms would not be one.

**Bringing it in.** `/import`, linked from the list of workspaces and from `/admin` for whoever may (`WORKSPACE_IMPORT`: instance admins as it ships). Choose *A workspace exported from piazza*, the zip, a name and an address nobody holds. The archive goes up in pieces of 8 MB and resumes where a dropped connection left it; then the server reads it, in one transaction: the new workspace is there whole, or not at all. The page shows how far it is and, at the end, what came in and what was left out and why.

- **Nothing is written into a workspace that exists.** An import makes the one it fills.
- **People.** Whoever imports owns the new workspace and is themselves wherever the archive has their address. An instance admin's import finds everybody else by address among this server's accounts, with their role, and whoever was deactivated stays so. Somebody with no account here - and, when the importer is not an instance admin, everybody - is given a *placeholder*: what they wrote stays under their name, but nobody signs in to it. It is listed under *People → Deactivated* as brought in by an import; *invite to claim* writes an invite for it (mailed to the address the archive gave, where there is mail), and whoever accepts it, with a new account or one they had, is given what the placeholder held - messages, reactions, rooms, groups, role - and the placeholder goes. A placeholder holds no place against `MAX_MEMBERS`.
- **Limits.** The archive is held to `IMPORT_MAX_MB`, and what it unpacks to to ten times that and 500,000 entries, counted as it is read and not as the zip claims. A file over `MAX_UPLOAD_MB` and the files past `MAX_STORAGE_MB` are left out; the people past `MAX_MEMBERS` come in deactivated. Each is counted in the report.
- **A hostile archive is refused whole**: a name with `..`, an absolute path, a backslash, a name twice, or more unpacked than it says. Nothing is ever unpacked by a name the archive gives.
- Unread marks start from the import: nothing imported is new to anybody, and nobody is rung.
- **Where the archives wait.** The files of the messages are read from and written to wherever the server keeps files - the disk, or the bucket of `STORAGE=s3` - exactly as an upload is. The export being written and the archive being received are not: a zip is read from anywhere in it and an upload grows a piece at a time, neither of which a bucket does. They wait in `transfers/` under `UPLOAD_DIR`, the volume the compose file mounts in either case, for a day at most and an export only until it is downloaded. So an export or an import needs as much free disk as the archive weighs, for that long - on a small disk with files in a bucket, keep `IMPORT_MAX_MB` to what the disk holds.

### From Slack

Slack's export of a workspace (*Workspace settings → Import/Export data → Export* in Slack, a zip with `users.json`, `channels.json` and a folder per channel) comes in the same way: choose *Slack's export of a workspace*. Public channels become rooms, `groups.json` private rooms, and `dms.json` and `mpims.json` conversations between the same people when the export holds them; archived channels are archived rooms. Messages keep their time, their threads (answers sent to the channel too stay in the room as well), their reactions - those with a standard emoji; Slack's own and custom ones are counted and left out - their pins and their *edited* mark. Slack's formatting becomes piazza's, `<@U…>` becomes the person's `@name` here and `<#C…>` the room's `#address`. Slack's owners and admins become admins, its guests guests, and deleted accounts deactivated placeholders; people are found or given placeholders as above, and a bot that posted under a name is a placeholder of that name.

**Files** come when the zip holds them beside the export (`__uploads/<id>/<name>` or `<channel>/attachments/<id>-<name>`, as slackdump writes them), or when the one importing gives a Slack token with `files:read` on the page: the files are then fetched from `https://files.slack.com` only, before the import's transaction begins, each held to `MAX_UPLOAD_MB` and all to `MAX_STORAGE_MB` and the disk's floor, and the token is held in memory until the job takes it and then forgotten - never in the database, the queue or the log. The app's container then needs to reach `files.slack.com` on 443. Otherwise each message that carried a file says so, with its name, and the report counts them. Joins, leaves and topic changes Slack wrote by itself are left out and counted.

### From Mattermost and Discord

Mattermost's bulk export (`mmctl export create`, a zip with `import.jsonl` and `data/`) and a Discord server exported by DiscordChatExporter as JSON (zipped as written, with `--media` for the files) come in the same way, choosing their source on the page; one team or one server per import, named on the page or chosen by the reader. A Mattermost export is spooled once beside the archive in `transfers/` while it is read: it needs about as much free disk again as its `import.jsonl` weighs. [docs/moving-in.md](moving-in.md) says what comes across from each, and what does not.

## Updates

```bash
cd piazza
docker compose --profile backup --profile https pull
docker compose --profile backup --profile https up -d
```

(with the profiles you use). The app runs its own migrations before it opens the port, so there is no other step - except when a release adds settings: the compose file names each variable it passes to the app, so an old `docker-compose.yml` hands a new image none of the new ones. 0.4 is such a release. Take its `docker-compose.yml`, or let the installer do it.

What the database has seen, and what an image would apply, is asked of the image itself, without starting the app:

```bash
docker compose run --rm app ./dist/api migrate status
docker compose run --rm app ./dist/api migrate up --dry-run
```

`status` lists every migration and when it ran, and exits `1` when the app would refuse the database: one a newer piazza applied, or a file changed after it ran. From 0.8 each migration is recorded with a checksum of its file - the first start of 0.8 writes them for the ones that ran before - and a database whose history no longer matches is refused by name.

Running the installer again is the other way to update, and it is more careful:

- **It backs up first.** The database is dumped into `backups/piazza-before-<release>-<date>.dump`, and nothing is changed if the dump fails; `PIAZZA_NO_BACKUP=1` lets the update go on without one. The files are put beside it as `backups/piazza-before-<release>-<date>.files.tar.gz` when the app container is running; when it is not, the installer says that only the database was put aside and goes on. All of this happens only while the database container is running: if it is not, the installer says nothing was put aside and updates anyway.
- **It keeps your `.env`** as it is.
- **It keeps a compose file or a Caddyfile you edited.** The installer remembers, in `.piazza/`, a fingerprint of each file as it wrote it. A file that is still as the installer left it is replaced with the release's. One that was changed by hand stays, the release's is put beside it as `docker-compose.yml.new` or `Caddyfile.new`, and the installer names both at the end: compare them, because a release may name settings the old file does not pass to the app.
- **The first run of this installer over an older install** finds no fingerprint, so it cannot tell an edited file from an old one. It replaces the file and keeps the one that was there as `docker-compose.yml.before-v0.5.0` (or `Caddyfile.before-v0.5.0`). If you did edit them and want yours kept in place, run it with `PIAZZA_KEEP=1`: yours stay, and the release's are written as `.new`.

```bash
curl -fsSL https://raw.githubusercontent.com/LuigiDavideMicca/piazza/main/deploy/install.sh | PIAZZA_KEEP=1 sh
```

`:latest` is the latest release; to stay on a version, set `PIAZZA_IMAGE=ghcr.io/luigidavidemicca/piazza:0.4` in `.env`, and to run what was merged today, `:edge`. [CHANGELOG.md](../CHANGELOG.md) says what each version changes, and when one needs something from you.

**Going back.** Migrations only go forward: a new version changes the database and no version changes it back. So take a backup before you update - `sh backup.sh`, a few seconds - and that backup is the way back: set `PIAZZA_IMAGE` to the version you were on, run `sh restore.sh` on the dump and the files; what was said in between is lost. An older image started on a database a newer one has migrated does not guess: it refuses to start and names the migrations it does not know, in `docker compose logs app`. A stop gives the work in flight - a letter going out, an export being written - `BORGO_SHUTDOWN_TIMEOUT` to finish, and what does not is taken up by the next start: nothing waiting is lost to an update.

## Files in a bucket

As shipped the files - attachments, faces, a workspace's emoji, the small copies of pictures - are in the `attachments` volume. A server with little disk can keep them in a bucket of any service that speaks S3 instead: AWS, Hetzner, Scaleway, Backblaze B2, Cloudflare R2, a MinIO or a Garage of your own.

**The bucket stays private.** piazza signs its own requests (AWS Signature Version 4, with the keys you give it) and streams every file to the browser itself, after the same check as on the disk: who may read the room, whether they are still in the workspace. No address that works without piazza is ever handed out, and no file is written with a public ACL. Make the bucket private, and give piazza keys that can read, write and delete in that bucket and nothing else. At each start the log says where the files are, and warns when the bucket lists its contents to anybody or is reached over plain http on a public network.

```bash
# .env
STORAGE=s3
S3_ENDPOINT=https://fsn1.your-objectstorage.com   # the service's address, without the bucket
S3_BUCKET=piazza-files
S3_REGION=fsn1                                    # what the service calls it; us-east-1 when it does not care
S3_ACCESS_KEY_ID=...
S3_SECRET_ACCESS_KEY=...
# S3_PREFIX=piazza          a folder of the bucket, when it holds other things
# S3_PATH_STYLE=true        MinIO, Garage and most services that are not AWS
```

With `STORAGE=s3` and one of the endpoint, the bucket or the two keys missing, the app refuses to start and names what is missing. A bucket that does not answer at the start is said in the log and does not stop it: uploads then fail and say so to whoever tries.

**Moving the files of a running instance.** The files already in the volume are copied with the app's own binary, which reads the same `.env`; nothing is deleted from the volume:

```bash
# 1. with .env still saying STORAGE=disk, add the S3_ settings and STORAGE=s3 to it,
#    and copy while the app goes on: this takes as long as the files take to upload
docker compose run --rm --no-deps app ./dist/api move-files
# 2. stop the app, copy what was uploaded meanwhile (a file already there with the
#    same size is passed over, so this pass is short), and start it on the bucket
docker compose stop app
docker compose run --rm --no-deps app ./dist/api move-files
docker compose up -d
```

`move-files` says how many it copied and how many were there already, and can be run again after it was cut short. Once the app has been seen working - an old picture opens, a new one is sent - the volume can be emptied (`docker compose run --rm --no-deps app sh -c 'rm -rf /data/uploads/*'`) or removed. Going back to the disk is the same the other way round, with the service's own tools (`rclone copy`), into the volume, keeping the same names. Without Docker the binary is `dist/api` in the checkout, run with the same environment as the app.

What a bucket costs in requests: an upload is one write, a picture's small copies two more; each file opened in a browser is one look at its size and one read (more for a video that is skipped through). Deleting a room deletes its files in the background, three requests a file.

## Pictures

A picture sent to a room is shown from a small copy of itself, at most 640 pixels on its longer side, and the lists of files from one of 160: on a phone that scrolls through a room, a few tens of kilobytes each instead of the photograph. The lightbox and the download are the picture as it was sent. The copies are made by the work queue just after the upload (one picture at a time: a large one takes a few hundred megabytes for a moment) in pure Go - jpeg, png, gif (its first frame) and webp - turned upright as the camera said, and with **none of the original's metadata: no place it was taken, no camera, no time**. A gif in a room is shown as itself, because it may move. Pictures sent before 0.6 get their copies from a backfill that starts by itself after the update, fifty at a time behind the new ones.

A picture of more than 50 megapixels is never decoded, by the server or by the browsers of the room: its size is read from its header, and it is shown as a file to download. The copies are not counted in `MAX_STORAGE_MB`.

## Looking after it

**The security log** is on the admin page, under *Security log*: every sign-in and failed one, what changed on accounts, keys and workspaces, and what you and the other admins did, with the network each came from and the browser's family, filtered by kind and day and downloaded as CSV or JSON. It is kept a year; `SECURITY_LOG_DAYS` changes that. [The security log](security-log.md) says what it holds and what it never does.

**Statistics** are on the admin page too, under *Statistics*: messages and how many people wrote them, files and their size, voice messages, calls and accounts, by day or by week, and by workspace, with CSV. They are counts, never of one person, and a room on a day where fewer than three people wrote is held back, and left out of every total (`STATS_MIN_COUNT`). They are counted every hour into two small tables, and an upgraded server counts its last two years at its first start: on a big one, that first count takes a while, in the background. Each workspace's owners and admins read their own workspace's under *Statistics* in its sidebar.

- `GET /readyz` answers 200 while piazza can do its work, which includes a database that answers, and 503 naming what failed otherwise: point an uptime monitor at it. `GET /healthz` answers 200 while the app's two processes are up and asks nothing else; it is what the container's own health check uses, because restarting the app does not bring a database back.
- `docker compose logs -f app` is where a refused boot explains itself: a missing or malformed variable is named.
- `/admin` shows who is here and what each workspace weighs, and which version is running. The version is the tag the image was built from, so the page and the image cannot disagree; an `:edge` image says `edge-` and its commit, an image built by hand says `dev`, and the app run from a checkout without Docker says `0.5.0-dev`.
- **Work done after a request** - letters, notifications to closed browsers, posts to outgoing webhooks, the cards under links - is written to the database first, in the `jobs` table, and done from there. A relay that is down, a push service that answers `503`, an address that times out: each is tried again, later each time (a letter for up to two hours, a webhook for up to three quarters of an hour, a push for a few minutes), and a restart or an update loses none of it - what was running when the app was stopped is put back and done after the start. What fails every time, or is refused for good, is *given up*: `/admin`, under *Work*, counts each kind by what it is doing and lists what was given up with the reason, with addresses and anything that looks like a token cut out; *retry* gives one all its tries again, *throw away* removes it. Nothing a job carries is shown there. Done jobs are kept a week (so that the same event is never done twice), given up ones thirty days; a letter's text is kept sealed, like every secret in the database, and gone once it is sent. Nothing to set. Letters are not tried again after the relay refuses an address for good (a `5xx`), and a letter may arrive twice if the relay took it and the answer was lost: the two then carry the same `Message-ID`.
- Somebody who lost both the phone and the ten codes of their second step cannot sign in. An instance admin can take the step off their account - the app's code and every passkey with it - and the password is the door again. On `/admin`, an account with a second step has the button *second step off*. It is written in the admin page's record.
- From 0.9, what an instance admin does to somebody else's account on `/admin` - the second step off, a reset link, a suspension, a deletion, the admin flag given or taken - first asks the admin to show again that it is them: their password, and their code where their second step is an authenticator app. It holds for ten minutes on that browser; a sign-in of the last ten minutes counts (the way for an admin whose second step is a passkey, or who signs in through the provider). The account is sent a letter saying what was done and by whom. Another instance admin's account is reached only by an admin `INSTANCE_ADMINS` names, and an account named there by nobody from the page. A stolen admin cookie is no longer every account on the server.
- `BORGO_METRICS=1` exposes `/metrics` in Prometheus format on the app's port. With `BORGO_METRICS_TOKEN` set it answers only a request that carries the token as `Authorization: Bearer`. Without one it answers a request that reached the port itself and 404s one that came through a proxy such as the shipped Caddy: on a port published to the internet (`PIAZZA_BIND=0.0.0.0`) that is everybody, so set the token there. From 0.9 piazza adds its own counters beside borgo's: `piazza_messages_total` (messages a second is its rate), `piazza_room_deliveries_total` and `piazza_room_delivery_microseconds_total` (the rate of the second over the rate of the first is the mean time from a message stored to its room's delivery, in microseconds; a busy room's batch then waits up to 100 ms more), `piazza_room_messages_batched_total`, and per kind of job (`mail`, `push`, `webhook`, `preview`, `thumb`, `words`, `seal_files`, `import`, `export`) `piazza_job_<kind>_enqueued_total`, `_runs_total`, `_failed_total` and `_run_milliseconds_total` - an import's or an export's duration is the run's. A kind whose enqueued count runs ahead of its runs is falling behind.
- One instance of the app. Presence, the realtime relay, the attempt limits and the page cache live in the process: a second container behind a balancer would see none of the first one's sockets. (The work in the `jobs` table is the exception: two processes on one database never take the same job.)

## Without Docker

`bun install && bun run build`, then `bun run start` under a supervisor, with a Postgres you run yourself (piazza is developed against 18) and the variables of [configuration](configuration.md) in the environment. [borgo's deploy guide](https://github.com/LuigiDavideMicca/borgo/blob/main/docs/deploy.md) has the systemd unit and the proxy configs.
