# Security

## Reporting a vulnerability

Please do not open a public issue for something that lets one person read or change what is not theirs. Use GitHub's **Report a vulnerability** on this repository (Security tab), or write to the address on [luigimicca.com](https://luigimicca.com). Say what you did, what happened, and what you expected; a probe in the style of `probes/` is the best report there is.

You will get an answer within a few days. A fix is released before the details are published, and you are credited unless you would rather not be.

## What is in scope

piazza's own code: who may read a room, a file, a profile or a topic; sessions, resets and invites; the admin api; the limits. Problems in the framework underneath belong to [borgo](https://github.com/LuigiDavideMicca/borgo), and are welcome here if you are not sure which it is.

## Supported versions

The latest release. Fixes are not backported.

## What piazza does, briefly

- Passwords are PBKDF2-SHA256 hashes; sessions are signed, HttpOnly cookies that a password change or reset revokes everywhere.
- Roles are read from the database on every request, never from the cookie.
- A bot's token and a webhook's address are kept only as a hash. What has to be read back - the secret an authenticator app shares, what an outgoing webhook signs with, the server's web push key and what each browser gave to be written to - is sealed in the database with AES-256-GCM, each value for its own column and row, under a key that is in the environment and not in the database (`DATA_KEY`, or one derived from `SESSION_SECRET`). A dump or a backup alone does not yield them.
- With a `DATA_KEY` (or `DATA_KEY_FILE`), the files are sealed where they are kept, on the disk or in the bucket: a key of its own for each, sealed under a key derived from `DATA_KEY`, AES-256-GCM in pieces of 64 KiB. The words read out of files are kept sealed and indexed by a blind index, which is not encryption. `deploy/backup.sh` seals the dump and the files with age before they are written, to keys whose secret half is not on the server. [docs/files-at-rest.md](docs/files-at-rest.md) says what the server still sees.
- A passkey is kept as its public key alone, made for the host of `PUBLIC_URL` and checked against it, its challenge answered once; the private key never leaves the device. A passkey is a second step and, where the device asked for a fingerprint, face or PIN, a sign-in of its own - unless `PASSKEYS=second-step`, which the server enforces, keeps it to the step after the password.
- Reset and confirmation links are 32 random bytes, stored only as a hash, single use, short lived, and built from `PUBLIC_URL` rather than from a request's `Host`.
- An invite link written from 0.6 on is kept only as its SHA-256, so a copy of the database lets nobody in, and it is shown once, when it is written. One written before 0.6 was kept as it was, and works until it expires.
- Files are served by the api after the same check as the room they were sent in, with a sandboxing content security policy.
- Sign-in through an identity provider - OIDC, SAML 2.0, an LDAP directory - links a provider's person to an existing account only where its address was confirmed here. A SAML answer is read only from what a signature by the provider covers (against signature wrapping), must answer a request this browser made, and is used once; SHA-1 signatures are refused. LDAP goes over TLS, escapes the name typed (RFC 4515), refuses an empty password before the directory reads it as anonymous, and keeps no password. The one `/api` address that takes a post from another site is SAML's answer, whose signature is what it is worth. [docs/ldap-and-saml.md](docs/ldap-and-saml.md#security-notes)
- CSRF protection on forms and on `/api` calls, a strict content security policy, and attempt limits on signing in, signing up, resets, messages and uploads.
- No third-party scripts, no telemetry.

What it does not have: end-to-end encryption. Whoever runs an instance can read its database, messages included, and holds the key to what is sealed in it, the files among them.

## Verifying a release

From 0.8 the released image is signed by the workflow that builds it, comes with a list of what it contains, and is built only after the Go code and the image were scanned for known vulnerabilities. [Verifying a release](docs/verifying-a-release.md) is how to check the signature and read the list, and says what a signature proves and what it does not.
