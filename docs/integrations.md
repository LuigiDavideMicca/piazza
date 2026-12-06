# Bots and webhooks

Three ways for something that is not a person to take part in a room. All three are made by a workspace's owner or admins, in **Workspace settings → Bots and webhooks**, and each is recorded in the workspace's record.

Whatever is made shows its secret once. piazza keeps a fingerprint of a bot's token and of an incoming address, not the secret; the secret of an outgoing webhook is kept, since each post is signed with it - sealed with the instance's [`DATA_KEY`](configuration.md#the-key-to-what-the-database-keeps-sealed), not as it is - and is not shown again. One that is lost is replaced, not looked up.

## A bot and its token

A bot is an account of one workspace that nobody signs in to. A script speaks as it by sending its token to the same api the pages use:

```sh
curl https://chat.example.com/api/w/acme/channels/12/messages \
  -H "Authorization: Bearer pz_…" \
  -H "Content-Type: application/json" \
  -d '{"body": "deployed 1.4.2 to production"}'
```

- **It is a member, and no more.** It reads and writes in the public rooms, and in the private rooms it has been added to, like anybody else. It has no profile to change, opens no workspace, writes no invites and reads no settings: those answer `403` to a token.
- **It belongs to one workspace.** Another workspace on the same server does not exist for it.
- **No cookie, no CSRF token.** A request with a token carries neither.
- **120 requests a minute** for each token; past that, `429` with `Retry-After`.
- **A new token** can be cut at any time; the one before it stops working at once.
- **Removing the bot** leaves what it said in place, as said by somebody who has gone.

The routes and their shapes are the ones in `api/` of the repository: a bot posts with `POST /api/w/{workspace}/channels/{channel}/messages`, reads with `GET` on the same address, reacts, answers and asks questions with choices as a person does.

## An address that writes in a room

An incoming webhook is an address. What is posted to it is said in its room, in its name:

```sh
curl https://chat.example.com/api/hooks/3f9a… \
  -H "Content-Type: application/json" \
  -d '{"text": "build 812 is green"}'
```

- The body is JSON with `text` (or `body`), up to 8000 characters, in piazza's own formatting.
- The answer is `201` with the id of the message.
- **Whoever holds the address can write there.** Give it to the service that should, and to nobody else; remove it when in doubt, and make another.
- It writes where an admin pointed it, a room of announcements included.
- 60 posts a minute for each address.
- It needs `PUBLIC_URL` to be set for the address shown to be complete.

## An address piazza posts to

An outgoing webhook is tied to a room and hears either everything said there by people, or only what begins with a word, like `/deploy`. Each time, piazza posts this to the address:

```json
{
  "workspace": "acme",
  "channel": { "id": 12, "name": "releases" },
  "message": {
    "id": 4711,
    "body": "/deploy staging",
    "createdAt": "2026-12-05T14:03:11Z",
    "user": { "username": "ada", "displayName": "Ada" }
  },
  "trigger": "/deploy",
  "text": "staging"
}
```

- **It is signed.** `X-Piazza-Signature: sha256=<hex>` is the HMAC-SHA256 of the body, byte for byte as sent, under the secret shown when the hook was made. Check it before believing the post.
- **An answer is said in the room.** If the address answers `2xx` with `Content-Type: application/json` and `{"text": "…"}`, that is posted as an answer to the message, in the hook's name. Anything else is taken as "received".
- **What a bot or a webhook says wakes no hook**, so two of them cannot answer each other for ever.
- A delivery waits six seconds at most and is not tried again. After twenty failures in a row a hook is stopped, and says so in the settings.
- Redirects are not followed.

### Where it may post

Whoever runs the server decides, with `OUTGOING_HOOKS`:

| Value | Meaning |
| --- | --- |
| `public` (default) | Only addresses on the public internet, on ports 80 and 443. An address that is, or resolves to, this machine, a private network or a cloud's metadata service is never called. The right answer for a server whose workspaces are run by people other than its operator. |
| `any` | Private addresses too: for a server that belongs to the organisation whose services it calls, where the CI sits on the same network. |
| `off` | None can be made, and none is called. |
