# Configuration

Everything piazza can be told is an environment variable. With Docker they live in the `.env` beside `docker-compose.yml`; change one and run `docker compose up -d` again. A missing or malformed value stops the boot and is named in the log - nothing is guessed.

`env.ts` is where they are declared, and the Go half reads the same contract.

## Required

| Variable | What it is |
| --- | --- |
| `SESSION_SECRET` | Signs the session cookies. 32 characters or more: `openssl rand -base64 48`. Changing it signs everybody out - and, on an instance with no `DATA_KEY`, strands [what the database keeps sealed](#the-key-to-what-the-database-keeps-sealed) unless the old value goes into `SESSION_SECRET_PREVIOUS`. |
| `POSTGRES_PASSWORD` | Compose only: the database's password, used by the `db` service and put into `DATABASE_URL` for the app. |
| `DATABASE_URL` | Without compose: `postgres://user:password@host:5432/dbname?sslmode=...`. |

## The key to what the database keeps sealed

Some things piazza must be able to read back, so a hash will not do: the secret an authenticator app shares for the second step, what an outgoing webhook signs its posts with, the server's own web push key, and what each browser gave to be written to. They are sealed in the database (AES-256-GCM, each value for its own column and row), and the key is here, in the environment. A dump of the database, a backup or a replica does not yield them without it.

| Variable | Default | What it does |
| --- | --- | --- |
| `DATA_KEY` | unset: derived from `SESSION_SECRET` | The key. 32 bytes or more, written in hex or base64: `openssl rand -base64 32`. One that is shorter, or neither hex nor base64, stops the boot and is named in the log. The installer writes one into a new `.env`. |
| `DATA_KEY_PREVIOUS` | unset | The keys that sealed before `DATA_KEY`, comma separated. What one of them sealed is still opened, and none of them seals. Held to the same rule as `DATA_KEY`. |
| `DATA_KEY_FILE` | unset | The key in a file instead of in the environment: a secret mounted into the container (`/run/secrets/piazza_data_key`), which `docker inspect`, a crash report or a process the app starts does not show. Its first line is the key; each line after it is a previous key, as `DATA_KEY_PREVIOUS` is. Lines that are empty or begin with `#` are passed over. Set together with `DATA_KEY`, the boot is refused; a file other accounts of the machine may read is said in the log. |

**With a `DATA_KEY` the files are sealed too**, where they are kept, on the disk or in the bucket: attachments, their small copies, faces, emoji, the files a legal hold keeps, and the words read out of files for search. [Files at rest](files-at-rest.md) says how, what is sealed again when the key changes, and what the server still sees. The key derived from `SESSION_SECRET` never seals a file: it is replaced with the cookies' key, and a file must not be stranded with it.

**With nothing set, nothing has to be.** An instance without `DATA_KEY` seals with a key derived from `SESSION_SECRET` (HKDF-SHA256, under a label of its own: it is not the key that signs the cookies) and says so in one line of the log at each start. An instance that upgrades from before 0.5 starts as it is: as it boots, it seals what it finds plain, a batch at a time, and says how many in the log.

**Set one anyway.** While the key comes from `SESSION_SECRET`, that variable holds two things: replacing it without putting the old value in `SESSION_SECRET_PREVIOUS` no longer only signs everybody out, it strands what was sealed. Add a `DATA_KEY` to `.env` and start again: what the old key sealed is opened with it one last time and sealed with the new one, at that start, and from then on `SESSION_SECRET` is only what signs cookies.

**What losing the key means.** Without the key a value was sealed with - `DATA_KEY` changed with the old one left out of `DATA_KEY_PREVIOUS`, a `.env` lost, a dump restored beside another `.env` - the value is not read again, by anybody:

- an account with a second step is not let in with the app's code. A recovery code still works, and an instance admin can take the second step off from `/admin`; the person then sets it up again.
- an outgoing webhook posts nothing. Remove it and make it again; the receiver gets a new secret.
- no closed browser is reached until its person next opens piazza with notifications on, when the browser subscribes again. The server's own push key is not replaced by itself: delete its row (`delete from instance_secrets where name = 'vapid'; delete from push_subscriptions;`) and start again for a new one.

- a file sealed with it is not shown: a picture is broken, a download answers that the file could not be read. The words read out of it are not found.

Each of these is one line in the log that names what did not open and on which row or file, never the value. Nothing else is touched: messages, passwords and sessions do not depend on this key, and the app starts and runs.

Changing the key without losing anything is in [self-hosting](self-hosting.md#the-key-that-is-not-in-the-backup).

## Where it lives

| Variable | Default | What it does |
| --- | --- | --- |
| `PUBLIC_URL` | unset | The address people reach the instance at, with scheme and no trailing slash: `https://chat.example.com`. Links in emails and the landing page's social card are built from it, and from nothing a request says. **Mail stays off without it.** Passkeys are made for its host name, and are off without it or where it is a bare address such as `http://10.0.0.5`: a passkey needs a name. Changing the name later leaves every passkey made for the old one unusable: people sign in with the password and make new ones. |
| `SESSION_SECURE` | `0` | `1` behind https: the cookies get the Secure attribute. |
| `PIAZZA_DOMAIN` | unset | Compose, https profile: the domain Caddy gets a certificate for. |
| `PIAZZA_ACCESS_LOG` | `off` | Compose, https profile. `on`: Caddy writes an access log to `/data/logs/access.log` in Caddy's data volume, with each address cut to its network (/24, or /48 for IPv6), what follows a `?` removed from the address and from the `Referer`, and cookies and the `Authorization` header dropped. A new file every day, none kept longer than thirty days. Any other value stops Caddy at start. |
| `BORGO_NOINDEX` | unset | `1`: no search engine is asked to list this instance. Every answer carries `X-Robots-Tag: noindex, nofollow` and `/robots.txt` disallows everything, whatever `public/robots.txt` says. For a server that is a family's or a company's and nobody else's. From 0.7. |
| `PIAZZA_BIND`, `PIAZZA_PORT` | `127.0.0.1`, `3000` | Compose: the interface and port the app is published on. From 0.9 this machine only, as shipped: caddy reaches the app on the compose network, and a port docker publishes goes around the machine's firewall. `0.0.0.0` opens it to every address, as plain http - for a network of your own. Before 0.9 the default was `0.0.0.0`; an `.env` that sets it keeps what it says. |
| `PIAZZA_IMAGE` | `ghcr.io/luigidavidemicca/piazza:latest` | Compose: the image to run. Pin a version here. |
| `UPLOAD_DIR` | `uploads` (`/data/uploads` in the image) | Where files and profile pictures are kept with `STORAGE=disk`. A volume. |

## Where the files are

| Variable | Default | What it does |
| --- | --- | --- |
| `STORAGE` | `disk` | `disk`: in `UPLOAD_DIR`. `s3`: in a bucket of any service that speaks S3, which stays private - piazza streams every file itself, after the same check as on the disk. Anything else stops the boot. [Files in a bucket](self-hosting.md#files-in-a-bucket) says how to move the files of a running instance, and what to back up. |
| `S3_ENDPOINT` | unset | The service's address with its scheme and without the bucket: `https://s3.eu-central-1.amazonaws.com`, `http://minio:9000`. Needed with `STORAGE=s3`. |
| `S3_BUCKET` | unset | The bucket. Needed with `STORAGE=s3`. A name with dots needs `S3_PATH_STYLE=true` over https. |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | unset | The keys piazza signs its requests with. Needed with `STORAGE=s3`; give it keys that reach this bucket and nothing else. The secret never leaves the app: it is not sent, logged or shown. |
| `S3_REGION` | `us-east-1` | What the service calls the bucket's region; part of every signature. |
| `S3_PREFIX` | unset | A folder of the bucket the files go in, when the bucket holds other things: `piazza`. |
| `S3_PATH_STYLE` | `false` | `true`: the bucket is in the path (`endpoint/bucket/key`), as MinIO, Garage and most services that are not AWS want. `false`: in the host name (`bucket.endpoint/key`). |

## Who may come in

| Variable | Default | What it does |
| --- | --- | --- |
| `SIGNUPS` | `open` | `open`: anybody creates an account. `invite`: only whoever arrives from a live invite link, and one link lets one account in. `closed`: nobody. The first account of an empty instance is always let in. Invites are written by the owners and admins of a workspace, and with `WORKSPACE_CREATION=anyone` every account can open a workspace and be its owner: `invite` then means "friends of friends". Set `WORKSPACE_CREATION=admins` beside it when you alone decide who comes in. |
| `WORKSPACE_CREATION` | `anyone` | `anyone` signed in opens a workspace, or instance `admins` only. |
| `WORKSPACE_IMPORT` | `admins` | Who may bring a workspace in from an archive - one piazza exported, Slack's export, Mattermost's bulk export or DiscordChatExporter's of a Discord server - at `/import`: instance `admins`, or `creators`, whoever may open a workspace (`WORKSPACE_CREATION`, `MAX_WORKSPACES_PER_USER` and a confirmed address apply). An instance admin's import finds the people it names among this server's accounts by their address and puts them in the new workspace; anybody else's finds only themselves, and gives everybody else an account to be claimed by an invite: an import is not a way to put somebody's account somewhere, nor to make it seem to have written anything. Any other value is refused at boot. [Moving a workspace](self-hosting.md#moving-a-workspace). |
| `INSTANCE_ADMINS` | unset | Usernames, comma separated, who are instance admins besides the first account. The first account, and anyone made admin from `/admin`, need no entry here. From 0.9 the admins named here are the only ones who may act from `/admin` on another instance admin's account (take the second step off, write a reset link, suspend, delete, take the flag); and nobody acts there on an account named here: it is changed in this file. |
| `SIGNUP_DOMAINS` | unset | Comma separated, `example.com,example.org`: the domains an address must be at for a new account, by password or through the provider. Unset, any. Whoever already has an account goes on signing in with their password whatever their address. Through the provider, an account is found by its address the first time, and that first time is refused for an address at another domain. |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | unset | Sign-in through an identity provider that speaks OpenID Connect (Google Workspace, Microsoft Entra, Okta, Keycloak...). On when all three are set, and `PUBLIC_URL` with them: without it the app refuses to start. Register `PUBLIC_URL/api/sso/callback` with the provider as the redirect address, and, from 0.9, `PUBLIC_URL/api/sso/backchannel` as its back-channel logout address where it has one ([directory.md](directory.md#signed-out-at-the-provider-back-channel-logout)). The issuer is written exactly as the provider writes it in its tokens, and is `https`; its tokens must be signed with RS256 or ES256. The client's secret is sent in the `Authorization` header, as the standard's default, unless the provider says it takes it only in the form. Somebody the provider vouches for signs into the account that has their verified address, or gets a new one where `SIGNUPS` is `open`; an address the provider has not verified names no account. From 0.9 an account found by its address is linked to the provider's person only once that address was confirmed here (or the account is one nobody has used: no password, never signed in), and linking signs every other browser of the account out; otherwise the sign-in page says the address was never confirmed, and a reset link to it confirms it. An account made this way has no password until its owner sets one from "Forgot your password?". Whether a second step set in piazza is asked of somebody who came through the provider is `SSO_SECOND_STEP`'s to say, below. [Step by step](self-hosting.md#signing-in-through-an-identity-provider). |
| `OIDC_NAME` | `single sign-on` | What the button says after "Continue with". |
| `OIDC_SCOPES` | unset | What else is asked of the provider beside `openid email profile`, separated by spaces: `groups` for a provider that sends the groups only when asked for them (Okta). |
| `OIDC_GROUPS_CLAIM` | unset | The claim of the provider's token that says which groups somebody is in: `groups` (Okta, Authentik, Keycloak with a group mapper, Entra's group ids), `roles` (Entra's app roles), or a path into an object, `realm_access.roles`. Unset, piazza reads no groups at a sign-in, and a workspace's rules act on what its provider says over SCIM alone. Set, the provider's groups are trusted to place people in the workspaces whose admins wrote rules for them, and the groups somebody is in are kept with their account until their next sign-in. A token without the claim changes nothing: what the last one said is kept. Entra sends a note instead of the groups when somebody is in more than 200: piazza does not follow it, and keeps what it knew. Needs the provider. [directory.md](directory.md) |
| `OIDC_RECHECK` | `off` | How long a sign-in through a provider - OIDC, SAML or LDAP - vouches for an account: `12h`, `7d`, at least `1h`. Past it, the account is signed out of every browser and socket, and its tokens of its own open nothing, until it signs in through the provider again - and an account the provider no longer knows never will. Use it with `SIGNIN=provider`: with passwords open, a password sign-in of such an account is let in and signed out again within the minute. `off`: a sign-in vouches for as long as its session lasts, as before 0.8. Needs the provider. [directory.md](directory.md#the-provider-vouches-for-a-while) |
| `LDAP_URL` | unset | Sign-in with the name and password people have in the organisation's directory: OpenLDAP, Active Directory, FreeIPA. On when `LDAP_URL` and `LDAP_USER_BASE` are set. `ldaps://dc.example.com:636`, or `ldap://dc.example.com:389` with `LDAP_STARTTLS=true`; plain `ldap://` is refused at boot unless `LDAP_INSECURE=true`, for a lab, since the password would cross the network as it was typed. The directory checks the password; piazza keeps neither it nor a hash of it. Step by step: [ldap-and-saml.md](ldap-and-saml.md) |
| `LDAP_STARTTLS`, `LDAP_INSECURE` | `false` | StartTLS on an `ldap://` address; or none at all, for a lab. |
| `LDAP_CA_FILE` | unset | A PEM file of the CA that signed the directory's certificate, where the system does not trust it already (an internal CA, Active Directory Certificate Services). The certificate is always checked, and its name against the host of `LDAP_URL`. |
| `LDAP_BIND_DN`, `LDAP_BIND_PASSWORD`, `LDAP_BIND_PASSWORD_FILE` | unset | The service account people are searched for with, and its password or a file holding it. Unset, the search is anonymous. A read-only account is enough. |
| `LDAP_USER_BASE`, `LDAP_USER_FILTER` | unset, `(uid={username})` | Where people are, and how one is found by the name typed, `{username}` escaped as RFC 4515 says: `(sAMAccountName={username})` or `(userPrincipalName={username})` for Active Directory. A filter that finds two people signs in neither. |
| `LDAP_USERNAME_ATTRIBUTE`, `LDAP_EMAIL_ATTRIBUTE`, `LDAP_NAME_ATTRIBUTE` | `uid`, `mail`, `cn` | What is read of the person: a name the account here is made from, the address (required: somebody the directory keeps no address for is refused), and the name shown (`displayName` on AD). |
| `LDAP_ID_ATTRIBUTE` | unset | What stays the same when somebody is renamed or moved, which the account is found by from the second sign-in on. Unset, `entryUUID` (OpenLDAP), `objectGUID` (AD), `ipaUniqueID` (FreeIPA) or `nsUniqueId` (389 DS), whichever the directory has; the DN where none is. |
| `LDAP_GROUP_ATTRIBUTE`, `LDAP_GROUP_BASE`, `LDAP_GROUP_FILTER`, `LDAP_NESTED_GROUPS`, `LDAP_GROUP_NAME` | unset, unset, unset, `false`, `cn` | The groups a workspace's rules read: the attribute of the person that lists them (`memberOf`), a search under `LDAP_GROUP_BASE` by `LDAP_GROUP_FILTER` (`(member={dn})`, `(uniqueMember={dn})`, `(memberUid={username})`), or with `LDAP_NESTED_GROUPS=true` Active Directory's groups within groups. A group is named to the rules by its `cn` or by its whole `dn`. Unset, no groups are read. [directory.md](directory.md) |
| `LDAP_NAME` | `directory account` | What the sign-in page calls the directory's accounts: "Sign in with your *directory account*". |
| `SAML_IDP_METADATA_URL`, `SAML_IDP_METADATA_FILE` | unset | Sign-in through a SAML 2.0 identity provider (Microsoft Entra ID, Okta, Keycloak, ADFS, Google Workspace): its metadata, by an `https://` URL read when first needed and every day after, or a file. `PUBLIC_URL` with it, or the app refuses to start. The provider is told of piazza by `PUBLIC_URL/api/saml/metadata`: entity ID that address, answers to `PUBLIC_URL/api/saml/acs`. Every answer must be signed by the provider (the Response or the assertion), by SHA-256 or better. [ldap-and-saml.md](ldap-and-saml.md) |
| `SAML_METADATA_INSECURE` | `false` | The metadata URL may be plain `http://`: a lab only, since whoever sits on the network would name the certificate that signs everybody in. |
| `SAML_SP_KEY_FILE`, `SAML_SP_CERT_FILE` | unset | piazza's own RSA key (2048 bits or more) and certificate, PEM: requests to the provider are signed with it, and the provider may encrypt its assertions to it. The certificate is in piazza's metadata. |
| `SAML_NAME` | `SAML single sign-on` | What the button says after "Continue with". |
| `SAML_EMAIL_ATTRIBUTE`, `SAML_NAME_ATTRIBUTE` | unset | The attributes the address and the name are read from, a name or a comma separated list tried in turn. Unset, the usual names of Entra ID, Okta, Keycloak and ADFS; the NameID, where it is an address, for want of an address. |
| `SAML_GROUPS_ATTRIBUTE` | unset | The attribute the groups are read from: `groups`, `memberOf`, Entra's `http://schemas.microsoft.com/ws/2008/06/identity/claims/groups`. Unset, no groups are read. [directory.md](directory.md) |
| `SAML_IDP_INITIATED` | `false` | Take a sign-in the provider begins from its own portal, which answers no request of piazza's. Off, because such an answer is bound to no browser: posted into somebody's browser, it signs them in as whoever it names. |
| `SCIM` | `off` | `on`: a workspace's owner may connect the organisation's identity provider over SCIM 2.0, to make, change and deactivate its people and keep its groups. The provider makes accounts here only for addresses nobody has, within `SIGNUP_DOMAINS` and not while `SIGNUPS` is `closed`; an account of this server outside the workspace is not pulled in: an admin invites it, and the provider finds it once it is in. [directory.md](directory.md#scim) |
| `REQUIRE_TWO_STEP` | `off` | Who must have a second step at sign-in. `off`: nobody must, and each account decides for itself. `admins`: instance admins - the first account, those made admin from `/admin`, those named in `INSTANCE_ADMINS`. `everyone`: every account. An account it asks and that has none still signs in with its password, and is taken to the page that sets the second step up: until it has, every other page leads back there, the api answers `403` to everything but setting it up, reading its own profile and signing out, and no socket is opened. Recovery codes work as they always did. Somebody the policy asks who turns the second step off, or has it taken off from `/admin`, is asked to set it up again on their next request. Bots are not asked: a token has no phone. A person's own token is (from 0.9): it is refused with the same words as its browser until the account has a second step, unless the account signs in through the provider alone and `SSO_SECOND_STEP` leaves the step to the provider. Any other value is refused at boot. `/admin` says what is in force, and how many accounts have no second step. |
| `SSO_SECOND_STEP` | `provider` | Whose the second step is for somebody who signs in through the identity provider. `provider`: the provider's. piazza asks for no code after it, even of an account that has a second step here, and `REQUIRE_TWO_STEP` does not hold somebody who came in that way - piazza takes the provider's word that it asked. `piazza`: piazza's own as well. An account with a second step is asked for its code (or a recovery code) after the provider, within five minutes and under the same limit of six tries, and `REQUIRE_TWO_STEP` holds the provider's people like everybody else. Any other value is refused at boot. With either value, the same account signing in with its password is asked what a password sign-in is asked. piazza does not read the `amr` or `acr` claims of the provider's token in this release: with `provider` it cannot tell a sign-in that had a second step there from one that had none, so require it at the provider, or set `piazza`. |
| `PASSKEYS` | `sign-in` | What a passkey may do at the door. `sign-in`: a passkey signs its person in by itself, where the device asked for a fingerprint, face or PIN - the sign-in page offers *Sign in with a passkey*, and a browser that can lists the passkeys among the suggestions of the name's field - and it is the second step after a password, as in 0.8. `second-step`: a passkey is only ever the step after the password. The sign-in page offers none before the password and lists none in the name's field; on the server, the challenge for a sign-in by passkey alone is refused, and so is the answer to one handed out before the switch was turned, each refusal a line of the security log (*a passkey alone does not sign in here*). Passkeys already made go on working as the second step, Settings stops saying they sign in by themselves, and `/admin` shows which it is. For an operator who counts the device and the password as the two steps and a device's PIN as neither. Any other value is refused at boot. Needs `PUBLIC_URL`, as every passkey does. |
| `SIGNIN` | `password` | What signs people in. `password`: a password, and the identity provider where one is set, as piazza always did. `provider`: the identity provider only. Then, on the server and not only on the pages, a password signs nobody in, makes no account, is not reset by a letter or by a link from `/admin`, and is not changed from Settings; a browser signed in with a password before the change is signed out at its next request, and its socket at its next handshake. The one exception is the way in for the day the provider is down: an account `INSTANCE_ADMINS` names still signs in with its password (and its second step, if it has one), and each time it does is a line in the server's log and in the admin log. An admin made from `/admin` is not one of them: whoever holds `.env` holds that door. A wrong password, a right one and a name nobody has are answered alike, so the form tells nobody which passwords are right or whose names are kept for that day. Needs `OIDC_ISSUER`, `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET`, or the app refuses to start; and `SIGNUPS=invite` beside it is refused too, since an invite makes an account with a password: use `open` with `SIGNUP_DOMAINS`, or `closed`. With `INSTANCE_ADMINS` empty the app starts and says in its log that nobody signs in while the provider is down. Any other value is refused at boot. The sign-in, sign-up and reset pages say which it is. |

## How long somebody stays signed in

A browser signed in is signed out when the first of these runs out. It is checked on the server at every request, and the sockets of a browser whose time is over are closed within a quarter of a minute (sooner with a short idle limit) and refused at their next handshake.

| Variable | Default | What it does |
| --- | --- | --- |
| `SESSION_LIFETIME` | `14d` | From the moment it signed in, whatever it does. A number and `m`, `h` or `d`: `12h`, `30d`; from `1h` to `365d`. A change of password, or anything else that writes the cookie again, does not start it over. The cookie is given the same life. |
| `SESSION_IDLE` | `off` | Without being used: no request from that browser for this long, and it is signed out. `off`, or `5m` and more, up to `SESSION_LIFETIME`. The heartbeat a page sends to say somebody is online does not count as a use; anything a person does, opening a page included, does, and so does a call in progress. When a browser was last used is written down every few minutes, and under an idle limit every twelfth of it: a browser is signed out after the limit, and at most a twelfth later, never before. |

A workspace's owner may ask for shorter, from its settings: an hour or more from signing in, five minutes or more unused. Never longer than these two: the api refuses it. A browser is signed in to the whole server, so whoever is in that workspace is held to it everywhere on the server, and somebody in several workspaces to the shortest any of them asks. `/admin` says what is in force, and how many workspaces ask for less.

A bot's token is not a session: none of this applies to it.

## Passwords

| Variable | Default | What it does |
| --- | --- | --- |
| `PASSWORD_MIN_LENGTH` | `10` | The fewest characters a new password may have, 8 to 128. Counted as characters, not bytes. |

A new password - at sign-up, when it is changed, when it is reset - is also refused when it is one of the most common: the first 10,000 of eight characters or more of the UK NCSC's list of the 100,000 passwords seen most often in breaches, with those of the 10,000 most common in SecLists, about 10,700 in all, shipped inside the app (`policy/common.txt`) and compared case-insensitively. No password, and nothing made from one, is sent anywhere to be checked. A new password is refused too when it contains the username, or the part of the address before the `@` (or before a `+` in it), where that is three characters or more. A password set before a rule was raised goes on signing its account in: only new passwords are asked. `/admin` says what is in force.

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
| `VOICE_TURN_SECRET` | unset | The secret the relay shares with piazza (coturn's `static-auth-secret`), 16 characters or more: `openssl rand -hex 24`. It never reaches a browser. Each person who joins a call is handed a credential made from it - a name that is the hour it stops being good and their user id, and that name signed with the secret (HMAC-SHA1, the "TURN REST API" scheme) - which the relay accepts for an hour; a call that goes on is handed a fresh one every 45 minutes. |
| `VOICE_TURN_EXTERNAL_IP` | unset | Compose, voice profile. The public address of this machine, for the relay, when the machine is behind NAT and its own address is not the one the internet reaches it at. |
| `VOICE_TURN_LISTEN_IPS` | unset | Compose, voice profile, from 0.9. This machine's own addresses, comma separated: the relay listens and relays on these alone, and never relays to them. Unset, it listens on every address of the machine - the Docker bridges included - and relays to anything public but the ranges below. Set it on a server with public addresses of its own. |
| `VOICE_TURN_DENY_IPS` | unset | Compose, voice profile, from 0.9. More addresses the relay never relays to, comma separated, as single addresses or `a-b` ranges. Already refused, whatever is set: the private, loopback, link-local, shared, documentation, benchmarking and reserved IPv4 ranges, multicast, and in IPv6 loopback, unique-local, link-local, multicast, Teredo, 6to4, NAT64 and every IPv4 address written the IPv6 way (`::ffff:a.b.c.d`). The relay relays UDP only (`--no-tcp-relay`): browsers use nothing else. |
| `BORGO_PERMISSIONS_POLICY` | compose: `camera=(self), microphone=(self), display-capture=(self)` | borgo's: the `Permissions-Policy` header. The shipped compose file sets it so that only piazza's own pages may ask for the microphone, the camera and the screen, and nothing embedded in them can. Without compose it is unset, and a browser's defaults apply, which are the same for these three. Calls need nothing added to the Content-Security-Policy: a connection between two browsers is not something `connect-src` governs, and what arrives is played from a stream, not fetched from an address. |

The microphone, the camera and the screen are offered by browsers only on a page served over https (or on `localhost`). On a plain `http://` address a person can join a call and listen, and is told why nobody hears them.

What the server keeps of a call is one row beside the line the call leaves in its room: who started it, when it began and ended, and how many were in it at most. Who else joined is not written. Deleting that line deletes the row. Who is in a call right now is held in memory: a restart ends every call, and each browser says so when it next asks.

Signalling is limited to 300 requests in 10 seconds per person, whatever `RATE_LIMITS` says. Joining is limited to 20 a minute per account, under `RATE_LIMITS`.

Notifications to a closed browser (web push) have no variable: the server makes its key the first time one is needed and keeps it in the database. They work only where piazza is reached over https.

## Voice messages

A message said into the microphone and sent as a recording. The browser records it (Opus in WebM in Chrome, Edge and Firefox; AAC in MP4 in Safari and in every browser on an iPhone) and sends it as a file, with how long it lasts and its shape - 48 numbers of how loud it was, measured as it was recorded. The server keeps the recording where the files are, `STORAGE` and all, and never listens to it.

| Variable | Default | What it does |
| --- | --- | --- |
| `VOICE_MESSAGES` | `on` | `on` or `off`. Off, nobody sees the microphone in the composer and the api takes no recording; the voice messages already sent stay, and play. Any other value is refused at boot. |
| `VOICE_MESSAGE_SECONDS` | `300` | The longest a recording may be, in whole seconds from 10 to 1800; outside that the app does not start. The browser stops at it, and the api refuses one that says it is longer. Its bytes are held to `MAX_UPLOAD_MB` like any file: five minutes weigh about 2 MB. |

The api takes as a voice message only a file whose first bytes are WebM, Ogg or MP4, and serves it as audio, as a download a page cannot open as itself. `MAX_UPLOAD_MB`, `MAX_STORAGE_MB`, the upload limit of 40 files a minute, retention, deletion and the export and import of a workspace treat it as the file it is. The microphone needs https, as calls do; the shipped `BORGO_PERMISSIONS_POLICY` already lets piazza's own pages ask for it.

## What is inside files

Search finds a file by the words inside it: a pdf, a Word document (`.docx`) and a file that is text (notes, markdown, csv, json, source code). The work queue reads each one a moment after it is uploaded, one file at a time, in pure Go: no other program is run and nothing is fetched. A reading is bounded - 32 MB of file, 128 MB of what it unpacks to, 300 pages, 100,000 characters kept, thirty seconds - and a pdf with a password, a broken file or one with no words is passed over, once. The words are kept in the database beside the file (`attachment_words`), with an index like the messages' own, and go with the file: deleted, swept by retention, gone with its room. They are not in a workspace's export; an import reads them again.

| Variable | Default | What it does |
| --- | --- | --- |
| `FILE_SEARCH` | `on` | `on` or `off`. Off, no file is read and search looks at names only; at the next start what had been read is deleted from the database. Turned on again, the files are read again, fifty at a time, from the oldest. Any other value is refused at boot. |

On an instance that upgrades, the files sent before are read by a backfill that starts by itself, fifty at a time, as the small copies of pictures were in 0.6.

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
| `MAX_STORAGE_MB` | `0` | The files one workspace keeps. A full workspace takes no more until messages with files are deleted. The small copies of pictures are not counted. From 0.9 the sum and the new file are counted under one lock of the workspace, so that uploads sent together cannot each find room only one of them has. |
| `MAX_UPLOAD_DAY_MB` | `2048` | From 0.9. What one account may upload in a day, in every workspace together, sent or not: files, voice messages. Past it the upload is refused until the next day (the database's calendar day). `0` is no limit. Also at `/admin` -> Settings. A file uploaded and never sent is swept after an hour (before 0.9, a day). |
| `DISK_FREE_MIN_MB` | `1024` | From 0.9. The free space the disk under `UPLOAD_DIR` keeps: below it no file, face, emoji or archive is taken (507, "short of disk space"), and the log says so every ten minutes, so that the database on the same disk does not run out of room. With `STORAGE=s3` it guards the archives being imported, which wait on the disk. Read on Linux and macOS; `0` is off. |
| `MAX_WORKSPACES_PER_USER` | `0` | The workspaces one account owns. Instance admins are exempt. |
| `MAX_MEMBERS` | `0` | The people in one workspace. Whoever is deactivated holds no place, and is brought back only into a free one. A list of addresses longer than the places left is refused whole. |
| `IMPORT_MAX_MB` | `1024` | The size of an archive brought in at `/import`. What it unpacks to is held to ten times this, and to 500,000 entries; an archive past either is refused whole. It is sent in pieces of 8 MB, so `BORGO_MAX_BODY` and the proxy's body limit need not change. While it is received it is kept beside the uploads, for a day at most. `0` is refused at boot. |
| `RATE_LIMITS` | `1` | The attempt limits below. Off only for tests. The shipped compose file does not pass it to the app: there the limits are on whatever `.env` says. |

### The security log

| Variable | Default | What it does |
| --- | --- | --- |
| `SECURITY_LOG_DAYS` | `365` | Days a line of the [security log](security-log.md) is kept: sign-ins and failed ones, browsers signed out, passwords, addresses and second steps changed, bot tokens made and used, webhooks, exports, and what owners and instance admins did. Older lines are deleted at start and every hour, five thousand at a time. `0` keeps every line; anything but a whole number from `0` to `3650` stops the server at start. |

### Drafts and statistics

| Variable | Default | What it does |
| --- | --- | --- |
| `DRAFT_DAYS` | `30` | Days a draft kept on the server for its writer - what they started writing in a room or a thread, so that it follows them to their other devices - lasts untouched before it is deleted, at start and every hour. A draft also goes when it is sent, when its writer can no longer read the room, and with the account; whoever chose *Keep drafts on this device only* has none on the server. Anything but a whole number from `1` to `365` stops the server at start. |
| `STATS_MIN_COUNT` | `3` | The fewest people a workspace's statistics count together. Where fewer people than this wrote in a room on a day, nothing of what happened there - messages, files, voice messages, calls - is shown: it reads *fewer than*, and is left out of every total, week and room, so that no subtraction finds it. It can be raised, never lowered below `3`: anything but a whole number from `3` to `100` stops the server at start. |

### Tokens, reports, retention and notices

| Variable | Default | What it does |
| --- | --- | --- |
| `PERSONAL_TOKENS` | `on` | A member (not a guest) may cut a token of their own in a workspace, to run a script as themselves: named, reading or writing or both, ending on a day at most a year away, kept as a SHA-256 fingerprint. `off` makes no new ones, and the ones already made open nothing while it is off. [integrations.md](integrations.md#a-token-of-your-own) |
| `MESSAGE_REPORTS` | `on` | A member may report a message to the admins and owners of its workspace, who resolve or dismiss it. `off` takes no new reports; the ones already made stay to be decided. [reports.md](reports.md) |
| `RETENTION_DEFAULT_DAYS` | `0` | Days a workspace opened from now on keeps what is said in it, until its owner decides otherwise. `0` keeps everything, as before 0.8. It changes no workspace that exists. A whole number from `0` to `3650`. [retention-and-holds.md](retention-and-holds.md) |
| `REPORT_CONTACT` | unset | Where anybody, with an account or without, writes about something on this server that is against the law: an email address or an `https://` page. It is shown on the terms page, where a message is reported, and on the list of one's reports. Unset, `OPERATOR_EMAIL` is shown; with neither, nothing is. On a server open to the public this is the point of contact a hosting service owes under the Digital Services Act (articles 11, 12 and 16): [hosting-for-others.md](hosting-for-others.md). |
| `ACCESSIBILITY_STATUS` | `unassessed` | What `/accessibility` says of this server: `unassessed` (nobody has checked it yet: the page claims nothing), `partial` or `full` conformance to WCAG 2.1 AA. It is your statement about your server, not piazza's about itself. [legal/accessibility-statement-template.md](legal/accessibility-statement-template.md) |
| `ACCESSIBILITY_NOTES` | unset | In a few sentences, what is known not to be accessible yet. Shown on `/accessibility` as written, up to 2000 characters. |

### From the admin page

An instance admin may decide some of these without touching `.env` or restarting, at `/admin` → *Settings*. The rule of precedence is one line: **what the page decided stands before the variable of the same name; with nothing decided, or once it is taken back (*back to .env*), the variable - or its default - holds.** The page shows both for each setting, and who decided and when.

What the page may set, and nothing else:

| | |
| --- | --- |
| Who comes in | `SIGNUPS`, `WORKSPACE_CREATION`, `WORKSPACE_IMPORT` |
| Limits | `MAX_UPLOAD_MB`, `MAX_STORAGE_MB`, `MAX_UPLOAD_DAY_MB`, `MAX_WORKSPACES_PER_USER`, `MAX_MEMBERS`, `IMPORT_MAX_MB` |
| What is switched on | `VOICE_MESSAGES`, `VOICE_MESSAGE_SECONDS`, `FILE_SEARCH`, `PERSONAL_TOKENS`, `MESSAGE_REPORTS` |
| How long things are kept | `SECURITY_LOG_DAYS`, `DRAFT_DAYS`, `STATS_MIN_COUNT`, `RETENTION_DEFAULT_DAYS` |
| What the public pages say | `REPORT_CONTACT`, `ACCESSIBILITY_STATUS`, `ACCESSIBILITY_NOTES` |

- A value is checked by the same rule in both places: what `.env` would refuse at start, the page refuses when it is saved.
- **The security log is kept longer from the page, never shorter**: `SECURITY_LOG_DAYS` takes from the page only a number of days above the variable's (or `0`, for good). Whoever takes over an admin's browser cannot empty the log from it; to keep it for less, change `.env`.
- A change holds from the answer on, in this process; another piazza on the same database reads it within a minute. The public pages (`/privacy`, `/terms`, `/accessibility`) are written again at once.
- Every change is a line of the security log (`instance.setting`) and of the admin page's record. A notice's text is named there, not quoted.
- The values are kept in the table `instance_settings`. A row the rule refuses - written by hand, or by a newer piazza - is passed over with a line in the server's log, and the variable holds.
- **What stays in `.env` alone, on purpose:** every secret (`SESSION_SECRET`, `DATA_KEY`, the keys of the bucket, the mail relay, the identity provider, the TURN relay), where the other services are (`DATABASE_URL`, `PUBLIC_URL`, `S3_*`, `SMTP_*`, `OIDC_*`), who the operator is, and what guards the door: `SIGNIN`, `PASSKEYS`, `REQUIRE_TWO_STEP`, `SSO_SECOND_STEP`, `SESSION_LIFETIME`, `SESSION_IDLE`, `PASSWORD_MIN_LENGTH`, `INSTANCE_ADMINS`, `RATE_LIMITS`, `SIGNUP_DOMAINS`. Whoever takes over an admin's browser must not be able to take the guard off from a page.
- From 0.8 `MAX_WORKSPACES_PER_USER` and `MAX_MEMBERS` are refused at start when they are negative or a fraction; before, such a value was read as `0`.

### Attempt limits

Counted in the database, per address for whoever is not signed in and per account for whoever is: from 0.8 they are borgo's shared limits (`limitpg`, the table `borgo_limits`), so a restart forgives nobody, and two piazzas on one database count a visitor once. A count the database cannot keep refuses the request for a second rather than let it through. The signals of a call, which come many times a second, are the one count kept in the memory of the process.

| What | Limit |
| --- | --- |
| Signing in | 10 a minute and 60 an hour, per address; from 0.9 also 20 failed an hour per account, from every address together, counted by the name typed whether or not an account answers to it and given back when the password was right |
| Creating an account | 10 an hour, per address |
| Asking for a password reset | 5 an hour per address, 3 an hour per inbox |
| Opening a reset or confirmation link | 30 a minute, per address |
| Messages | 20 in 10 seconds and 1500 an hour, per account |
| Uploads | 40 a minute, per account |
| Reactions, searches, gif searches | 60, 40, 60 a minute, per account |
| Invites, rooms | 40, 30 an hour, per account; of the invites, 10 links for many and 5 lists of addresses |
| Workspaces | 5 a day, per account |

Three limits are counted whatever `RATE_LIMITS` says: the codes of a second step at sign-in (6 in 5 minutes per account, after a password and after the identity provider together; and from 0.9, after every ten wrong codes in a row, no code at all for a quarter of an hour, doubling with each ten up to a day, with a letter to the account once a day - a right code, or a new password set by mail, starts the count again), the requests of a bot's token (120 a minute per token), and the posts to an incoming webhook (60 a minute per webhook; the 120 a minute per address counted in front of it follow `RATE_LIMITS`).

The failed sign-ins of an address are also counted by borgo itself, `BORGO_LOGIN_ATTEMPTS` a minute (10 unset, `0` off), whatever `RATE_LIMITS` says, in the same table.

Behind a proxy the address is the last one in `X-Forwarded-For` the proxies did not write for themselves, believed only when the connection comes from a peer `BORGO_TRUSTED_PROXIES` names. borgo, left unset, believes loopback alone since 1.5.0; before, it believed every private range too, and behind Docker Desktop, rootless Docker or Podman - whose port forwarders hand the app a private peer - every client could then choose its own address. From 0.9 the shipped compose file sets it to the app itself and caddy's address on the network the two share (`PIAZZA_EDGE_CADDY`, `10.213.77.6` in `PIAZZA_EDGE_SUBNET`, `10.213.77.0/29`, outside `PIAZZA_EDGE_RANGE`, `10.213.77.0/30`, which docker hands out by itself; move the three where that network is taken), and nobody else; set it in `.env` for a proxy of your own. The proxy must write that header from the peer, as the shipped `Caddyfile` does. borgo counts by the same address what one client may hold at once - 1000 sockets and event streams (`BORGO_MAX_CONNECTIONS_PER_CLIENT`, borgo's own since 1.5.0), 64 requests with a body in flight (`BORGO_MAX_BODIES_PER_CLIENT`) - and how many sockets it may open in a minute, 1200 (`BORGO_WS_HANDSHAKES_PER_CLIENT`), so a proxy it does not believe makes every visitor one client. Each open tab of piazza holds two sockets, four in a room, and an office reaches piazza from one public address: 1000 is room for about 250 open tabs; a larger office raises both, since after a restart every socket of the address dials again within the minute. One signed-in browser opens 120 sockets a minute at most (`BORGO_WS_HANDSHAKES_PER_SESSION`): thirty tabs in a room dialling again together. Past either, the page dials again a moment later.

## What a notification says

A note to a closed browser is sealed for that browser alone and still ends on a lock screen; a letter about a mention crosses your mail relay as it is written. [piazza on a phone](phone.md#what-a-notification-says) says who chooses what.

| Variable | Default | What it does |
| --- | --- | --- |
| `NOTIFY_DETAIL_MAX` | `full` | The most any notification or letter on this instance may say: `full` (who wrote, where, and the first words), `sender` (who wrote and where, and nothing of what was said) or `hidden` (that something waits: no name, no room, no workspace, and a link to the list of workspaces). A workspace's owner and admins may choose less for their workspace, and each person less for themselves; nobody can choose more. With `sender` or `hidden` no word of any message leaves the server in a push or in a mail. Anything else stops the server at start. |

Web push itself has no variable: the server makes its key the first time one is needed and keeps it sealed in the database. Every push is a [declarative web push](phone.md#declarative-web-push) message whose address is built from `PUBLIC_URL`, or, without it, from the address the browser subscribed from: set `PUBLIC_URL` on any server people reach under one name.

The language of the public pages follows the visitor's browser, and since 0.8 a choice made in their header, kept in a cookie named `piazza_lang` (the language's two letters, a year, `HttpOnly`, `SameSite=Lax`, `Secure` over https). It has no variable. Every page's answer says `Vary: Cookie`, and stays `private`: if you put a cache in front of piazza, do not let it share pages between visitors.

## Extras

| Variable | What it does |
| --- | --- |
| `GIPHY_API_KEY` | Switches gif search on. Only the server talks to GIPHY. |
| `GIPHY_API_URL`, `GIPHY_MEDIA_URL` | Where the server asks GIPHY for a search and for a picture. Defaults `https://api.giphy.com` and `https://media.giphy.com/media`; nothing to change outside a test. The shipped compose file does not pass them to the app. |
| `BACKUP_KEEP` | Compose, backup profile: how many nightly dumps, and as many tarballs of the files, are kept. Default 14. `deploy/backup.sh` reads the same name from the shell that runs it. |
| `BACKUP_RECIPIENTS` | How `deploy/backup.sh` seals a backup before it is written: to these public keys, separated by spaces, commas or lines. `docker compose run --rm --no-deps app ./dist/api backup-key > piazza-backup-key.txt` makes one (post-quantum, `age1pq1...`) and prints its public half; keep the file it writes away from the server. Plain `age1...` keys from `age-keygen` are taken too, though not together with post-quantum ones. Public: it may sit in `.env`. [Backups](self-hosting.md#backups). |
| `BACKUP_PASSPHRASE_FILE` | Or seal with a passphrase: the path, inside the app's container, of a file whose first line is it, 16 characters or more (`openssl rand -base64 32`). Not together with `BACKUP_RECIPIENTS`. The passphrase is on the server, so it keeps closed a copy that left the machine, not the server itself: prefer recipients. |
| `BACKUP_ALLOW_PLAIN` | Read by `deploy/backup.sh` from the shell that runs it. Without a way to seal set, the script writes the backup plain and does not copy it off the machine; `1` copies it anyway, for a destination that seals what it is given itself (an rclone crypt remote). |

borgo's own variables - `PORT`, `BORGO_TRUSTED_PROXIES`, `BORGO_MAX_BODY`, `BORGO_CSP`, `BORGO_METRICS` and the timeouts - are in [its deploy guide](https://github.com/LuigiDavideMicca/borgo/blob/main/docs/deploy.md). From 0.4 the compose file also passes on `BORGO_METRICS_TOKEN`, `BORGO_ACCESS_LOG`, `BORGO_LOG_FORMAT`, `BORGO_SHUTDOWN_DELAY` and `SESSION_SECRET_PREVIOUS` when `.env` sets them; the same guide says what each does.

From 0.8, on borgo 1.4, it also passes on:

| Variable | What it does |
| --- | --- |
| `BORGO_VITALS`, `BORGO_VITALS_SAMPLE` | `1`: every page measures how fast it was for the person reading it - LCP, INP, CLS, FCP, TTFB - in their browser, and posts it once to `/_vitals`; `/metrics` writes the numbers by page and device. Nothing about who read it. Needs `BORGO_METRICS=1`. `BORGO_VITALS_SAMPLE` is the share of visits measured, above 0 and at most 1. |
| `BORGO_OTEL_ENDPOINT`, `BORGO_OTEL_HEADERS`, `BORGO_OTEL_SERVICE`, `BORGO_OTEL_SAMPLE` | the OTLP/HTTP address of an OpenTelemetry collector, and what to send it with: every request's spans, by route, never its query, a header or a body. Unset, nothing leaves the server. Every request carries a W3C trace whether or not it is sent, and the access log writes its `trace_id`. |
| `BORGO_SERVER_TIMING` | `1`: every answer says in `Server-Timing` how long the front, the page and the api took. |
| `BORGO_CRON` | `0` keeps this process out of the schedule - the hourly sweeps, the clock of scheduled messages, reminders and digests, the sessions whose time is over. With several piazzas on one database each time is run by one of them already; this is for a process that must run none. One process of an instance has to run them. |
| `BORGO_SHUTDOWN_TIMEOUT` | how long a stop waits for the requests and the work in flight, `10s` unset: a letter being sent, an export being written. What is not done then is taken up at the next start. The compose file gives the container 30 seconds to stop. |
| `BORGO_RENDER_DOWN_EXIT` | how long the page service may stay down before the app exits, for the container to be started again; `90s` in the compose file. Docker never restarts a container that is only unhealthy. |
| `BORGO_LOGIN_ATTEMPTS` | failed sign-ins a minute per address, counted by borgo beside piazza's own limits: 10 unset, `0` off. |
| `BORGO_MAX_CONNECTIONS_PER_CLIENT`, `BORGO_MAX_BODIES_PER_CLIENT`, `BORGO_MAX_INFLIGHT` | what one address may hold at once - 1000 sockets and streams, 64 requests with a body - and the api requests in flight together, 1024. `0` removes a limit. See [attempt limits](#attempt-limits) for an office behind one address. | `SESSION_SECRET_PREVIOUS` matters twice on an instance without a `DATA_KEY`: the keys in it also open [what the database keeps sealed](#the-key-to-what-the-database-keeps-sealed).
| `BORGO_WS_HANDSHAKES_PER_CLIENT`, `BORGO_WS_HANDSHAKES_PER_SESSION` | the sockets one address, and one signed-in browser, may open in a minute: 1200 and 120 (borgo 1.5.0). Past them the page dials again a moment later. Raise the first with `BORGO_MAX_CONNECTIONS_PER_CLIENT`: after a restart every socket of an address dials again at once. `0` removes a limit. |

`PIAZZA_VERSION` is not for `.env`: the Dockerfile sets it in the image - to the tag in a released image, to `dev` in one built by hand - and the app reports it on `/admin` and `/api/instance`. Unset, the app says `0.5.0-dev`.

## The demo

A workspace of a made-up company anybody may walk into from the landing, with no address and no password, wiped and made again every night: [the demo](demo.md) says what a visitor finds, what they may and may not do, and what the real instance sees of it. Decided in `.env` alone, never from the admin page.

| Variable | Default | What it does |
| --- | --- | --- |
| `DEMO` | `off` | `on` makes the demo at the start and every night at 03:00 UTC, and puts *Try the demo* on the landing. Turned off, what an earlier run left is taken away at the next start. Anything but `on` or `off` stops the server at start. It stays off, with a line in the log, where `SIGNIN=provider` or `REQUIRE_TWO_STEP` would keep a visitor out. |
| `DEMO_VISITORS` | `100` | Visitors in the demo at once, 1 to 1000. Past it, the demo says it is full. A visitor nobody has used for two hours is let go. |
| `DEMO_UPLOAD_KB` | `512` | The largest file a visitor may send, in KB, 0 to 10240, and never more than `MAX_UPLOAD_MB`; `0` sends none. Ten an hour at most. |

## The installer

Read by `deploy/install.sh` from the shell that runs it, not from `.env`.

| Variable | Default | What it does |
| --- | --- | --- |
| `PIAZZA_DOMAIN` | unset | First install: the domain to come up on, with https. |
| `PIAZZA_DIR` | `piazza` | The directory the install lives in. |
| `PIAZZA_REF` | the release the script belongs to | The release whose files and image are installed: its compose file, Caddyfile and example `.env`, each checked against the release's `SHA256SUMS`, and its image, named in `.env` by the digest that was pulled. With `cosign` on the machine, `SHA256SUMS` and the image are checked against the release workflow's signature too, and nothing is changed if either fails. 0.9 and later. |
| `PIAZZA_RELEASE` | the release's page on GitHub, at `PIAZZA_REF` | The address those files are fetched from: a mirror of the release's assets. They are checked against `SHA256SUMS` wherever they come from. |
| `PIAZZA_NO_BACKUP` | unset | `1`: go on with an update even if the database could not be dumped first. When the database is not running nothing is dumped and the update goes on, with a line saying so. |
| `PIAZZA_KEEP` | unset | `1`, on the first run over an install made by an older installer: keep the compose file and the Caddyfile that are there, and write the release's beside them as `.new`. Later runs need no telling: a file edited by hand is kept. |
