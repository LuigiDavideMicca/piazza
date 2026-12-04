# Hosting piazza for other people

Running piazza for your own team is a technical job. Running it for strangers makes you the one who answers for their data and for what they do with your server. This page is the checklist; it is not legal advice, and the two pages piazza writes for you are a starting point to read and correct, not a guarantee.

## Before the first stranger

**Say who you are.** Set `OPERATOR_NAME`, `OPERATOR_EMAIL` and `OPERATOR_COUNTRY`. `/privacy` and `/terms` are written from them; unset, they say "whoever runs this server", which is not good enough for a public instance.

**Read `/privacy` and `/terms` on your own instance.** They describe the software as it ships. Anything you add around it is yours to add to them - `pages/privacy.tsx` and `pages/terms.tsx` are plain pages:

- a proxy, CDN or host that keeps access logs: who they are, how long;
- where the server and the backups physically are;
- any analytics, error tracker or support widget;
- your company details, VAT number and governing law, if you charge.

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

**Turn mail on.** Without it nobody can reset a password without writing to you, and an address is never proven. With it, an account confirms its address before it may open a workspace, which is most of what keeps throwaway signups out.

**Keep the attempt limits on** (`RATE_LIMITS` unset), and write `X-Forwarded-For` from the connection in your proxy, or every visitor shares one budget - or forges their own.

**Back up off the machine, and restore once.** [Self-hosting](self-hosting.md#backups).

**Watch it.** An uptime monitor on `/healthz`; `docker compose logs`; `/admin` for who is here and what each workspace weighs.

## When something is wrong

`/admin` is where you act:

- **Suspend** an account: it is signed out everywhere on its next request and cannot sign in. What it wrote stays. Reversible.
- **Delete** an account: as if its owner had done it. Refused while it is the only owner of a workspace other people are in - close that workspace or have it handed over first.
- **Close** a workspace: its rooms, messages and files are deleted for everybody in it. No undo.
- **Write a reset link** for somebody locked out. It sets the password, so hand it only to the account's owner.

The admin page counts messages and never shows one: reading what people wrote takes database access, which you have and should use only when the law or an abuse report makes you.

Publish an address for reports (`OPERATOR_EMAIL` is shown on the terms page for it) and answer it. Illegal content reported to you and left up becomes your problem.

## Charging for it

piazza has no billing: there are no plans in the code, only the limits above, which apply to everybody. To charge for more room today, run a second instance with higher limits for paying customers, or run one instance per customer - each is a directory, a port and a `.env`. Take the money with whatever you already invoice with.

The AGPL lets you do all of this. What it asks is that the people who use your instance can get the source of what you run: if you change piazza, publish your changes and point the "Source" link (`lib/links.ts`) at them.

## Asking for less

The less you hold, the less you answer for: `SIGNUPS=invite`, no gif search, no extra scripts, short proxy logs. A piazza that is only ever used by people you know needs none of this page.
