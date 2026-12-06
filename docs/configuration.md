# Configuration

Everything piazza can be told is an environment variable. With Docker they live in the `.env` beside `docker-compose.yml`; change one and run `docker compose up -d` again. A missing or malformed value stops the boot and is named in the log - nothing is guessed.

`env.ts` is where they are declared, and the Go half reads the same contract.

## Required

| Variable | What it is |
| --- | --- |
| `SESSION_SECRET` | Signs the session cookies. 32 characters or more: `openssl rand -base64 48`. Changing it signs everybody out. |
| `POSTGRES_PASSWORD` | Compose only: the database's password, used by the `db` service and put into `DATABASE_URL` for the app. |
| `DATABASE_URL` | Without compose: `postgres://user:password@host:5432/dbname?sslmode=...`. |

## Where it lives

| Variable | Default | What it does |
| --- | --- | --- |
| `PUBLIC_URL` | unset | The address people reach the instance at, with scheme and no trailing slash: `https://chat.example.com`. Links in emails and the landing page's social card are built from it, and from nothing a request says. **Mail stays off without it.** |
| `SESSION_SECURE` | `0` | `1` behind https: the cookies get the Secure attribute. |
| `PIAZZA_DOMAIN` | unset | Compose, https profile: the domain Caddy gets a certificate for. |
| `PIAZZA_ACCESS_LOG` | `off` | Compose, https profile. `on`: Caddy writes an access log to `/data/logs/access.log` in Caddy's data volume, with each address cut to its network (/24, or /48 for IPv6), what follows a `?` removed from the address and from the `Referer`, and cookies and the `Authorization` header dropped. A new file every day, none kept longer than thirty days. Any other value stops Caddy at start. |
| `PIAZZA_BIND`, `PIAZZA_PORT` | `0.0.0.0`, `3000` | Compose: the interface and port the app is published on. `127.0.0.1` once a proxy is in front. |
| `PIAZZA_IMAGE` | `ghcr.io/luigidavidemicca/piazza:latest` | Compose: the image to run. Pin a version here. |
| `UPLOAD_DIR` | `uploads` (`/data/uploads` in the image) | Where files and profile pictures are kept. A volume. |

## Who may come in

| Variable | Default | What it does |
| --- | --- | --- |
| `SIGNUPS` | `open` | `open`: anybody creates an account. `invite`: only whoever arrives from a live invite link, and one link lets one account in. `closed`: nobody. The first account of an empty instance is always let in. Invites are written by the owners and admins of a workspace, and with `WORKSPACE_CREATION=anyone` every account can open a workspace and be its owner: `invite` then means "friends of friends". Set `WORKSPACE_CREATION=admins` beside it when you alone decide who comes in. |
| `WORKSPACE_CREATION` | `anyone` | `anyone` signed in opens a workspace, or instance `admins` only. |
| `INSTANCE_ADMINS` | unset | Usernames, comma separated, who are instance admins besides the first account. The first account, and anyone made admin from `/admin`, need no entry here. |
| `SIGNUP_DOMAINS` | unset | Comma separated, `example.com,example.org`: the domains an address must be at for a new account, by password or through the provider. Unset, any. Whoever already has an account goes on signing in with their password whatever their address. Through the provider, an account is found by its address the first time, and that first time is refused for an address at another domain. |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | unset | Sign-in through an identity provider that speaks OpenID Connect (Google Workspace, Microsoft Entra, Okta, Keycloak...). On when all three are set, and `PUBLIC_URL` with them: without it the app refuses to start. Register `PUBLIC_URL/api/sso/callback` with the provider as the redirect address. The issuer is written exactly as the provider writes it in its tokens, and is `https`; its tokens must be signed with RS256. Somebody the provider vouches for signs into the account that has their verified address, or gets a new one where `SIGNUPS` is `open`; an address the provider has not verified names no account. An account made this way has no password until its owner sets one from "Forgot your password?". A second step set in piazza is not asked of somebody who came through the provider: there, the second step is the provider's. [Step by step](self-hosting.md#signing-in-through-an-identity-provider). |
| `OIDC_NAME` | `single sign-on` | What the button says after "Continue with". |

## Who runs it

| Variable | What it does |
| --- | --- |
| `OPERATOR_NAME` | Named on the privacy and terms pages as the one responsible for the instance. |
| `OPERATOR_EMAIL` | Where people write: shown on those pages, on About when `OPERATOR_NAME` is set too, and where signing up is closed. It is also the contact a browser's push service is given for this server. |
| `OPERATOR_COUNTRY` | Shown beside the name. |
| `HOSTED` | `1` on an instance open to the public: the landing page says what an account gets (from the limits below) and whom to write to for more. |

## What the server reaches

| Variable | Default | What it does |
| --- | --- | --- |
| `LINK_PREVIEWS` | `true` | Under a link, piazza shows the title and description the linked page declares, fetched once by the server and never by a reader's browser. `false`, and the server reads no page a message links to. Addresses that are not on the public internet - this machine, a private network, a cloud's metadata service - are never fetched, whatever name they hide behind, and only ports 80 and 443 are used. |
| `OUTGOING_HOOKS` | `public` | Where a workspace's outgoing webhooks may post. `public`: addresses on the public internet only, on ports 80 and 443. `any`: private addresses and other ports too. `off`: none can be made, and none is called. A value that is none of the three is refused at boot. See [bots and webhooks](integrations.md#where-it-may-post). |

## Calls

Voice, video and a shared screen, in a conversation face to face or in a room. The browsers of the people in a call connect to each other, every one to every other, and encrypt what they send between themselves (DTLS-SRTP): the server introduces them and receives no sound and no picture. [Self-hosting](self-hosting.md#calls) says what that means for a network, and how to run a relay.

| Variable | Default | What it does |
| --- | --- | --- |
| `VOICE` | `on` | `on` or `off`. Off, nobody sees a way to call, and every call route answers 404. Any other value is refused at boot. |
| `VOICE_MAX` | `6` | How many people one call holds, 2 to 12; outside that the app does not start. One more is refused, and told why. Every browser sends its voice and picture to every other, so the work grows with the square of the people: larger calls need a media server, which piazza does not have. |
| `VOICE_STUN_URLS` | unset | Comma separated, `stun:host:port`. **Unset, no browser asks any server outside the call for anything**: calls then connect between browsers on the same network, and between machines whose addresses reach each other. A STUN server lets a browser behind a home router learn its public address, and learns the address of everybody who calls: naming one, yours or somebody else's, is your decision, and the privacy page then says a STUN server is used. |
| `VOICE_TURN_URLS` | unset | A relay for the calls that cannot connect directly. Comma separated, `turn:host:port`, `turns:host:port`, with `?transport=udp` or `tcp` if you like. Needs `VOICE_TURN_SECRET`; one without the other is refused at boot. |
| `VOICE_TURN_SECRET` | unset | The secret the relay shares with piazza (coturn's `static-auth-secret`), 16 characters or more: `openssl rand -hex 24`. It never reaches a browser. Each person who joins a call is handed a credential made from it - a name that is the hour it stops being good and their user id, and that name signed with the secret (HMAC-SHA1, the "TURN REST API" scheme) - which the relay accepts for six hours. |
| `BORGO_PERMISSIONS_POLICY` | compose: `camera=(self), microphone=(self), display-capture=(self)` | borgo's: the `Permissions-Policy` header. The shipped compose file sets it so that only piazza's own pages may ask for the microphone, the camera and the screen, and nothing embedded in them can. Without compose it is unset, and a browser's defaults apply, which are the same for these three. Calls need nothing added to the Content-Security-Policy: a connection between two browsers is not something `connect-src` governs, and what arrives is played from a stream, not fetched from an address. |

The microphone, the camera and the screen are offered by browsers only on a page served over https (or on `localhost`). On a plain `http://` address a person can join a call and listen, and is told why nobody hears them.

What the server keeps of a call is one row beside the line the call leaves in its room: who started it, when it began and ended, and how many were in it at most. Who else joined is not written. Deleting that line deletes the row. Who is in a call right now is held in memory: a restart ends every call, and each browser says so when it next asks.

Signalling is limited to 300 requests in 10 seconds per person, whatever `RATE_LIMITS` says. Joining is limited to 20 a minute per account, under `RATE_LIMITS`.

Notifications to a closed browser (web push) have no variable: the server makes its key the first time one is needed and keeps it in the database. They work only where piazza is reached over https.

## Mail

On when `SMTP_HOST`, `MAIL_FROM` and `PUBLIC_URL` are all set.

| Variable | Default | What it does |
| --- | --- | --- |
| `SMTP_HOST` | unset | The relay. |
| `SMTP_PORT` | `587` | `465` speaks TLS from the first byte; any other upgrades with STARTTLS when offered. |
| `SMTP_USERNAME`, `SMTP_PASSWORD` | unset | Sent only over an encrypted connection, or to a relay on this machine. |
| `MAIL_FROM` | unset | `piazza <chat@example.com>` or a bare address. |

What mail changes: a forgotten password is reset by letter; a new account is sent a confirmation link and **opens no workspace until it is confirmed** (it can still join one by invite); an invite can be written to an address. A letter that fails to send is logged with its subject and recipient, never its body.

## Limits

`0` means no limit, except for `MAX_UPLOAD_MB`.

| Variable | Default | What it caps |
| --- | --- | --- |
| `MAX_UPLOAD_MB` | `25` | One file. `0` is refused at boot: a file needs a size limit. Above 30, raise `BORGO_MAX_BODY` (bytes; the front reads 32 MB by default) and the proxy's body limit with it: `PIAZZA_MAX_BODY` (`30MB`) with the `https` profile. |
| `MAX_STORAGE_MB` | `0` | The files one workspace keeps. A full workspace takes no more until messages with files are deleted. |
| `MAX_WORKSPACES_PER_USER` | `0` | The workspaces one account owns. Instance admins are exempt. |
| `MAX_MEMBERS` | `0` | The people in one workspace. |
| `RATE_LIMITS` | `1` | The attempt limits below. Off only for tests. The shipped compose file does not pass it to the app: there the limits are on whatever `.env` says. |

### Attempt limits

Counted in the app's memory, per address for whoever is not signed in and per account for whoever is. A restart forgives everybody.

| What | Limit |
| --- | --- |
| Signing in | 10 a minute and 60 an hour, per address |
| Creating an account | 10 an hour, per address |
| Asking for a password reset | 5 an hour per address, 3 an hour per inbox |
| Opening a reset or confirmation link | 30 a minute, per address |
| Messages | 20 in 10 seconds and 1500 an hour, per account |
| Uploads | 40 a minute, per account |
| Reactions, searches, gif searches | 60, 40, 60 a minute, per account |
| Invites, rooms | 40, 30 an hour, per account |
| Workspaces | 5 a day, per account |

Three limits are counted whatever `RATE_LIMITS` says: the codes of a second step at sign-in (6 in 5 minutes per account), the requests of a bot's token (120 a minute per token), and the posts to an incoming webhook (60 a minute per webhook; the 120 a minute per address counted in front of it follow `RATE_LIMITS`).

Behind a proxy the address is the last public one in `X-Forwarded-For`, believed only when the connection comes from a private address: the proxy must write that header from the peer, as the shipped `Caddyfile` does.

## Extras

| Variable | What it does |
| --- | --- |
| `GIPHY_API_KEY` | Switches gif search on. Only the server talks to GIPHY. |
| `GIPHY_API_URL`, `GIPHY_MEDIA_URL` | Where the server asks GIPHY for a search and for a picture. Defaults `https://api.giphy.com` and `https://media.giphy.com/media`; nothing to change outside a test. The shipped compose file does not pass them to the app. |
| `BACKUP_KEEP` | Compose, backup profile: how many nightly dumps, and as many tarballs of the files, are kept. Default 14. `deploy/backup.sh` reads the same name from the shell that runs it. |

borgo's own variables - `PORT`, `BORGO_TRUSTED_PROXIES`, `BORGO_MAX_BODY`, `BORGO_CSP`, `BORGO_METRICS` and the timeouts - are in [its deploy guide](https://github.com/LuigiDavideMicca/borgo/blob/main/docs/deploy.md). From 0.4 the compose file also passes on `BORGO_METRICS_TOKEN`, `BORGO_ACCESS_LOG`, `BORGO_LOG_FORMAT`, `BORGO_SHUTDOWN_DELAY` and `SESSION_SECRET_PREVIOUS` when `.env` sets them; the same guide says what each does.

`PIAZZA_VERSION` is not for `.env`: the Dockerfile sets it in the image - to the tag in a released image, to `dev` in one built by hand - and the app reports it on `/admin` and `/api/instance`. Unset, the app says `0.4.2-dev`.

## The installer

Read by `deploy/install.sh` from the shell that runs it, not from `.env`.

| Variable | Default | What it does |
| --- | --- | --- |
| `PIAZZA_DOMAIN` | unset | First install: the domain to come up on, with https. |
| `PIAZZA_DIR` | `piazza` | The directory the install lives in. |
| `PIAZZA_REF` | the release the script belongs to | The tag the compose file, the Caddyfile and `.env.example` are taken from. |
| `PIAZZA_REPO` | the repository on GitHub, at `PIAZZA_REF` | The address those files are fetched from. |
| `PIAZZA_NO_BACKUP` | unset | `1`: go on with an update even if the database could not be dumped first. When the database is not running nothing is dumped and the update goes on, with a line saying so. |
| `PIAZZA_KEEP` | unset | `1`, on the first run over an install made by an older installer: keep the compose file and the Caddyfile that are there, and write the release's beside them as `.new`. Later runs need no telling: a file edited by hand is kept. |
