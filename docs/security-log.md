# The security log

From 0.6 piazza writes down who signed in and from where, who tried and failed, and what was done to accounts, keys and workspaces. Each person reads their own, a workspace's owners read their workspace's, and the instance's admins read all of it.

## The rule

**Nothing in the log is a secret, nothing in it is what anybody said, and no address in it is whole.**

- No password, typed right or wrong, and no code of a second step or of a lost phone. A sign-in that failed says whose account it was tried on, when there is one, and why it failed (*wrong password*, *no such account*, *suspended*, *wrong code*): never what was typed. A name that matches no account is written as nobody, because a password typed into the name's field is the commonest slip there is.
- No token, webhook address, signing secret or session id. A bot is named by its name, a browser by its family.
- No message, file or anything else written in a room.
- No whole address: the address a request came from is cut to its network, as the access log cuts it - an IPv4 address to its /24 (`203.0.113.0/24`), an IPv6 one to its /48 (`2001:db8:abcd::/48`).
- No user agent as it was sent: only its family, one of a fixed list (*Firefox on Windows*, *Safari on iOS*, *curl*, *Python*...). The rest is as particular as a fingerprint, and whoever sends it chooses every byte.

Handlers hand the log names and fixed words. Everything they hand over passes through one function, `audit.Clean` in [`audit/audit.go`](../audit/audit.go), which hides whatever has the shape of a secret - a `pz_` token, a long run of hex or base32, a recovery code, six digits or more - and cuts any address in the words to its network, so a slip in a handler is caught there. `go test ./audit` and `go test ./api -run SecurityLog` hold the rule, and [`probes/audit.ts`](../probes/audit.ts) checks the table of a running server for every secret it used.

## What is written

| Kind | When |
| --- | --- |
| `signin.password`, `signin.provider` | a sign-in with the password or through the identity provider, and each that failed, with why |
| `signin.second-step` | the code after the password or the provider: right, wrong, or too many tried; from 0.9, *codes held* when ten wrong codes in a row hold the account's codes back, and every code refused while they are |
| `signin.linked` | an account here linked to the identity provider's person by its confirmed address, at their first sign-in through it (0.9): every browser signed in before was signed out |
| `recovery.used` | a code kept for a lost phone signed somebody in |
| `signin.passkey` | a sign-in with a passkey (0.8): by itself, or as the second step after the password or the provider, which the line says; and each that failed, with why - it ran out of time, a passkey the server does not keep or another account's, a signature that is not right, a copy caught by its counter going back, too many tries, a passkey alone where `PASSKEYS=second-step` lets one be only the step after the password. Never the key, the credential's id, or the account's handle |
| `passkey.added`, `passkey.removed` | a passkey made or taken away by its person (0.8), by the name they gave it; and each refused for a wrong password |
| `signout`, `session.closed`, `session.revoked-all` | signing out, closing one browser, signing every other browser out |
| `password.changed`, `password.reset`, `email.changed`, `email.change-asked` | a change, and one refused for a wrong password; a new password from a reset link; from 0.9, where the server sends mail, a move to another address asked for, and the move once the new address opened its link. The addresses are not written |
| `twostep.on`, `twostep.off` | turned on or off, by its person or by an instance admin; from 0.9, taken off by the link of the letter sent when it was turned on (*rescue link*), or by the first reset link to an address the account had never confirmed (*first confirmed address*) |
| `token.created`, `token.rotated`, `token.revoked`, `token.used` | a bot's token. *Used* is written once a day per token, the first time it opens something that day, not on every call. From 0.9, a new token refused because the bot is in a private room the person asking does not read (A17) is written as *failed* |
| `token.personal-created`, `token.personal-revoked`, `token.personal-used` | a member's own token (0.8): made, with its name, what it may do and its last day; withdrawn, by its person, by an owner, or because its person left; used, once a day as a bot's |
| `message.deleted` | an admin or an owner deleted somebody else's message (0.8): who, whose, in which room, when. Never what it said. A message deleted by its own author is not written. Taken away through a report, the target says so, and names the room only if the admin could read it |
| `poll.closed` | an admin closed somebody else's question |
| `role.defined`, `role.redefined`, `role.removed` | a role of the workspace's own (0.9) named by an owner, renamed or given other capabilities (from what to what), removed: its name and its capabilities |
| `role.granted`, `role.revoked` | a role of the workspace's own given to somebody or taken away (0.9): by an owner's hand, or by a rule of the identity provider, with nobody as who did it and *in a group of a rule* as why |
| `room.moderator-named`, `room.moderator-removed` | somebody named a moderator of a room by an admin, or no longer one - taken away, or stepping down (0.9) |
| `room.changed`, `room.deleted`, `room.member-added`, `room.member-removed` | what changes who reads a room or whether anything more is said in it (0.8): made public or private, archived or reopened, written in by everybody or by admins; deleted; somebody let into a private room, who then reads all that was said in it; somebody taken out of a room by another |
| `hold.set`, `hold.released` | a legal hold on a room or on what a person wrote (0.8), by name. The owner's reason is in the list of holds, not here |
| `report.made`, `report.resolved`, `report.dismissed` | a message reported and what an admin decided (0.8): the kind of thing reported and where - a public room by name, otherwise *a private room* or *a conversation* - never the reason written, nor the message |
| `instance.setting` | an instance admin decided a setting from the admin page, or gave it back to `.env` (0.8): the variable and its new value; for a notice's text, the variable alone |
| `webhook.created`, `webhook.removed`, `outgoing.created`, `outgoing.removed` | incoming and outgoing webhooks |
| `webhook.stopped`, `outgoing.stopped` | a hook stopped because whoever made it can no longer read its room (0.9), with nobody as who did it |
| `export.account`, `export.workspace`, `export.log` | a copy of an account, of a workspace, or of this log taken (for a workspace: asked for, since 0.6 an export is prepared and then downloaded once) |
| `import.workspace` | a workspace brought in from an archive, piazza's own, Slack's, Mattermost's or Discord's; the target says which |
| `member.claimed` | what an import kept for somebody, claimed through an invite written for it |
| `role.changed`, `member.removed`, `settings.changed`, `workspace.renamed`, `workspace.closed` | what owners and admins did to a workspace: a role (from what to what), somebody shown the door, who may do what and how long messages are kept, its name, closing it |
| `directory.in`, `directory.back`, `directory.out`, `directory.role` | what the identity provider's word did (0.8), with nobody as who did it: somebody let into the workspace, brought back, put away, given another role by a rule; with why, in fixed words |
| `directory.account`, `directory.linked`, `directory.deleted`, `directory.group-made`, `directory.group-removed` | over SCIM (0.8): an account made for somebody nobody had here, a member found by the address the provider knows, a person deleted, a group made or removed |
| `directory.rule-saved`, `directory.rule-removed`, `directory.decides`, `directory.token-created`, `directory.token-revoked` | what the admins and owners decided (0.8): a rule written or taken away, by its group; whether the provider decides who is in; a SCIM token made or withdrawn, by its number. Never the token |
| `directory.lapsed` | an account signed out because the provider had not vouched for it within `OIDC_RECHECK` (0.8). The instance's, not a workspace's |
| `directory.signed-out` | an account signed out because the identity provider said so by back-channel logout (0.9): the browsers of the provider's session it named, or every browser of the person ([directory.md](directory.md#signed-out-at-the-provider-back-channel-logout)). The instance's, not a workspace's |
| `files.sealing-on`, `files.key-changed`, `files.sealed`, `files.sealing-off`, `files.unsealed` | what seals the files the server keeps (0.9), with nobody as who did it: a start that seals files from then on, with the key's eight-digit name; a start with another key than the last, from which to which; the pass through every kind of file for a key, with how many it sealed, sealed again and could not open - from then on the previous key may go; a start without a `DATA_KEY` after files were sealed; `piazza unseal-files` through, with how many files and words it wrote back as they came. Never a key, only its name. The instance's, not a workspace's |
| `admin.suspended`, `admin.let-back-in`, `admin.granted`, `admin.revoked`, `admin.reset-link`, `admin.account-deleted`, `account.deleted` | what an instance admin did to an account, and an account deleted by its own person |
| `admin.confirmed` | an instance admin showed again, with the password and the code, that it is them, before acting on other accounts (0.9); and each time it failed |

Each line has the time, the kind, *ok* or *failed* and why, who did it and to whom (by username, as it was then: an account can be deleted, the line stays), the workspace when it is a workspace's, what it was done to by name, the network and the browser's family.

Sign-in attempts refused by the attempt limits before the password is checked are not written: a flood of them would fill the log with nothing. For the same reason a failed return from the identity provider is written thirty times a minute per address at most.

## Who reads what

- **Each person**, in *Settings*, under *Recent activity*: their last thirty sign-ins, failed ones included, the browsers they closed, and what changed on their account - by them, or by an instance admin, whose own network and browser are not shown. *This wasn't me* says what to do: sign every other browser out, then change the password.
- **A workspace's owners**, from *Workspace settings* → *The security log*: what touched its keys, its people and its settings. Never another workspace's lines, and never a sign-in: those are each person's and the instance's. Admins of the workspace who are not owners keep reading its record of what was done; this log is not theirs.
- **The instance's admins**, on the admin page, under *Security log*: everything.

No token reads any of it, a bot's or a person's.

## Export

Both logs download as CSV or JSON, oldest first, filtered as the page is: by kind (a word such as `signin`, or a kind such as `token.used`) and by days, from and to, both included, counted in UTC. One export holds at most 100,000 lines: ask for a longer period in parts. Thirty exports an hour per account. Taking one is itself a line of the log.

```
GET /api/admin/security/export?format=csv&kind=signin&from=2026-01-01&to=2026-01-31
GET /api/w/{workspace}/security/export?format=json&kind=token
```

A cell that begins with `=`, `+`, `-`, `@`, a tab or a return - a workspace or a bot can be named `=HYPERLINK(...)` - is begun with an apostrophe in the CSV, so that a spreadsheet shows it and does not run it.

## How long it is kept

`SECURITY_LOG_DAYS`, a year unless set: a line older than that is deleted, five thousand at a time, when the server starts and every hour. `0` keeps every line. The log is kept apart from a workspace's record and outlives the workspace it names: closing a workspace is itself a line, read by the instance's admins.

## Adding a line

From a handler, one line where the thing happens:

```go
audit(r, Event{Kind: "member.deactivated", Workspace: m.WorkspaceID, Subject: id})
```

and from a job, with no request: `auditFrom(ctx, Event{...})`. `Event` is in [`api/audit.go`](../api/audit.go); only `Kind` is needed. The actor is whoever is signed in on the request unless named (`Actor`, or `Nobody` for a sign-in that failed); `Subject` is whose account it is about and defaults to the actor's own on an event of no workspace; `Workspace` makes it a workspace's line; `Target` names what it was done to; `Failed` and `Reason` say it did not happen and why. A new kind needs its words in `components/SecurityLog.tsx`.
