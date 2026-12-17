# The demo

`DEMO=on` puts **Try the demo** on the landing page. One click, no address and no password, and whoever clicked is inside a workspace of a made-up company, Cobble Lane, with a week of its talk in it. It is wiped and made again every night.

It is off as shipped, and stays off unless `.env` says `DEMO=on`. It is meant for a public instance that wants people to try piazza before they install it; a server for a team has no use for it.

## What a visitor finds

Cobble Lane is a small ceramics workshop that sells online: seven people, two bots, five rooms.

- **#general**: a pinned welcome, a question about Friday's lunch with votes on it, reactions, an edited message.
- **#studio**: a thread about the firing schedule, glaze tests and new mugs as pictures, the workspace's own emoji (`:pot:`, `:kiln:`) among the reactions, a bot reporting on the kilns.
- **#website**: links at the top of the room (a message of the room, and two addresses at `example.com`), a checklist and a price list as files, a chart, a thread under the staging link.
- **#orders**: a bot announcing orders, a thread under one of them.
- **#random**: a picture of a sunset, a thread about a craft fair.
- A conversation of their own with Maya, the founder, who welcomes them.
- A group, `@studio`, and faces for everybody.

Nobody in it is a real person and nothing names a real brand. The pictures are drawn by the server (`api/demopictures.go`): shapes and colours, no photographs and no words. The content is in English; the pages around it are in the visitor's language.

Every visitor gets a name of their own for the visit (*Curious Heron*, *Steady Wren*), and the same rooms as everyone else.

## What a visitor can do

Read and write in every room, answer in threads, react, vote, ask a question, edit and delete what they wrote, send a small file (up to `DEMO_UPLOAD_KB`, 512 KB as shipped, ten an hour; `0` sends none), talk to anybody of the demo in a conversation, search, keep messages for later, set reminders and messages to be sent later, mute and star rooms, arrange their sidebar, choose their language and how piazza looks, report a message, and sign out.

## What a visitor cannot do

What a visitor may call is a list, `api/demoroutes.go`, as it is for tokens: a route that is not on it is refused with 403, and a route added later is refused until somebody writes it there (`TestEveryRouteIsDecidedForTheDemo` fails until then). The list keeps out two kinds of thing.

**What reaches outside the demo:**

- No invite, written or taken: a visitor joins no real workspace and lets nobody in.
- No workspace of their own, and no import.
- No token, bot, webhook (in or out) or integration of any kind.
- No letter: a visitor has no address and cannot give one, the people of the demo have addresses at `.invalid` (a name the standard keeps for addresses that reach nobody), and piazza writes no letter to an `.invalid` address, whoever asks.
- No push notification: a visitor cannot subscribe a browser.
- No call: no voice, no camera, no screen, so no TURN relay is used.
- No gif search, and no card under a link: a link written in the demo is never fetched by the server. Nothing a visitor does makes this server call anybody.
- No export: of the workspace, of their own words.
- No password, second step, passkey, sign-in through a provider, SCIM or LDAP.
- No word to anybody outside the demo: a conversation is only with members of the demo workspace, and only the demo's own accounts are members of it.
- No admin page, no list of workspaces, no account settings: those pages send a visitor back to the demo.

**What would change the demo for the next visitor:** opening, renaming or archiving a room, its topic, its links, pinning and unpinning, the workspace's emoji and settings, their own name and face. In the demo workspace these are the admins' (`workspace_permissions`), and no visitor is an admin, so the pages offer none of them, and the list refuses them anyway.

A visitor's account is a member of one workspace, the demo, and every request it makes to `/api/w/<anything else>` is refused before it reaches a handler (`demoGate`, asked after the token and the second step on every request to the api).

### The doors at the door

- **By address**: five visits an hour and twenty a day from one address, counted with the server's own limits (`borgo_limits`). `RATE_LIMITS=0` turns these off with the rest.
- **All together**: at most `DEMO_VISITORS` visitors at once (100 as shipped). Past it, *the demo is full: try again in a while*, with `Retry-After`.
- **Visitors nobody uses are let go**: every ten minutes, a visitor made more than two hours ago with no browser seen in the last two hours is deleted, which frees their place. What they wrote stays until the night.
- **Somebody signed in** with a real account is asked to sign out first: the demo never replaces a real session.
- A visitor's browser stays signed in for a day at most.

### How it is tested

- `api/demo_test.go`: every route decided; the list for each rule above, route by route (`TestWhatAVisitorMayCall`); the gate keeps a visitor in the demo's workspace, by the path too (`/api/w/demo/../acme`); the demo is made with everything listed above, a visitor walks in as an account with no address and no password, a real session is not replaced, the address limit and the cap hold, a visitor's doing is not written in the security log, the about page counts nothing of the demo, and the night takes all of it away - rows and files - and makes it again; off, nothing is left.
- `probes/demo.ts`, against a running server with `DEMO=on` (a boot of its own in `ci.yml`): a visitor walks in, finds the demo filled, talks in it, and then tries each of 33 forbidden things one by one, reaches for a real workspace and a real person, sends a file past the cap, and fills the cap.
- `e2e/demo.e2e.ts` and `e2e/phone-demo.e2e.ts`: from the landing through the door into the demo, the banner on every page, voting and writing, nothing forbidden offered, the pages outside the demo sending a visitor back; on the iPhone of the release check, the door and the banner by a finger.

## The night

At 03:00 UTC (borgo's schedule, `piazza.demo.reset`, one process of the instance however many share the database) the demo is taken away and made again, in one transaction:

1. the demo workspace goes, with every room, message, file, reaction and conversation in it (as when an owner closes a workspace);
2. every account of the demo goes: the people of Cobble Lane, its bots and every visitor; their browsers are signed out of their sockets;
3. Cobble Lane is made again, dated from that moment, so it always reads as this week's.

The files - attachments, faces, emoji - are deleted after the transaction commits; the new ones are kept before it, and taken back if it fails. A visitor walking in during the reset waits for it and lands in the new demo.

At the start the demo is made if there is none. Turned off (`DEMO=off`, or the variable removed), whatever an earlier run left is taken away at the next start.

The demo needs the address `/w/demo`: if a workspace of the server already has it, the demo is not made and the log says why.

## What the real instance sees of it

Nothing, as far as its numbers go:

- **Statistics**: the instance's (*Admin → Statistics*) and the workspaces' leave out the demo's accounts, messages, files and calls; the demo workspace has no statistics of its own.
- **The about page** (`/api/stats`) counts no workspace, room, message or person of the demo.
- **The admin pages**: the demo's accounts and workspace are not listed and not counted in the overview.
- **The security log**: nothing a visitor does is written in it.
- **The first account**: an empty server stays empty while the demo is in it. Its first real account is still made its admin, and `SIGNUPS=invite` still lets that first account in.
- **Analytics**: piazza has none (no script in the browser, no telemetry), so there is nothing to tag. A front proxy's access log (`PIAZZA_ACCESS_LOG=on`) sees the demo's requests like any others: `/demo`, `/api/demo` and `/w/demo/...` are how to tell them apart.
- **Exports**: nobody can export the demo workspace. Its owner is one of its made-up people, who has no password and never signs in, and visitors may not export.
- **Backups**: `deploy/backup.sh` dumps the whole database and copies the files, so the demo **is included**, as it was at the time of the backup. A restored backup brings that night's demo back with it, and the next night replaces it. It weighs little: 33 messages, nine accounts and 103 KB of files and pictures as made (measured; the small copies of its four pictures come on top), plus what visitors wrote that day.

## Privacy

A visitor is an account like any other while it lasts, so the server keeps what it keeps for any sign-in: the session, with the browser's name and the address it came from, and the attempt counts by address. All of it goes with the account: at the night's reset, or two hours after the visitor was last seen. The page before the button says so, and the banner on every page says not to write anything private: everyone in the demo reads the same rooms.

## Settings

| Variable | As shipped | What it does |
| --- | --- | --- |
| `DEMO` | `off` | `on` makes the demo and puts *Try the demo* on the landing. Anything but `on` or `off` stops the start, as a typo should. |
| `DEMO_VISITORS` | `100` | Visitors at once, 1 to 1000. |
| `DEMO_UPLOAD_KB` | `512` | The largest file a visitor may send, in KB, 0 to 10240; `0` sends none. Never more than `MAX_UPLOAD_MB`. |

The demo stays off, with a line in the log, on a server whose door would not let a visitor in: `SIGNIN=provider` (nobody comes in without the provider) or `REQUIRE_TWO_STEP` set to anything but `off` (a visitor has no second step).

## Before turning it on for a public server

- A demo anybody can enter is a place anybody can write in, until the night. The limits above bound how much; they do not choose what. Reports (*Report this message*) go to the demo's admins, who are made up: nobody reads them. Whoever runs the server reads the demo like any visitor, and deleting a message there means `DELETE FROM messages` by hand, or waiting for the night.
- Files are what needs most thought: a small picture anybody can put up and anybody with one click can see is still a picture anybody can put up. `DEMO_UPLOAD_KB=0` takes files out of the demo entirely.
- The cap can be filled on purpose by somebody with many addresses; the demo then says it is full until two hours pass or the night comes. Nothing else of the server is affected.
