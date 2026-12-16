# Hosting piazza for other people

Running piazza for your own team is a technical job. Running it for strangers makes you the one who answers for their data and for what they do with your server. This page is the checklist; it is not legal advice, and the two pages piazza writes for you are a starting point to read and correct, not a guarantee.

## Before the first stranger

**Say who you are.** Set `OPERATOR_NAME`, `OPERATOR_EMAIL` and `OPERATOR_COUNTRY`. `/privacy` and `/terms` are written from them; unset, they name nobody - the terms say "whoever runs this server" - which is not good enough for a public instance.

**Read `/privacy` and `/terms` on your own instance.** They describe the software as it ships. Anything you add around it is yours to add to them - `pages/privacy.tsx` and `pages/terms.tsx` are plain pages:

- a proxy, CDN or host that keeps access logs: who they are, how long. That includes piazza's own Caddy when you set `PIAZZA_ACCESS_LOG=on`: it then keeps, for thirty days, the time, the address cut to its network, the method and the path without what follows a `?`, the status, size and duration of the answer, and the headers of the request, the browser's name among them, without cookies or `Authorization`;
- where the server and the backups physically are;
- any analytics, error tracker or support widget;
- your company details, VAT number and governing law, if you charge.

From 0.4 the privacy page says what 0.4 started to keep or to do: the browsers each person is signed in with, what a message said before an edit, the secret and the hashed codes of a second step, push subscriptions and the push service that carries them, the identity provider when one is configured, the linked pages the server reads, and the services a workspace's admins connect to a room. Two things it does not say, and they are yours to add:

- (the page does say what a call makes the server know, and names the STUN server and the relay when you configured them; if the STUN server or the relay is somebody else's, say whose)
- a workspace keeps a record of what its admins and members did to it - who joined, who was removed, which rooms changed - with their names;
- a workspace's owner can set how long messages are kept - by room, for conversations, and for files and voice messages - and past that they are deleted with their files; and can place a legal hold, which suspends that and keeps aside what is deleted by hand ([retention-and-holds.md](retention-and-holds.md)).
- from 0.8: a member's own tokens (name, scope, last day, last use, a fingerprint), and the reports of messages (who reported, why, and a copy of the message, for 180 days after it is decided).

From 0.6 the privacy page also says that a [security log](security-log.md) is kept: sign-ins and failed ones, what changed on accounts, keys and workspaces, with the network each came from (cut to /24 or /48) and the browser's family, for `SECURITY_LOG_DAYS` (a year as shipped). If you change that, change the page's "a year" with it.

In the EU you are the data controller for accounts and, for what people write inside a workspace, usually a processor acting for whoever opened it. A business customer may ask you for a data processing agreement.

**Cap what it may hold.** With no limits one account can fill your disk:

```ini
MAX_UPLOAD_MB=25
MAX_STORAGE_MB=500
MAX_MEMBERS=25
MAX_WORKSPACES_PER_USER=2
HOSTED=1
```

`HOSTED=1` puts those numbers on the landing page, with your address for whoever needs more.

**Decide what the server may reach.** Keep `OUTGOING_HOOKS=public`, the default: the admins of a workspace you do not know can then point a webhook at the public internet and at nothing inside your network. `any` is for a server whose workspaces are all your own. `off` if you would rather it posted nowhere. The cards under links follow the same rule and never fetch a private address; `LINK_PREVIEWS=false` stops the fetching altogether, at the cost of the cards.

**Decide who may have an account.** `SIGNUP_DOMAINS=example.com` keeps new accounts to addresses at the domains you name, whichever way they are made. An identity provider (`OIDC_ISSUER` and its two companions) lets an organisation sign in the way it already does; [self-hosting](self-hosting.md#signing-in-through-an-identity-provider) has the steps. One provider serves the whole instance, so this suits an instance run for one organisation more than one open to anybody.

**Decide who owes a second step.** `REQUIRE_TWO_STEP=admins` asks it of the instance's admins - you, first of all: the admin page suspends accounts, closes workspaces and writes reset links, and a password alone should not open it. `everyone` asks it of every account, which suits an instance run for one organisation; on one open to strangers it is a wall in front of every newcomer. An account that is asked and has none signs in and is taken to set it up, with nothing else open until it has: an authenticator app or a passkey, either counts. Where people come through an identity provider, the default takes the provider's word for the second step and this rule does not hold them: `SSO_SECOND_STEP=piazza` makes piazza ask its own. Both are in [configuration](configuration.md#who-may-come-in).

**Say where a notice goes.** `REPORT_CONTACT=abuse@example.com` (or an `https://` page) is where anybody - with an account or without - writes about something on your server that is against the law. It is shown on the terms page and wherever a message is reported; unset, `OPERATOR_EMAIL` stands in. If you host for the public in the EU you are a hosting service under the Digital Services Act: you owe a point of contact (articles 11 and 12) and a way to notify you of illegal content that you then act on and answer (article 16), with a statement of reasons to whoever's content you remove (article 17). piazza gives you the address on the page, the reports inside each workspace ([reports.md](reports.md)) and the admin page to suspend an account or close a workspace; reading the notices, deciding and answering is yours. Small providers are exempt from some of the Act's duties and not from these. This is not legal advice.

**Have the papers ready.** [legal/](legal/) holds templates - a data processing agreement, a list of sub-processors, a record of processing, an accessibility statement - to complete with your own counsel. `/accessibility` on your server says what you set in `ACCESSIBILITY_STATUS`: until you have checked, it says nobody has.

**Turn mail on.** Without it nobody can reset a password without writing to you, and an address is never proven. With it, an account confirms its address before it may open a workspace, which is most of what keeps throwaway signups out.

**Keep the attempt limits on** (`RATE_LIMITS` unset), and write `X-Forwarded-For` from the connection in your proxy, or every visitor shares one budget - or forges their own.

**Back up off the machine, sealed, and restore once.** Set `BACKUP_RECIPIENTS` to a key whose secret half is not on the server, and keep `DATA_KEY` beside it, apart from the backups: [self-hosting](self-hosting.md#backups), [files at rest](files-at-rest.md).

**Watch it.** An uptime monitor on `/readyz`; `docker compose logs`; `/admin` for who is here and what each workspace weighs.

## When something is wrong

`/admin` is where you act:

- **Suspend** an account: it is signed out everywhere on its next request and cannot sign in. What it wrote stays. Reversible.
- **Delete** an account: as if its owner had done it. Refused while it is the only owner of a workspace other people are in - close that workspace or have it handed over first.
- **Close** a workspace: its rooms, messages and files are deleted for everybody in it. No undo.
- **Write a reset link** for somebody locked out. It sets the password, so hand it only to the account's owner.
- **Take a second step off.** Somebody who set a second step at sign-in and lost both the phone and the ten codes will write to you, because nothing else lets them in. An account with a second step has the button *second step off*. It is recorded with the rest of what admins did. Be as sure of who is asking as you would be for a reset link: the second step is what stood between a stolen password and that account.

**What a workspace's owner decides without you.** An owner can set how long messages are kept, and past that time they are deleted with their files, for good; your backups are then the only copy, for as long as you keep them. An owner or admin can make bots and webhooks: a bot's token is limited to 120 requests a minute, an incoming webhook to 60 posts a minute, and a workspace keeps fifty of them at most.

The admin page counts messages and never shows one: reading what people wrote takes database access, which you have and should use only when the law or an abuse report makes you.

Publish an address for reports (`OPERATOR_EMAIL` is shown on the terms page for it) and answer it. Illegal content reported to you and left up becomes your problem.

## Charging for it

piazza has no billing: there are no plans in the code, only the limits above, which apply to everybody. To charge for more room today, run a second instance with higher limits for paying customers, or run one instance per customer - each is a directory, a port and a `.env`. Take the money with whatever you already invoice with.

The AGPL lets you do all of this. What it asks is that the people who use your instance can get the source of what you run: if you change piazza, publish your changes and point the "Source" link (`lib/links.ts`) at them.

## Asking for less

The less you hold, the less you answer for: `SIGNUPS=invite`, no gif search, `LINK_PREVIEWS=false`, `OUTGOING_HOOKS=off`, no extra scripts, short proxy logs. A piazza that is only ever used by people you know needs none of this page.
