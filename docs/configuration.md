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
| `PIAZZA_BIND`, `PIAZZA_PORT` | `0.0.0.0`, `3000` | Compose: the interface and port the app is published on. `127.0.0.1` once a proxy is in front. |
| `PIAZZA_IMAGE` | `ghcr.io/luigidavidemicca/piazza:latest` | Compose: the image to run. Pin a version here. |
| `UPLOAD_DIR` | `uploads` (`/data/uploads` in the image) | Where files and profile pictures are kept. A volume. |

## Who may come in

| Variable | Default | What it does |
| --- | --- | --- |
| `SIGNUPS` | `open` | `open`: anybody creates an account. `invite`: only whoever arrives from a live invite link, and one link lets one account in. `closed`: nobody. The first account of an empty instance is always let in. Invites are written by the owners and admins of a workspace, and with `WORKSPACE_CREATION=anyone` every account can open a workspace and be its owner: `invite` then means "friends of friends". Set `WORKSPACE_CREATION=admins` beside it when you alone decide who comes in. |
| `WORKSPACE_CREATION` | `anyone` | `anyone` signed in opens a workspace, or instance `admins` only. |
| `INSTANCE_ADMINS` | unset | Usernames, comma separated, who are instance admins beside the first account. The first account, and anyone made admin from `/admin`, need no entry here. |

## Who runs it

| Variable | What it does |
| --- | --- |
| `OPERATOR_NAME` | Named on the privacy and terms pages as the one responsible for the instance. |
| `OPERATOR_EMAIL` | Where people write: shown on those pages, on About, and where signing up is closed. |
| `OPERATOR_COUNTRY` | Shown beside the name. |
| `HOSTED` | `1` on an instance open to the public: the landing page says what an account gets (from the limits below) and whom to write to for more. |
| `LINK_PREVIEWS` | `false` and the server reads no page a message links to. On by default: under a link, piazza shows the title and description the linked page declares, fetched once by the server and never by a reader's browser. Addresses that are not on the public internet - this machine, a private network, a cloud's metadata service - are never fetched, whatever name they hide behind. |
| `OUTGOING_HOOKS` | Where a workspace's outgoing webhooks may post: `public` (default) addresses on the public internet only, `any` for private ones too, `off` for none. See [bots and webhooks](integrations.md#where-it-may-post). |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | Sign-in through an identity provider that speaks OpenID Connect (Google Workspace, Microsoft Entra, Okta, Keycloak...). On when all three are set, and `PUBLIC_URL` with them: register `PUBLIC_URL/api/sso/callback` with the provider as the redirect address. The issuer is written exactly as the provider writes it in its tokens, and is `https`. Somebody the provider vouches for signs into the account that has their verified address, or gets a new one where `SIGNUPS` is `open`; an address the provider has not verified names no account. An account made this way has no password until its owner sets one from "Forgot your password?". A second step set in piazza is not asked of somebody who came through the provider: there, the second step is the provider's. |
| `OIDC_NAME` | What the button says after "Continue with". Default `single sign-on`. |
| `SIGNUP_DOMAINS` | Comma separated, `example.com,example.org`: the domains an address must be at for a new account, by password or through the provider. Unset, any. People who already have an account are not affected. |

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

`0` means no limit.

| Variable | Default | What it caps |
| --- | --- | --- |
| `MAX_UPLOAD_MB` | `25` | One file. Above 30, raise `BORGO_MAX_BODY` (bytes; the front reads 32 MB by default) and the proxy's body limit with it: `PIAZZA_MAX_BODY` (`30MB`) with the `https` profile. |
| `MAX_STORAGE_MB` | `0` | The files one workspace keeps. A full workspace takes no more until messages with files are deleted. |
| `MAX_WORKSPACES_PER_USER` | `0` | The workspaces one account owns. Instance admins are exempt. |
| `MAX_MEMBERS` | `0` | The people in one workspace. |
| `RATE_LIMITS` | `1` | The attempt limits below. Off only for tests. |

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

Behind a proxy the address is the last public one in `X-Forwarded-For`, believed only when the connection comes from a private address: the proxy must write that header from the peer, as the shipped `Caddyfile` does.

## Extras

| Variable | What it does |
| --- | --- |
| `GIPHY_API_KEY` | Switches gif search on. Only the server talks to GIPHY. |
| `BACKUP_KEEP` | Compose, backup profile: nightly dumps kept. Default 14. |

borgo's own variables - `PORT`, `BORGO_TRUSTED_PROXIES`, `BORGO_MAX_BODY`, `BORGO_CSP`, `BORGO_METRICS` and the timeouts - are in [its deploy guide](https://github.com/LuigiDavideMicca/borgo/blob/main/docs/deploy.md).
