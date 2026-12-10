# Changelog

What each version changes for whoever runs or uses piazza. Versions follow the tags, and so does `:latest`; `:edge` follows `main`.

## 0.8.0 (not released yet)

### A phone that rings

Migrations `0050` to `0052` run by themselves. One new setting, `NOTIFY_DETAIL_MAX`; with nothing set everything says what it said in 0.7. [docs/phone.md](docs/phone.md) has the reasons, with their sources.

- **On an iPhone, every notification is shown, and a tap opens its room.** Five things stood between piazza and a phone that rings, and each is fixed. The service worker showed nothing when a window was in sight or when it could not read a push - and an iPhone takes every subscription away from a site at the third push that shows nothing: it now always shows something. The server decided who was "not here" for a whole workspace, and so pushed somebody about workspace B while they read workspace A, where the worker swallowed it: it is shown now, and presence is counted by page (below). A subscription the phone dropped stayed dropped until the switch was turned again, because an iPhone never says it dropped one: it is now asked about every time piazza is opened, on any page, and made again. And a tap did not always open the room, which is the phone's own bug: every push is now a *declarative* web push message, which an iPhone (iOS 18.4 and later) shows and opens by itself without waking the worker; every other browser hands the same bytes to the worker, as before. Where the phone still opens nothing, the app offers the newest unread notification in a bar at the bottom when it comes to the front.
- **A tab on an iPhone is shown the way to the Home Screen.** There a tab has no notifications at all, of Safari or of Chrome. Where it used to read "this browser has no notifications", the settings now show the steps to add piazza to the Home Screen, for the browser one is in and for the other, and the list of workspaces says it once, until it is put away.
- **A number on the icon.** The installed app shows how much waits for you - where you were named, and what was written to you face to face - on its icon, set when it is opened, when something is read, and by each push. The manifest has an `id`; an iPhone gets an icon with no black corners and a first screen that is not a white page, for every size of iPhone.
- **What a notification says** is a choice: who wrote, where and the first words (as before); who wrote and where, and nothing of what was said; or only that something waits. Each person chooses in their settings, for every device and for the letters about mentions and direct messages; a workspace's owner or an admin sets the most a notification about that workspace may say; and `NOTIFY_DETAIL_MAX` the most any may say on the instance. The most private of the three is what is written - in a push, in a notification of an open tab, in a letter, in a reminder, in a call. With *only that something waits* a letter names nobody, no room and no workspace, and its link goes to the list of workspaces; the day's letter counts a room it may not name without naming it.
- **A browser that is signed out is told nothing more.** A subscription to notifications now belongs to the sign-in it was made in. Signing out removes it at once; a browser signed out from another one, by a change of password or by its time running out is sent nothing, and its subscription is deleted. Before, a phone somebody had signed out of went on receiving the first words of their messages.
- **Without a connection, piazza opens.** Once it has been opened before, the installed app (and any browser with a service worker) answers a page it cannot fetch with an offline page: your rooms as they last were, a clear word that there is no connection, and the way back by itself when it returns. No page of the app and nothing the server said is kept in the browser: names and counts only.
- **What is written with no connection is sent when it is back, once.** In a room, a thread or on the offline page, a message that cannot be sent waits on the device, shown above the field with *Send now* and *Discard*, and goes by itself when the connection returns, when piazza is opened or looked at, and every twenty seconds in between (no browser on an iPhone sends anything in the background). Every message a browser sends now carries a key, and the server says a key once: one whose answer was lost in a tunnel and is sent again is not said twice. A message that waited more than a day asks before it goes. Words only, not files.
- **Signing out leaves nothing behind**: the rooms kept for the offline page, the messages still waiting, the drafts, the switch for notifications and the subscription all go, and the same happens when a session is found ended or somebody else signs in on that browser.
- **Away.** Somebody with piazza open who has not touched it for five minutes is shown with their lamp turned down, and what is for them goes to their phone as if they had left; touching it brings them back at once. A page that is hidden or closed says so, and no longer counts as here for fifty more seconds - which is how a message sent just after a phone went into a pocket was lost. Presence is still held in memory only.
- **A sound for a message**, two soft notes made in the browser, for whoever turns it on in their settings: off as shipped, on that device only, no file fetched.
- **The language of the public pages can be chosen.** The landing, the doors (log in, sign up, forgot, reset, invite, confirm), about, privacy, terms and the page for an address that is not there followed the browser's language and offered no way to change it. Their header now has the nine languages, each under its own name, the one in use marked: plain links that work with no script, with a keyboard and read aloud, two letters wide on a phone. The choice is kept in a cookie that wins over the browser's language, is the same choice as the one in a person's settings (changing either changes the other, and signing out leaves the door in your language), and a new account starts with it as its own. The pages kept one copy for each language are found by the choice too, and every answer says it depends on the cookie.
- **The phone check is in the repository and in CI.** `bunx playwright test --project=phone` runs piazza in WebKit with the profile of an iPhone 16 Pro with Chrome: the key flows by a finger, nothing wider than the screen at 360, 393, 402 and 430 on every page, everything to press on the screens 0.8 touched as large as a finger, the way to the Home Screen for both browsers, the offline page and the queue, the language of the public pages. The check that was run by hand before 0.7 and kept out of the repository is `e2e/phone-flows.e2e.ts` now. A release is not built without it.

**For whoever runs piazza:** set `PUBLIC_URL` if you have not: a notification's address is built from it (without it, from the address each browser subscribed from). If a cache stands in front of piazza, it must not share pages between visitors: the answers say `private` and `Vary: Cookie`. Browsers subscribed before 0.8 go on being written to, and take their sign-in's name the next time they are opened.

**Not yet:** none of this was run on a real iPhone by the tests - no engine on a desk is one. [docs/phone.md](docs/phone.md#what-only-a-real-phone-can-say) lists the nine things to try on the phone itself before a release, among them the height of Chrome's bars, which nobody publishes.

### Governance and the supply chain

Migrations `0075` to `0078` run by themselves; nothing has to be set, and with nothing set every workspace keeps what it kept.

- **An admin deleting somebody's message is written down.** It was written nowhere. It is now a line of the security log (`message.deleted`) and of the workspace's record: who deleted, whose message, in which room, when - never what it said. A message deleted by its own author is nobody's business and is not written. Found unrecorded beside it, and now in the security log too: a room made public or private, archived or reopened, or turned into a room of announcements (`room.changed`), a room deleted (`room.deleted`), somebody let into a private room or taken out of a room by another (`room.member-added`, `room.member-removed`), and an admin closing somebody else's question (`poll.closed`). Nobody edits another person's message in piazza, whatever their role: there was nothing to record there. [docs/security-log.md](docs/security-log.md)
- **A token calls what is on a list.** What a bot's token could reach was everything under a workspace except a dozen words to avoid: a route added later was open to tokens unless somebody remembered. It is now a list of routes, each with what it asks of the token, to read or to write ([`api/tokenroutes.go`](api/tokenroutes.go)); every other route answers `403`, and a test fails when a route is added without a line there. What a bot could usefully do, it still does. What changes: a token no longer joins or signals a call (it never could speak in one), changes or deletes a room, takes somebody out of one, or reads what a workspace lets its members do - and it deletes only its own messages, whatever its role.
- **A token of your own.** A member - not a guest - cuts a token under *Your tokens*, to run a script as themselves in one workspace: named, reading or writing or both, ending on a day at most a year away, shown once and kept as a SHA-256 fingerprint. It opens the rooms its person reads and nothing that is an admin's, an owner's or an account's, in no other workspace. Its person lists and withdraws their own; an owner lists everybody's, never the tokens, and withdraws any; leaving, being removed, deactivated or made a guest withdraws them all, and so does a password changed or reset and *sign out everywhere else*. Made, withdrawn and each day's first use are lines of the security log. `PERSONAL_TOKENS=off` switches them off. Migration `0075`. [docs/integrations.md](docs/integrations.md#a-token-of-your-own)
- **How long things are kept, by room and by kind.** Beside the workspace's one number: a room's own rule (so many days, or for good), a rule for conversations between people, and shorter ones for files and for voice messages, which then leave messages that stay. A pinned message still stays. **Nothing is deleted on a guess:** the form first counts what the rules would delete now - messages in rooms, between people, files, voice messages, the oldest of them, and what is spared - and only then saves; the count and the sweep are one statement. `RETENTION_DEFAULT_DAYS` is what a new workspace starts with. A workspace's export carries the rules and an import takes them. Migration `0077`.
- **Legal holds.** An owner places a hold on a room, or on what a person wrote, with a few words of why. While it stands retention deletes nothing it covers; a message deleted by hand leaves its room and is kept aside, read by nobody in the app; the room cannot be deleted nor the workspace closed. A hold keeps and opens nothing. Who set it, when and why is listed for the owners alone; setting and releasing are lines of the security log. Released, what was kept aside is destroyed. The owner's export carries the holds and what they kept (`holds.json`, `held/`). What a hold does not do - an account deleted by its own person, conversations in an export - and how to reach what nobody may read in the app, as a procedure that is logged, is in [docs/retention-and-holds.md](docs/retention-and-holds.md).
- **Reporting a message.** *Report to the admins*, in a message's three dots: a kind and, in your words, why. The admins and owners find it under *Reports*, with the message as it was then; what was said around it and the way to the room are shown only where they can read the room already - of a private room or a conversation they are not in, the reported message and nothing else. They resolve it, removing the message or not, or dismiss it, and the reporter is told what was decided, in the app, by a notification and by a letter, never by whom. Ten reports an hour for one account. A decided report is deleted after 180 days. `REPORT_CONTACT` is where anybody writes to whoever runs the server about something against the law - the notice-and-action point a public instance owes - shown on the terms page and wherever a message is reported. `MESSAGE_REPORTS=off` switches reporting off. Migration `0078`. [docs/reports.md](docs/reports.md) An admin whose own message is reported is not shown the report and does not decide it.
- **Settings from the admin page.** `/admin` → *Settings*: an instance admin decides who may sign up and open or import a workspace, the limits, voice messages, search inside files, tokens and reports, how long the security log and drafts are kept, and what the public pages say - with no restart. **What the page decided stands before the variable of the same name; taken back, `.env` holds again**, and the page shows both, and who decided. `.env` and the page are read by one rule. Secrets, the addresses of other services and what guards the door (`SIGNIN`, `REQUIRE_TWO_STEP`, the session lengths, `PASSWORD_MIN_LENGTH`, `INSTANCE_ADMINS`, `RATE_LIMITS`) stay in `.env` alone, on purpose. Every change is a line of the security log. Migration `0076`. `MAX_WORKSPACES_PER_USER` and `MAX_MEMBERS` are now refused at start when negative or a fraction. [docs/configuration.md](docs/configuration.md#from-the-admin-page) The security log is kept longer from the page, never shorter than `.env` says.
- **`/accessibility`**, in the nine languages and linked from every public page: what piazza aims for (WCAG 2.1 AA), what the operator says of this server (`ACCESSIBILITY_STATUS`, `ACCESSIBILITY_NOTES`; until they have said it, that nobody has checked), and whom to tell. The privacy page says what 0.8 keeps - one's own tokens, reports, the rules of retention, legal holds - and now says truly that an owner's export holds the private rooms they are not in; the terms page says how to report.
- **The image is signed, and says what is in it.** The release workflow signs the pushed image with cosign, keyless, from the workflow's own identity; lists what it holds as SPDX, for each platform, attested to the image and attached to the GitHub release; and both workflows take every action at a commit, not a tag. Before an image is built, `govulncheck` fails the run on a known vulnerability in Go code piazza calls, and Trivy, taken by digest, on a HIGH or CRITICAL one in the image that has a fix - each with an allowlist whose entries need a reason and a day to look again. The image now takes Debian's fixes when it is built. [docs/verifying-a-release.md](docs/verifying-a-release.md)
- **Papers.** [docs/legal/](docs/legal/): templates for a data processing agreement, a list of sub-processors, a record of processing and an accessibility statement - templates, to complete with your own counsel, not legal advice.
- **Docs that had stopped being true**: `SECURITY.md` on invites (hashed since 0.6), and the README on invites, drafts, and what is tested.

## 0.7.0

Built on borgo 1.3. Migrations `0043` to `0049` run by themselves; nothing has to be set.

- **Voice messages.** With nothing written, the composer's button is a microphone: a recording with a timer, sent with the arrow or thrown away with the bin, up to five minutes (`VOICE_MESSAGE_SECONDS`), and played in the room with its length and its shape, drawn from how loud it was as it was said. The browser asks for the microphone when the button is pressed and is let go of it as soon as the recording stops; one refused says how to allow it. It is a file like any other - `MAX_UPLOAD_MB`, `MAX_STORAGE_MB`, the bucket, retention, deletion, the workspace's export and import, and the same check before anybody hears it - that the api takes only as WebM, Ogg or MP4 audio and serves only as a sound. `VOICE_MESSAGES=off` takes no new ones. Migration `0043` adds its length and shape to the attachments.
- **Slash commands.** A slash at the start of the composer opens a menu of commands in the page's language, narrowed as one types and taken with the keyboard: `/status` (with `for 2h`), `/away` and `/back`, `/mute` and `/unmute`, `/topic`, `/invite @name`, `/leave`, `/poll "question" "choice" "choice"`, `/remind 30m what`, `/shrug` and `/me`. Each is the call its button makes, asked what the button is asked. A slash that names no command is not sent, and says so; two slashes send one. A room's outgoing webhooks whose word begins with a slash are in the menu too, with the bot that hears them (`GET /api/w/{workspace}/channels/{channel}/commands`, to whoever reads the room). Fixed beside it: `¯\_(ツ)_/¯` lost its arms to italics.
- **Search finds a file by the words inside it**: a pdf, a Word document (`.docx`), and a file of text - notes, markdown, csv, json, source code. The file is shown among the files of a search with the piece of its words around what was looked for, marked, under the same rule as everything else: only by whoever may read its room, and not once its message is gone. The words are read by the work queue a moment after the upload, one file at a time, in pure Go with no new dependency and nothing run beside it, within bounds (32 MB of file, 128 MB unpacked, 300 pages, 100,000 characters, thirty seconds); a pdf with a password, a scan or a broken file is passed over. They are kept beside the file with an index like the messages' own, and go with it. Files sent before 0.7 are read by a backfill that starts by itself, fifty at a time. `FILE_SEARCH=off` reads nothing and forgets what was read. Migrations `0044` and `0045`.
- **Sections of your own in the sidebar.** *New section*, under the rooms, makes a section with a name of your choosing - *Clients*, *Team* - and rooms and conversations go into it dragged with a mouse, or from a menu in the room's header beside the star, which is the way on a phone and from the keyboard. A section folds and opens from its heading - folded, it still shows the room you are in and what waits, with the count beside its name - and its three dots rename it, move it up or down, or delete it, which puts its rooms back where they were. Up to 50 in a workspace, a name of up to 40 characters, no two alike. They are each person's own, in each workspace: kept by the server, the same on every device, and drawn again at once in every open tab. Nobody else reads them, the owners and the workspace's export included; a room the person can no longer read is in none of them and is let go of for good, and they are in the person's own *Take a copy*. Migration `0046`.
- **A draft follows you to your other devices.** What is half written in a room or a thread was kept in one browser; it is now also kept on the server for its writer, a moment after the typing stops, and the phone opens with what the laptop began. Another tab or device with the same room open follows the changes, but never while somebody is typing in it: the words being written there stand, and go up at the next pause, the last word winning. Sending clears the draft everywhere, by the server itself. Only the words, never a file on its way, and nobody else reads them - not an owner, not the workspace's export; they are in their writer's own *Take a copy*. A draft goes when it is sent, when its writer can no longer read the room, after `DRAFT_DAYS` (`30`) untouched, and with the account. A person keeps 200 at most, the oldest giving way. What a browser keeps is under the number of the person who wrote it, so two people sharing a browser never open each other's, and signing out forgets it. *Settings → Your data → Keep drafts on this device only* keeps them in the browser alone and deletes at once every draft the server held. The privacy page says so. Migration `0047`.
- **Statistics, for the owners and admins of a workspace,** under *Statistics* in their sidebar, and for the whole instance at `/admin` → *Statistics*: messages and how many people wrote them, files sent and their size, voice messages, calls, and the members (on the instance, the accounts), by day or by week, over 30 days, 90 days, a year or any range up to two years; the public rooms by name, and the private rooms and conversations each counted together, never named; *Download as CSV* for each. Counts only: no count of one person's messages, no list of who writes most, no word of what was said. Where fewer than three people wrote in a room on a day, nothing of what happened there is shown - messages, files, voice messages, calls - and it is left out of every total, week and sum of rooms, so that no subtraction finds it; three is the least `STATS_MIN_COUNT` can be. Each chart is SVG drawn by the page, with no library, and an image with a sentence for a screen reader; the same numbers are a table beside it. The counts are made every hour from the messages and files themselves into rows by day and by week, in UTC, and kept as counts: a message deleted later is still in its day. A server that upgrades counts its last two years at the first start. Migrations `0048` and `0049`, the second a block range index on when messages and files were written, built without locking anything.
- **A new landing page.** What an anonymous visitor sees at `/` says what piazza does and shows it: the app standing in the sky of the visitor's hour behind the borgo, by day or after dark, then threads, search, calls, files, bots and Slack's export, what piazza keeps safe and how, the four hours, a phone and the nine languages, and the one command with a button that copies it. Every sentence of it is in the nine languages. It still sends none of the app's JavaScript: one small file of its own copies the command and lets the sections rise into view, and with less motion asked for they are simply there.
- **Its own letters.** The headings are set in Fraunces (OFL-1.1), served by piazza itself, so they look the same on every system; the Latin alphabets only, so Russian, Chinese, Japanese and Korean keep the system's book faces. About 36 kB is preloaded, and a fallback fitted to its measures keeps the page from moving while it loads. No request leaves for another host.
- **A card drawn by the instance.** A link to the landing page pasted somewhere shows a picture drawn by the server at `/og.png`: the square at noon and the instance's own address. Only where `PUBLIC_URL` is a scheme and a host, never from what a request says; without it there is none, as before.
- **The screenshots are made at build time** in AVIF and WebP at the widths a screen needs, their metadata stripped, with their box kept while they load.
- **`BORGO_NOINDEX=1`** asks search engines to list nothing of an instance (every answer carries `X-Robots-Tag: noindex`, and `/robots.txt` disallows all): for a family's or a company's server. The compose file passes it on.
- On a phone, the header of the public pages no longer shows the About and Self-host links it has no room for.

**For whoever builds piazza:** Bun 1.4.5, Go 1.27.4 and React 19.3 are the floors now (the released image already meets them). The image no longer carries the build's cache of picture sizes. borgo's access log, when `BORGO_ACCESS_LOG` is on, now writes each address as its route - `/invite/[token]`, not the token - and a `kind` for each request; piazza's own Caddy log is unchanged.

## 0.6.0

What whoever runs piazza for a company asks before handing it over: who may sign in and how, who is in and until when, a log of who did what to the doors, and work that is not lost when the server restarts. Migrations `0031` to `0042` run by themselves (not every number in between is used); nothing has to be set, and with nothing set every door works as in 0.5.

- **Pictures are shown from a small copy.** A picture in a room is a copy of at most 640 pixels, and in the lists of files one of 160; the lightbox and the download are the picture as sent. The copies are made by the work queue just after the upload, in pure Go (jpeg, png, the first frame of a gif, webp), upright as the camera said, with none of the original's metadata - no place, no camera, no time. The room knows a picture's size before it loads, so nothing jumps. A gif is still shown as itself in a room, because it may move. Each copy is served after the same check as the picture. Migrations `0040` and `0041`; pictures sent before 0.6 get their copies from a backfill that starts by itself, fifty at a time. The original keeps its metadata: piazza does not change what was sent.
- **A picture of more than 50 megapixels is a file.** Its size is read from its header and it is never decoded, by the server or in a browser: it is shown as a file to download. Before, it was drawn inline for everybody in the room.
- **Each file says how far it has gone.** The composer shows every file on its way with its progress, a button to stop it, and what went wrong on its own line - too big, a full workspace, the connection - with *try again* where trying again can help. On a phone, each is a full-width row with buttons a finger can press. A picture being sent is shown from the phone's own copy.
- **Files in a bucket.** `STORAGE=s3` keeps attachments, faces, emoji and the small copies in a bucket of any S3-compatible service (`S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION`, `S3_PREFIX`, `S3_PATH_STYLE`). The bucket stays private: piazza signs its own requests and streams every file after its own check, with ranges for videos. Incomplete settings stop the boot. `./dist/api move-files` copies the files of the volume into the bucket, and can be run twice (docs/self-hosting.md#files-in-a-bucket). With `STORAGE=s3` the backups write no tarball of the files - **back the bucket up yourself**, with versioning or a copy to another bucket. One new dependency, `golang.org/x/image`, for webp and for scaling; the S3 client is written in piazza, on the standard library.

- **The access log cuts the secrets some addresses carry in their path.** An invite, a password reset, an email check and an incoming webhook carry their secret in the path, which the access log of the https profile wrote as it came. The segment after `/invite/`, `/invites/`, `/reset/`, `/verify/` and `/hooks/` is now cut, in the address and in the Referer. **Take the new `Caddyfile`**: an access log written by an older one may hold such links, and an invite or a webhook address found there still works until it is revoked.

- **Work that survives a restart.** Letters, notifications to closed browsers, posts to outgoing webhooks and the cards under links were done after the request by the process alone: one that failed was a line in the log, and a restart lost whatever had not gone yet. Each is now a row in the database (migration `0037`), written with the change that causes it where it can be - a message and its webhook posts, a reset link and its letter, an invite and its letter, the day's digest and its claim, a reminder and its push - and done from there, by a few at a time for each kind. What fails is tried again later each time; what fails every time is given up and kept, with the reason, for thirty days. A stop lets what is running finish for ten seconds and puts back the rest; a process that died lets go of what it held after a minute or so. Two processes on one database never take the same job. Nothing to set. Not yet: the letter about a mention and the push about a message are written just after the message, not with it, so a crash in that instant still loses them.
- **Admin, Work:** `/admin?tab=work` counts each kind of work by what it is doing and lists what was given up with its reason - addresses cut to their host, tokens taken out, nothing of what the job carries - with *retry* and *throw away*. Both are written in the admin page's record.
- **Outgoing webhooks are tried again**: ten tries over up to three quarters of an hour, for a timeout, a refused connection, `408`, `429` or a `5xx`. A post carries `X-Piazza-Delivery`, the same on every try of it, so an address can tell a post it has already seen. A hook now stops after twenty *deliveries* in a row that failed, each after all its tries, rather than twenty tries.
- **A reminder reaches a closed browser.** It rang only in open tabs; with no tab of the workspace open it is now also sent to the browsers you allowed to notify you, unless it is your quiet time.
- **A letter sent twice is one letter**: a retry carries the same `Message-ID`. A letter the relay refuses for good is not tried again.
- **Deactivating a member.** Owners and admins can deactivate somebody: the workspace is closed to them at once - every route, and the live connection is cut - while everything they wrote and sent stays, under their name and marked *deactivated*. *Bring back* returns them with their role and their rooms. Admins deactivate members and guests; admins and owners are an owner's to deactivate, and the last owner cannot be. Removing somebody and the instance admin's suspension are unchanged.
- **Guests with a last day**, set when inviting or later on the People page. After it, the guest is refused on every request and, within a minute, listed as deactivated; bringing them back asks for a new day or none.
- **Links for many people and invites by the hundred.** A link can let in up to 500 people and stay open from 1 to 30 days; whoever wrote it, or an admin, takes it back, and the People page counts its uses and names who used it. Up to 100 addresses can be pasted at once, each getting its own invite for one person and a week: mailed where mail is set up, otherwise shown once. Any invite can name rooms to land in besides the defaults, by the same rules as adding somebody to a room. `MAX_MEMBERS` and the workspace's *invite* permission apply to all of them; creating links and lists has limits of its own (10 and 5 an hour per account).
- **Invite links are stored hashed.** New invites keep only the SHA-256 of their link, so the database alone opens nothing; the People page therefore shows a link only once, when it is written. Links written before 0.6 still work until they expire. With `SIGNUPS=invite`, a link for many starts at most as many accounts as it lets people in.
- **The People page** shows who is a guest until when, filters everyone, members, guests and the deactivated, and lists the invites waiting with their uses.
- **A security log.** Sign-ins with the password, through the identity provider and with the second step, and the ones that failed with why (never what was typed); signing out and browsers signed out; passwords, addresses and second steps changed, recovery codes used; bot tokens made, given anew, taken away and used (once a day per token, not every call); webhooks made and removed; exports; roles changed, people shown the door, settings, a workspace renamed or closed; what instance admins did to accounts. Each line has the time, who and to whom, the network the request came from - cut to its /24 or /48, never the whole address - and the browser's family, never its user agent. Migration `0035` adds the table; nothing has to be set.
- **Who reads it.** Each person reads their own sign-ins and what changed on their account under *Recent activity* in Settings, with *This wasn't me* pointing to signing every other browser out and changing the password. A workspace's owners read what touched its keys, people and settings from *Workspace settings*; never another workspace's lines, never anybody's sign-ins. Instance admins read everything on the admin page, under *Security log*.
- **Filtered and downloaded** by kind and by days, as CSV or JSON, up to 100,000 lines at a time. A cell a spreadsheet would run as a formula is begun with an apostrophe.
- **Kept a year**: `SECURITY_LOG_DAYS` (`365`; `0` keeps every line), swept every hour in batches. The log outlives the workspaces it names. The privacy page says it is kept.
- What it may never hold - a secret, a message, a whole address - is written down in [the security log](docs/security-log.md) and checked by tests and by a probe. Sign-in attempts refused by the attempt limits before the password is checked are not written.
- **Sign-in through the identity provider only.** `SIGNIN=provider` makes the provider the only door, on the server and not only on the pages: a password signs nobody in, makes no account, is not reset and is not changed, and a browser signed in with one before is signed out. The accounts `INSTANCE_ADMINS` names keep their password for the day the provider is down, and each use of it is written in the admin log. Needs the `OIDC_` settings, and refuses `SIGNUPS=invite` beside it. As shipped, `password`: nothing changes. An account the provider made cannot change its address or delete itself from Settings under it: an admin deletes it.
- **How long a browser stays signed in.** `SESSION_LIFETIME` (`14d`, as before) and `SESSION_IDLE` (`off`, as before) are checked at every request, and the open sockets of a browser whose time is over are closed within seconds. The heartbeat of an open page is not counted as a use. A workspace's owner may ask for less for the people in it, never for more; since a browser is signed in to the whole server, they are held to it everywhere on it.
- **Password rules.** `PASSWORD_MIN_LENGTH` (`10`, as before), and a new password is refused if it is one of about 10,700 common ones, shipped in the app and checked there, or contains the username or the name in the address. At sign-up, change and reset; passwords already set keep working.
- `/admin` says what is in force of all three, read from `.env`.
- Migrations `0031` and `0032` run by themselves; the second builds an index without locking the sessions table. Browsers past their time are marked ended at the first start, and drop off the list of where one is signed in.
- **Letters and notifications in the reader's language.** The reset, the confirmation of an address, an invite, a mention or a message missed, the day's letter, and what a closed browser is told about a message, a call or a reminder are written in the language the person chose in settings - or, while they follow their browser, the one it asked for at sign-up or when the setting was last saved (migration `0042` keeps it). An invite to an address with no account is in the inviter's language. Dates and counts are written as that language writes them. The words are the pages' own tables: `bun run build` writes them for the Go binary, and a binary built by `go build` alone writes in English and says so at start.
- **Refusals in the reader's language.** What the server says when it refuses something - under a form, in a toast - is shown in the page's language, the sentences with a number or a name in them included. The api still answers in English, for scripts. A test fails when a refusal has no words in one of the nine languages, or is put together in a way no table can hold.
- **A workspace's export is the whole workspace, and piazza reads it back.** *Take it with you* prepares a zip in the background - every room, private ones the owner is not in and archived ones included, the messages with their threads, reactions, earlier versions, polls and pins, the files themselves, the people with their roles (deactivated ones too) and addresses, the groups, the emoji and the settings - and the owner downloads it once, within a day. Conversations face to face stay out, as before: they are their people's. `GET /api/w/{workspace}/export` is now this zip, at once, for a workspace up to 20,000 messages and 64 MB of files, and refuses a bigger one. **A script that read the old JSON must change.**
- **Bringing a workspace in**, at `/import`: an export of piazza, from this server or another, or **Slack's export of a workspace**, into a new workspace at an address nobody holds - never into one that exists - in one transaction, with its progress and a report of what was left out and why. `WORKSPACE_IMPORT` (`admins`, or `creators`) says who may, `IMPORT_MAX_MB` (`1024`) how big an archive is; it is sent in 8 MB pieces and resumes after a dropped connection. Sizes, `MAX_UPLOAD_MB`, `MAX_STORAGE_MB` and `MAX_MEMBERS` hold; an archive with a path out of itself, or that unpacks to more than it says or than ten times `IMPORT_MAX_MB`, is refused whole.
- **People in an import.** An instance admin's import finds people by address among the accounts here; anybody else's finds only the importer. Everybody else becomes a placeholder that keeps their messages under their name, signs nobody in and holds no place, and is claimed by an *invite to claim* from the People page. From Slack: channels, private channels and conversations when the export holds them, threads, reactions with a standard emoji, pins, edited marks, mentions and channel links, Slack's formatting. **Files in a Slack export are not fetched** - they open only with a Slack token - and each message says which file it had.
- Migration `0038` adds the transfers table, placeholders and invites to claim. The security log writes `import.workspace` and `member.claimed`; `export.workspace` is now written when an export is asked for.

## 0.5.1

A phone again. 0.5.0 said piazza worked in a hand, and on a real iPhone it did not: its checks ran in an engine that keeps nothing for a notch or a home bar, and closed every layer with a key no phone has. Nothing to migrate, nothing to set.

- **The field of a room sits at the bottom of the screen.** The room for the home bar was counted twice, in the room and in the thread: the field stood some seventy pixels up, over an empty band.
- **The app is as tall as the screen.** It was sized by a measure of what is visible that phone browsers with bars of their own (Chrome on an iPhone, for one) report short: the app ended above the bottom of the screen. It is now pinned to the edges of the screen, and measured only while a keyboard is up.
- **What opens over a room is a sheet that stays on the screen.** The emoji picker, the menu of a message, pinned messages, a poll, send later and the devices of a call were drawn inside the list they were opened from, and a phone's browser placed or cut them by that list: a sheet half off the screen. They are now drawn over the whole page.
- **Every sheet has a button that closes it**, and so has the drawer. Until now the only way out was a touch on the page beside them, which is nowhere when a sheet has left the screen.
- **A touch beside a sheet closes it and does nothing else.** It used to also press whatever the page had under the finger.
- **The tools of a touched message are reachable.** For a message at the foot of the room they opened under the field.
- **The drawer keeps its margins**, which the notch's own had replaced with none, and closes when it opens the list of rooms to go to.
- The checks that should have caught this now exist: a run with an iPhone's notch and home bar, and one that drives every layer the way a finger does and fails on anything a finger cannot reach or close. A pass on real phones before a release stays the rule this one was shipped without.

## 0.5.0

Six things a team asks of a chat before it moves in, and a phone that works. The seven migrations, `0023` to `0030` (there is no `0029`), run by themselves; nothing has to be set.

**Read before updating:**

- **A backup now needs the `.env` it was taken under.** Secrets in the database are sealed with a key that is in `.env`. Keep a copy of `.env` away from the backups; [self-hosting](docs/self-hosting.md#the-key-that-is-not-in-the-backup) says how the key is changed.
- **Bots that answer:** an answer sent with `replyTo` now stays in its thread. Send `alsoInRoom` with it to say it in the room as well.
- **The update takes a moment on a large server:** the search index is built without locking, about five seconds for every 100,000 messages, before the port opens. Postgres 18 and a UTF-8 database are needed.
- **Calls across the internet need a relay.** Without one they connect on the same network; `docker compose --profile voice` runs one. See below.

- **Talking aloud: voice, video and a shared screen**, in a conversation face to face or in a room, for up to six people (`VOICE_MAX`, twelve at most). Face to face the other person is rung; a room shows that a call is on and whoever likes joins. Sound and picture go from browser to browser, encrypted between them; the server introduces the browsers and keeps who started a call, when, for how long and how many were in it. No STUN or TURN server is contacted unless the operator names one, so without a relay calls connect on the same network and may fail across NAT: `--profile voice` runs coturn with credentials that last a few hours. `VOICE=off` removes the feature. Larger calls need a media server, which this release does not include.
- **Threads are places.** An answer is written in the thread of what it answers and stays there, unless its author also says it in the room; the message shows how many answers, when the last, and whose. A thread opens beside the room, on a phone as a sheet, with its own field, and loads long conversations in pages from the first unread answer. Whoever wrote in a thread, was named in it or chose to follows it: new answers are unread for them, counted beside the rooms and listed on a new Threads page, while answers that name you stay in Waiting for you. `@channel` in a thread calls nobody, and a message deleted with answers under it remains as their place. Existing answers became threads and still show in their rooms.
- **Who may do what.** A workspace's owner decides whether every member or only the admins may open public rooms, open private rooms, invite people, call a room with `@channel` and `@here`, pin messages and add emoji; each starts where it always was. A room can keep its calls for its admins, and a call from somebody who may not make one is sent as plain words that ring nobody.
- **Leaving a public room, and where newcomers start.** A member can leave a public room: it goes off their list and stops counting and ringing, they can still read and search it, a message that names them still reaches them, and All rooms has the way back in. Admins mark the rooms newcomers start in; with none marked, newcomers start in every public room as before.
- **Search puts the best match first.** Words in a row, whole words and recent messages count most, with `sort:new` or *Newest first* for the old order. Every word must appear, in any order; `"quotes"` find words in a row. One or two characters now use an index, so Chinese, Japanese and Korean are searchable; wide and narrow forms match. Results mark every term and show the message around the first.
- **Secrets in the database are sealed.** The secrets of authenticator apps, what outgoing webhooks sign with and the keys of web push were stored as they are; they are now encrypted (AES-256-GCM) with a key that is in `.env` and not in the database, so a dump or a backup alone does not yield them. Nothing has to be set: without a `DATA_KEY` the key is derived from `SESSION_SECRET`, and existing rows are sealed at the first start. Set a `DATA_KEY` to keep the two apart.
- **The second step at sign-in, finished.** Setting it up shows a QR code, drawn in the browser so the secret goes to no other server. `REQUIRE_TWO_STEP` (`off`, `admins`, `everyone`) holds an account that owes a second step: it signs in and is taken to set it up, and nothing else opens until it has. `SSO_SECOND_STEP` says whose the second step is after the identity provider: `provider`, the default and what piazza already did, or `piazza`, which asks its own code too.
- **Incoming webhooks take what tools post to Slack**, as JSON or as a form: text, attachments and the common blocks are said as one message in piazza's formatting. The same address with `/slack` after it reads everything as Slack's. The room a payload asks for is ignored, its pictures and links are never fetched, and `<!channel>`, `<!here>` and any `@name` in it are said as words that ring nobody.
- **Fixed: the browser that turned the second step on fell off its own list** of browsers signed in, when it did so within a second of signing in.
- **piazza in a hand.** A phone was a narrow window, and it showed:
  - What opens over the page is now a sheet from the bottom of the screen: the emoji picker, the menu of a message, a thread, the pinned messages, the question, send later, the gif picker, the door of a room. Opened beside the thing that opened them, a picker under a message left the screen on the left, and a menu at the foot of the room opened under the field.
  - A touch on the page beside a layer closes it. On an iPhone it did not: iOS sends no mouse event for a part of the page that is nothing to press, and the layer stayed open until its own button was found again.
  - The field and whatever is open stay above the keyboard. iOS covers the bottom of a page with the keyboard instead of resizing it; the app is now as tall as what is left visible, and gives the sky's place to the room while a keyboard is up.
  - No field makes the page zoom. A field under 16px made iOS zoom in when it took the keyboard and never zoom back: every field is 16px on a phone.
  - Opening the emoji picker no longer brings the keyboard up over it: under a finger a search field takes the focus when it is touched, not before.
  - The way back to the latest message stands above the field, whatever height the field has grown to. It used to sit over the note of what was being answered.
  - The name of the workspace is one line, the head of a room is two, and both keep clear of the notch and the home bar: the room has two thirds of the screen where it had less than half.
  - In the list of workspaces a long name has its own line; on the landing page the sun and the moon cross the sky behind the words.
- **The public pages are translated.** The landing page, About, Privacy and Terms are in all nine languages, each read by a native reviewer. Until now only their header and footer were, and their text was marked as English.

## 0.4.2

Built on borgo 1.2. Nothing to configure, no migration.

- **The public pages follow your browser's language.** The landing page, About, Privacy and Terms are cached, one copy for everybody, and so were English from the first line to the last. They are now kept in each of the nine languages: the footer and the language the document declares follow what the browser asks for, and so does the header on About, Privacy and Terms. The text of these pages is still written in English only, and is marked as English for a screen reader.
- **No cookie for a visitor who only reads, without being signed in.** The cookie that protects forms was set by every page, the landing page included. It is now set with the first page that has a form. The privacy page says so.
- **A form posted from another site is refused whether or not the browser holds a cookie**, on pages and on the api. Before, a visitor who had never opened a page of this server was not covered.

## 0.4.1

- **A page says its language before any script runs.** On every page of the app the server writes the reader's language on the document and the page's title in that language. Before, both were English until the browser took the page over, and the title stayed English afterwards: a screen reader began reading Italian with English sounds, and a tab in a Japanese workspace was called "People".
- **An access log an operator may turn on.** `PIAZZA_ACCESS_LOG=on` makes the https profile's Caddy keep one, in Caddy's data volume: addresses cut to their network, what follows a `?` removed, cookies and the `Authorization` header dropped, a new file every day and none older than thirty days. Off as shipped. [Hosting for others](docs/hosting-for-others.md) says what a privacy page owes its readers once it is on.
- **Caddy's own log gets the same cuts to addresses, queries and cookies**, on or off: a request Caddy could not pass on to the app used to be written to the container's output with the full address and query.
- **Links to borgo go to its site**, [borgo.luigimicca.com](https://borgo.luigimicca.com), on the landing page, the about page, the footer and the README.

## 0.4.0

The version piazza is used all day in: what is done with a message besides answering it, what waits for whom, rooms that ring as loudly as each reader wants, a second step at sign-in, an identity provider, bots, and an interface in nine languages.

**Upgrading from 0.3:** the migrations `0011` to `0022` run by themselves before the port opens, and need no extension and nothing configured: every new setting has a default, and a server that sets none behaves as before, plus the features below. Three things to know before you update:

- **Take the new `docker-compose.yml`.** It names the settings 0.4 adds, and an old one passes none of them to the app. The `Caddyfile` did not change.
- **The installer, run again, now dumps the database first** into `backups/`, and stops without changing anything if the dump fails (`PIAZZA_NO_BACKUP=1` goes on without one). The files are put beside the dump when the app is running. From now on it keeps a compose file or Caddyfile edited by hand and writes the release's beside it as `.new`. On this first run over a 0.3 install it has no memory of what it wrote, so it replaces both and keeps yours as `docker-compose.yml.before-v0.4.0` and `Caddyfile.before-v0.4.0`; run it with `PIAZZA_KEEP=1` to keep yours in place and get the release's as `.new`.
- **The server now makes requests of its own**: it fetches the pages messages link to, for the card under a link, and sends notifications through browsers' push services. `LINK_PREVIEWS=false` stops the first; the second happens only for a browser whose person turned notifications on.

What behaves differently for the people already there:

- **Every invite now needs its writer to still be an admin** of the workspace, and one that makes an admin needs its writer to still be an owner. An invite written by somebody since demoted or removed stops working; write a new one.
- **The mute switch is a choice of three**: *rings for everything*, *only when you are named*, *never rings*. A room that was muted is on the middle one, which is what mute did.
- **Nobody is signed out.** A browser signed in before the update appears under *Where you are signed in* from its next sign-in on.
- A direct conversation can now hold up to nine people; the ones that exist are unchanged.

### Talking

- **The three dots on a message**: keep it for later, mark the room unread from it, copy its address, carry it to another room, be reminded of it, and see what it said before it was edited.
- **Following a conversation.** Whoever starts one and whoever answers hear of each new answer as if named. The thread says so, and has *stop following* and *follow it*.
- **Send later.** The clock beside the composer keeps a message for a time up to a year ahead. Whether its author may still write in that room is asked when the time comes.
- **Reminders**, about a message or about a note of one's own. They ring in the open tabs and wait until put away.
- **Questions with choices.** Two to ten choices, one answer or several, votes in the open, closed by whoever asked or by an admin.
- **A message's grammar grew**: lists with `-` or `1.`, headings with `#` to `###`, a fence that names its language and colours the code, and `:tada:` for the emoji by that name.
- **A workspace's own emoji**: up to 200 small pictures added by its admins and typed `:name:`.
- **The card under a link**: the title, a line and the site of the linked page, read by the server and by nobody's browser. No picture, so no third party learns who reads a room.
- **Conversations between several people**: up to nine, opened from the People page, found again by the same people.
- **A pdf is read in place**, in the overlay a picture opens in.
- `@channel` and `@here` are among the composer's suggestions, and so are groups.

### Rooms and people

- **A room kept at the top** of one's own list.
- **How a room rings**, per reader, in three levels. On a phone the star, the bell and how a room rings have a line of their own, clear of the room's name.
- **Rooms of announcements**: only the workspace's admins write, everybody reads and reacts.
- **A room made private, or opened**: closed to all but whoever has been in it, or opened to the workspace with its past. Whoever closes a room is in it. The room everybody starts in stays open.
- **Groups**: `@handle` names several people at once - those of them who read the room - and lets nobody in.
- **Quiet hours**, read on the clock of the place a person names, and quiet from now for a while. What is said is still counted and waits.
- **A status that ends by itself**, and a profile card that shows what time it is where somebody is.
- **Nine languages**: English, Italian, Spanish, Portuguese, Russian, Chinese, Japanese, Korean and Afrikaans. Each person chooses theirs in settings; until they do, the pages follow what their browser asks for, and dates are written in the same language. The landing, About, privacy and terms pages, the letters the server sends, what the api says when it refuses and the lines of a workspace's record stay in English.

### Finding things

- **Search filters** among the words: `from:`, `in:`, `has:file`, `has:link`, `before:`, `after:`. A filter alone is a search, and never a way into a room one cannot read.
- A search by words also shows the people and the files they name, and a hit shows the files it carries.
- **Files**: every file sent in a room one can read, or the files of one room.
- **Waiting for you**: one list, across rooms, of where one was named, called or answered and has not read yet.
- **Kept for later**: what one kept, for oneself alone.
- **Every key in one list**: `?` opens it from anywhere that is not a place to type.

### Notifications

- **With every tab closed.** Turning notifications on now subscribes the browser to web push. When its person is named, called by one of their words, answered in a conversation they follow or written to face to face, and no tab is open, the browser is sent a few words, encrypted for it alone. Nothing to configure; https only.
- **Words that call you**: up to twenty of one's own in a workspace. A message that says one, or is edited to say one, waits as if it named its owner.
- **A letter a day about what waits**, for whoever asks: how much is unread and where, and nothing of what was said.
- None of these, and no other letter, during quiet hours or for a room set to never ring.

### Security

- **A second step at sign-in**: a code from any authenticator app, asked after the password, with ten codes for a lost phone. Turning it on signs out the browsers signed in with the password alone. Six tries in five minutes, whatever `RATE_LIMITS` says.
- **The browsers one is signed in with**, each listed with what it is, where from and when, and signed out one at a time.
- **Signing in through an identity provider** that speaks OpenID Connect: `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, with `PUBLIC_URL`. [Self-hosting](docs/self-hosting.md#signing-in-through-an-identity-provider) has the steps.
- **`SIGNUP_DOMAINS`** keeps new accounts to addresses at some domains.
- **A workspace keeps a record of what was done to it**: who joined, left and was removed, roles, invites, rooms, emoji, groups. Its admins read it in the workspace's settings.
- **A workspace's owner decides how long messages are kept.** Past that they are deleted with their files, for good. A pinned message stays.

### Integrations

- **Bots**: an account of one workspace that a script speaks as, with a token, against the same api the pages use. It is a member and no more.
- **Incoming webhooks**: an address that writes in the room an admin pointed it at.
- **Outgoing webhooks**: what is said in a room, or what begins with a word, posted to an address and signed; what the address answers is said in the room. `OUTGOING_HOOKS` (`public`, `any`, `off`) says where they may post; any other value is refused at boot.
- [Bots and webhooks](docs/integrations.md) is the guide.

### For whoever runs it

- **`/readyz`** answers 503 naming postgres when the database does not answer: point the uptime monitor there. `/healthz` still says only that the processes are up.
- **The installer** backs up the database and the files before an update and keeps files edited by hand, as above.
- **The version the app reports** is the tag its image was built from. An image is built only from a commit the checks passed on. One of those checks builds the image, starts it and asks it for its pages.
- `LINK_PREVIEWS`, `OUTGOING_HOOKS`, `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_NAME`, `SIGNUP_DOMAINS`: [configuration](docs/configuration.md) has each, and `.env.example` lists them. The compose file also passes on `BORGO_METRICS_TOKEN`, `BORGO_ACCESS_LOG`, `BORGO_LOG_FORMAT`, `BORGO_SHUTDOWN_DELAY` and `SESSION_SECRET_PREVIOUS`.
- Web push needs no setting: the server makes its key once and keeps it in the database. A browser subscribed under a key the server no longer has subscribes again by itself on its next visit.
- An instance admin can take a second step off the account of somebody who lost the phone and the codes, with a button on the admin page. The page also says which accounts are bots.
- The privacy page says what 0.4 keeps and who else is involved: the browsers signed in, what a message said before an edit, the second step's secret and codes, push subscriptions and the push service, the identity provider, the pages the server reads for a link, and the services a workspace connects to a room.
- A workspace's export is written as it is read, a room and a message at a time, and no longer held whole in memory first.
- Built on borgo 1.1.

### Fixed

- Somebody whose role was being taken away at that moment could still delete another person's message, or let somebody into a room: both read the role again under the workspace's lock.
- An invite for a member or a guest outlived the demotion or removal of the admin who wrote it.
- The invite page said "used, revoked or expired" for every refusal, and sent people to ask for a new link that would be refused the same way. It says that only when the invite is gone, and otherwise what the server said.
- Closing a menu, a picker, a thread or a picture left the keyboard at the top of the page. What opens over the page now holds the keyboard and hands it back.
- On a narrow screen a message's tools could not be reached from the keyboard.
- The list of messages was read aloud again while an older page of it was being fetched.
- `deploy/backup.sh` wrote a dump under its final name while it was still being written: one cut short stayed among the kept backups. It is written beside its name and moved onto it when whole, as the nightly backup already did.

### Not in it

Calls, native apps, a QR code for setting up the second step (it is a link, or a key to type), and a second instance of the app behind a balancer. Web push was checked against the example in its own standard and by sealing and opening messages as a browser would; against the push services of real browsers it is still to be tried on a deployed server.

## 0.3.0

**Updating from 0.2:** the migrations `0006` to `0010` run by themselves. `0008` creates the `pg_trgm` extension, which ships with Postgres and which the owner of the database is allowed to create: with the compose file piazza's user is the owner, and in a database set up by hand it has to be. `:latest` is the latest release from now on, not the last commit: an install that wants `main` sets `PIAZZA_IMAGE=ghcr.io/luigidavidemicca/piazza:edge`. Take the new `docker-compose.yml` and `Caddyfile`; your `.env` and volumes are kept.

### Fixed, and worth updating for

- Somebody removed from a workspace or a private room, demoted to guest, or suspended, went on receiving what was said there for as long as their tab stayed open: the connection they had already opened was never checked again. It is closed now, and refused when it dials back.
- An admin could demote or remove another admin, and name admins: both are an owner's now.
- Two owners stepping down, leaving or deleting their accounts at the same moment could leave a workspace with nobody holding it. So could two instance admins taking the flag from each other.
- An owner demoted while their own requests were on the way could write themselves back, or close the workspace.
- An admin could read an owner's invite for an admin and hand it on, and such an invite outlived the demotion of whoever wrote it.
- With `SIGNUPS=invite`, one invite link let any number of accounts sign up. It lets one in now.
- A form that was refused said "could not create the account" instead of what was wrong, and pointed at no field. The same when a sign-in was rate-limited, and on an invite to a workspace that was full, which was called expired.
- An archived room still took reactions.

### For whoever runs it

- **A room can be deleted**, once it is archived, by an admin or an owner: everything said in it and every file goes with it.
- **The admin page keeps a record** of what was done from it, and its lists of accounts and workspaces go back past the first hundred.
- Search uses a trigram index: it no longer reads every message of a workspace.
- The installer takes the compose file and the Caddyfile from the release it belongs to, not from `main`.
- Built on borgo 1.0. Nothing to configure: the server now caps open connections (`BORGO_MAX_SOCKETS`, `BORGO_MAX_STREAMS`, 10,000 each) and sends `Strict-Transport-Security` when `SESSION_SECURE=1`.
- An older image refuses to start on a database a newer one has migrated, and names what it does not know. Two containers started together no longer run the same migration twice.
- `BORGO_MAX_BODY`, `BORGO_TRUSTED_PROXIES`, `BORGO_CSP` and `BORGO_METRICS` in `.env` now reach the app; they did not before. `PIAZZA_MAX_BODY` raises the proxy's limit, for a `MAX_UPLOAD_MB` above 30.
- Attempt limits on changing the password, typing, read marks, heartbeats, edits, deletions, pins, opening a conversation, and the profile.
- Indexes for the pages of a room and for the rooms a person is in.
- The nightly backup of the `backup` profile writes the files too, not the database alone.

### For whoever uses it

- **Threads.** A message says how many answers it has, and the count opens the conversation: what started it and everything that answered, in one place, with a way to answer there.
- **`@channel` and `@here`** call everybody in a room, or those of them who are around. From a guest they call nobody.
- **A letter when you are away.** A mention or a direct message you missed arrives by email, at most once per room in a quarter of an hour, to a confirmed address. A switch in your settings turns it off.
- **Recordings play in the room.** An audio or video file the browser can play shows as a player, not a download.
- **Search comes a page at a time**, forty matches and a link to the earlier ones.
- A room says when it has lost its connection, and on coming back shows what was edited or deleted meanwhile. What you type while a message is being sent is no longer cleared with it.
- Moving between a room, the people list, the room list and the settings no longer rebuilds the sidebar: it keeps its scroll position, presence does not blink, and the connection stays open.
- A search hit, a pin or a quoted answer takes you to its message however old it is: the room opens around it, with "later messages" below and a way back to the latest. Before, one that pointed at a message older than the last fifty did nothing.
- On a phone, a mention that could not be shown as a notification is still counted.

## 0.2.0

The version piazza becomes something to install, and something to run for other people.

**Updating from 0.1:** the migration `0005_instance.sql` runs by itself. The oldest account becomes the instance's admin. `docker-compose.yml` changed - it pulls an image now - so take the new one; your `.env` and volumes are kept. Nothing else is asked of you.

### For whoever runs it

- An image for amd64 and arm64 on `ghcr.io`, a compose file that pulls it, `deploy/install.sh` to set everything up in one command, https through Caddy with `--profile https`, nightly database dumps with `--profile backup`, and `deploy/backup.sh` / `restore.sh`.
- `SIGNUPS` (`open`, `invite`, `closed`) and `WORKSPACE_CREATION` (`anyone`, `admins`).
- Limits: `MAX_UPLOAD_MB`, `MAX_STORAGE_MB`, `MAX_MEMBERS`, `MAX_WORKSPACES_PER_USER`.
- Mail through any smtp relay: `SMTP_*`, `MAIL_FROM`, `PUBLIC_URL`.
- Attempt limits in the app on signing in, signing up, resets, messages, uploads and the rest (`RATE_LIMITS`).
- `/admin`: the instance's numbers, accounts and workspaces; suspend, delete, make admin, write a reset link, close a workspace.
- `/privacy` and `/terms`, written from `OPERATOR_NAME`, `OPERATOR_EMAIL`, `OPERATOR_COUNTRY`. `HOSTED=1` for a public instance.

### For whoever uses it

- Sign in with the address as well as the username.
- Forgot your password: a reset link by mail, or from the admin where there is no mail.
- Confirm and change your email address.
- Export everything you wrote, and delete your account, from Settings.
- Owners: a settings page for the workspace, with what it weighs, an export of its rooms, and a way to close it.
- Mute a room: it keeps counting and rings only for a mention.
- Invites sent by email, a copy button on every link, and a list of what each role may do.
- Pictures open closer in place. `↑` in an empty composer edits your last message.
- A question before anything that cannot be taken back: leaving, removing, archiving, deleting.
- On a phone: a message shows its tools when touched, fields no longer zoom the page, and piazza installs to the home screen.
- A landing page that says what piazza is, and how to host it.

### Fixed

- A conversation with somebody who deleted their account had no name.
- A file larger than the limit was uploaded in full before being refused.

## 0.1.0

Workspaces, roles, rooms, direct conversations, invites, messages with formatting, answers, pins, reactions, mentions, files, gifs, realtime, unread counts, search, profiles and presence. Built to find out where borgo hurts: see [FRICTION.md](FRICTION.md).
