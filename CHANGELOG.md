# Changelog

What each version changes for whoever runs or uses piazza. Versions follow the tags, and so does `:latest`; `:edge` follows `main`.

## Unreleased

**Updating from 0.2:** the migrations `0006_claims.sql` and `0007_indexes.sql` run by themselves. `:latest` is the latest release from now on, not the last commit: an install that wants `main` sets `PIAZZA_IMAGE=ghcr.io/luigidavidemicca/piazza:edge`. Take the new `docker-compose.yml` and `Caddyfile`; your `.env` and volumes are kept.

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

- Built on borgo 1.0. Nothing to configure: the server now caps open connections (`BORGO_MAX_SOCKETS`, `BORGO_MAX_STREAMS`, 10,000 each) and sends `Strict-Transport-Security` when `SESSION_SECURE=1`.
- An older image refuses to start on a database a newer one has migrated, and names what it does not know. Two containers started together no longer run the same migration twice.
- `BORGO_MAX_BODY`, `BORGO_TRUSTED_PROXIES`, `BORGO_CSP` and `BORGO_METRICS` in `.env` now reach the app; they did not before. `PIAZZA_MAX_BODY` raises the proxy's limit, for a `MAX_UPLOAD_MB` above 30.
- Attempt limits on changing the password, typing, read marks, heartbeats, edits, deletions, pins, opening a conversation, and the profile.
- Indexes for the pages of a room and for the rooms a person is in.
- The nightly backup of the `backup` profile writes the files too, not the database alone.

### For whoever uses it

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
