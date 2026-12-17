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
- **It calls what is on a list.** From 0.8 the routes a token may call are written down one by one, each with what it asks - to read or to write ([`api/tokenroutes.go`](../api/tokenroutes.go)); every other route answers `403`, and so does a route added later until somebody decides (a test fails until they do). [What a token may call](#what-a-token-may-call) is the list in words.
- **It belongs to one workspace.** Another workspace on the same server does not exist for it.
- **No cookie, no CSRF token.** A request with a token carries neither.
- **120 requests a minute** for each token; past that, `429` with `Retry-After`.
- **A new token** can be cut at any time; the one before it stops working at once. It is cut only by someone who reads every private room and conversation the bot is in - an admin or an owner outside one of them is refused, and the page offers them no button - because a new token reads all of the bot's rooms (0.9, attack round A17). The refusal is a line of the security log.
- **Removing the bot** leaves what it said in place, as said by somebody who has gone.

Every route, what it takes and gives back, and whether a token reaches it is in [the api, route by route](api-reference.md), and as an OpenAPI 3.1 document every instance serves at `/api/openapi.json`. A bot posts with `POST /api/w/{workspace}/channels/{channel}/messages`, reads with `GET` on the same address, reacts, answers and asks questions with choices as a person does, and [listens](#listening-the-stream-of-events) on `GET /api/w/{workspace}/events`.

**Answering in a thread.** A message posted with `replyTo` is an answer in the thread of that message, and stays there:

```sh
curl https://chat.example.com/api/w/acme/channels/12/messages \
  -H "Authorization: Bearer pz_…" -H "Content-Type: application/json" \
  -d '{"body": "deployed, 41 seconds", "replyTo": 4711}'
```

- `replyTo` is the id of any message of that room. An answer to an answer goes into the same thread: threads are one level deep. The message that comes back says where it is: `threadRoot` is the message the thread hangs under, `0` on a message that answers nothing.
- With `"alsoInRoom": true` the answer is said in the room's flow as well. Without it the room is not told what was said, only that the thread has one more answer.
- The people who follow the thread hear of it; `@channel` and `@here` call nobody from inside a thread.
- `GET /api/w/{workspace}/channels/{channel}/messages` is the room's flow: it does not hold the answers that stayed in their threads. `GET …/messages/{id}/thread` is the thread of a message - `root`, a page of `answers`, and `hasMore`/`hasNewer`; `?before=<id>`, `?after=<id>` and `?around=<id>` page through a long one.
- Before threads were places, `replyTo` alone put the answer in the room. A bot that relied on that now sends `alsoInRoom`.

## A token of your own

From 0.8 a member can also cut a token for themselves, under *Your tokens* in the sidebar: a key to their own account, in one workspace, for a script they run as themselves. Guests have none, and `PERSONAL_TOKENS=off` switches them off for the server.

- **It is named, scoped and ends.** A name (what it is for), what it may do - `read`, `write`, or both - and a life of 1 to 365 days, chosen when it is made. Past its day it answers `401`. Ten at most for one person in one workspace.
- **It is shown once.** piazza keeps its SHA-256 fingerprint and nothing that opens anything; a token begins `pz_p`, a bot's `pz_`.
- **It is its person, in one workspace.** It reads the rooms they read and writes as them, with their name. Another workspace they are in answers `404`, a file kept in another too.
- **It is less than its person.** An admin's or an owner's token keeps nothing of the workspace: no people, invites, roles, settings, retention, holds, reports, record, security log or export, and it deletes nobody else's message. Those are done in a browser, by a person.
- **It is listed and withdrawn.** By its person; and an owner sees everybody's - never the tokens - and can withdraw any. Leaving the workspace, being removed, deactivated or made a guest withdraws them all: brought back, a member cuts new ones. And so does what a person does when another hand may have been on their account - changing or resetting the password, *sign out everywhere else* - in every workspace: a token cut by that hand would otherwise read for up to a year.
- **It owes what its person owes.** Where `REQUIRE_TWO_STEP` asks the account for a second step it has not set up, the token is answered `403` with the words the browser gets, until it has (from 0.9; before, a token cut earlier read on).
- **It is in the security log**: made, withdrawn, and the first time each day it opens something (`token.personal-created`, `token.personal-revoked`, `token.personal-used`).
- 120 requests a minute, no cookie and no CSRF token, as a bot's.

```sh
curl https://chat.example.com/api/w/acme/channels/12/messages -H "Authorization: Bearer pz_p…"
```

## What a token may call

| | Reads (`read`) | Writes (`write`) |
| --- | --- | --- |
| Itself | `GET /api/me` | |
| The workspace | its frame (`GET /api/w/{workspace}`), the rooms, the files, search, the inbox, the threads followed | open a room where a member may, open a conversation, say it is here |
| A room | its messages, a thread, what a message said before, the pins, its commands | a message, an edit or a deletion of its own, a reaction, a pin, a vote, a question, a file, a message for later, read and unread marks, join, mute, star |
| Its person's own | kept messages, reminders, scheduled messages, words that call, sidebar sections, a draft | the same, changed |
| A file | `GET /api/attachments/{id}` and its small copies | discard one not sent yet |
| What happens | [the stream of events](#listening-the-stream-of-events) (`GET /api/w/{workspace}/events`) | |
| The api | its reference, `GET /api/openapi.json` (open to anybody, with or without a token) | |

Nothing else: not `/api/profile`, `/api/admin`, `/api/workspaces`, calls, nor anything of a workspace that is an admin's or an owner's. A bot's token has both scopes. [The api, route by route](api-reference.md) marks each route with what it asks of a token; `x-piazza-token` says the same in the OpenAPI document.

## Listening: the stream of events

From 0.8 a token hears what happens in the rooms its account reads, as it happens, without asking every few seconds. It opens one address and keeps it open; what comes is [server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html), which any language reads with a few lines or a library it already has:

```sh
curl -N https://chat.example.com/api/w/acme/events -H "Authorization: Bearer pz_…"
```

```
event: ready
data: {"workspace":"acme","userId":41,"events":["activity","changed","message",…]}

event: message
data: {"topic":"channel:12","data":{"id":4711,"channelId":12,"userId":7,"body":"is the build green?",…}}
```

- **It hears what its account would see, and only while it would see it.** A bot hears the public rooms it has not left and the private rooms it was let into; a person's token, the rooms its person reads. Every event is asked again as it is about to be written whether the token opens it *now*: put out of a private room while listening, the next thing said there is not written to it; let in, the next thing is. The same question the pages' sockets are asked, by the same code, so the two cannot disagree.
- **It ends when its key does.** A token withdrawn, cut again, past its day, or whose account is suspended, shown out of the workspace or made a guest: its stream writes `closed` and ends at once, and an event said in between is not written. `PERSONAL_TOKENS=off` closes the streams of every person's token. With nothing to say, a stream asks after its token every 25 seconds, and sends a comment line that keeps whatever sits in between from closing it.
- **One workspace.** The stream is of the workspace in its address, which must be the token's own; what its person is told of another workspace is not written to it.
- **What it carries.** Each event's name is what happened; its data is `{"topic", "data"}`: the topic it was said on, and what a page was given. `channel:<id>` is a room, `thread:<id>` the thread under message `<id>`, `workspace:<id>` the workspace, `user:<id>` the token's own account. The shapes are in [the reference](api-reference.md#the-stream-of-events).

| Event | Said on | What it is |
| --- | --- | --- |
| `message` | a room, a thread | a message, or an answer in a thread |
| `message-edited`, `message-deleted`, `message-reactions` | a room, a thread | what happened to one; a deletion carries only its `id` |
| `thread` | a room | a thread under one of its messages moved: how many answers, the last, who |
| `activity`, `thread-activity` | its own account | something was said where it is, or in a thread it follows; `mention` when it is named |
| `read`, `thread-read` | its own account | it read a room or a thread, from somewhere else |
| `read-all` | its own account | it marked every room and followed thread of the workspace read, from somewhere else (`POST /api/w/{workspace}/read`, or `POST /api/read` for every workspace, which says it once for each): `{"workspace"}`, and nothing more - read the counts again with `GET /api/w/{workspace}` |
| `reminder` | its own account | a reminder it set is due |
| `changed` | the workspace, its own account | the workspace's frame moved - a room made, renamed, archived, somebody in or out: read `GET /api/w/{workspace}` again |
| `typing` | a room | somebody is typing. Sent only when asked for |
| `presence` | the workspace | who is here and who is away. Sent only when asked for |

Besides them, `ready` first, `missed` when the stream fell behind (below) and `closed` last.

- **`?events=` chooses.** `?events=message,typing` sends those and nothing else; the default is every event but `typing` and `presence`. A name the stream never sends is refused (`400`): calls, drafts and what a browser says to another are never on a stream.
- **A room's message is heard once**, on its room. An answer said in its thread and in the room as well is heard on both topics, with the same `id`: a script that acts once per message keeps the ids it has seen.
- **Nothing is kept for it.** The stream is not a queue: what was said while it was closed is not sent when it opens again, and a script that fell behind by more than 256 events is sent `missed` and the newer ones. After `ready` that came back, or a `missed`, it reads what it needs with `GET` (`?after=<id>` on a room's messages). `Last-Event-ID` is not read.
- **Two at once for one token** (a script and the one that replaces it), and four for one account across its tokens; past that, `429`. Opening one is a request like any other in the 120 a minute; what comes on it is not counted. A server holds `BORGO_MAX_STREAMS` streams in all (ten thousand), and one address `BORGO_MAX_CONNECTIONS_PER_CLIENT` sockets and streams together (1000); past either, `503` with `Retry-After`.
- **What it costs the server.** Each event is asked two questions of the database for each stream that could want it, as it is about to be written: whether the token still opens the workspace, and whether its account reads the room the event belongs to (an event of the workspace asks only the first). Counted, not guessed, by `TestTokenStreamCost` in `api/events_cost_test.go`: a message in a room heard by 1, 10 and 50 streams cost 2, 20 and 100 reads, and an answer in a thread the same. They are small reads by primary key and index, but they grow with the streams: fifty bots listening to one busy workspace make each message fifty times dearer to tell them than to tell one. Streams that ask only for what they need with `?events=` cost nothing for the rest, since an event no stream asked for is not looked at.
- **Only a token opens it.** A person in a browser has the page's own socket, and is answered `403` here. A token that only writes is answered `403` too: listening is reading.

Why not the socket the pages use: it reads a cookie, not a token, asks for an `Origin` a script does not send, and decides once, when it opens, what it may hear. A token is a key that can be withdrawn at any moment, so its stream asks event by event.

## Hooks act with their maker's rights

From 0.9 an incoming or an outgoing webhook acts for whoever made it: an outgoing one reads its room for them, an incoming one writes in it. Once its maker can no longer read the room - taken out of a private room, out of the workspace, suspended, deleted - the hook is **stopped**: the outgoing one is handed no more messages, the incoming one answers `403`, and both say so in *Integrations* and in the security log (`outgoing.stopped`, `webhook.stopped`). A stopped hook stays stopped; an admin removes it, and somebody who reads the room makes it again if it is still wanted. Before 0.9, somebody taken out of a private room went on reading it at an address of theirs (attack round A6).

*Integrations* says who made each hook. A hook on a private room the reading admin is not in is listed without the room's name, as *a private room you are not in*.

## An address that writes in a room

An incoming webhook is an address. What is posted to it is said in its room, in its name:

```sh
curl https://chat.example.com/api/hooks/3f9a… \
  -H "Content-Type: application/json" \
  -d '{"text": "build 812 is green"}'
```

- The body is JSON with `text` (or `body`), up to 8000 characters, in piazza's own formatting.
- With `"thread": <id of a message of that room>` the text is an answer in that message's thread, and with `"alsoInRoom": true` it is said in the room as well. Slack's `thread_ts` is not read: a payload in Slack's format is always said in the room.
- The answer is `201` with the id of the message.
- **Whoever holds the address can write there.** Give it to the service that should, and to nobody else; remove it when in doubt, and make another.
- It writes where an admin pointed it, a room of announcements included.
- 60 posts a minute for each address.
- It needs `PUBLIC_URL` to be set for the address shown to be complete.

### Tools that speak Slack's format

Nearly everything that can notify a chat can post to a Slack "incoming webhook": GitHub, GitLab, Grafana, Alertmanager, Sentry, uptime monitors, CI systems. The same address takes what they send, as they send it. Where a tool asks for a Slack webhook URL, give it the address of a piazza webhook:

```sh
curl https://chat.example.com/api/hooks/3f9a… \
  -H "Content-Type: application/json" \
  -d '{
    "username": "Deploys",
    "icon_emoji": ":rocket:",
    "text": "Version *1.4.2* is <https://example.com/releases/1.4.2|out>",
    "attachments": [
      {
        "title": "Run 812",
        "title_link": "https://ci.example.com/runs/812",
        "fields": [{ "title": "Took", "value": "3m 12s", "short": true }],
        "footer": "ci.example.com"
      }
    ]
  }'
```

which is said in the room as

```
:rocket: **Deploys**
Version **1.4.2** is out (https://example.com/releases/1.4.2)

**Run 812** (https://ci.example.com/runs/812)

**Took**: 3m 12s

_ci.example.com_
```

**How a post is recognised.** A JSON body is Slack's when it has one of the fields only Slack's format has: `attachments`, `blocks`, `username`, `icon_emoji`, `icon_url`, `channel`, `mrkdwn`, `link_names`, `thread_ts`, `parse`, `unfurl_links` or `unfurl_media`. A body sent as a form (`application/x-www-form-urlencoded`) with the JSON in a `payload` field, which is what older tools and `curl --data-urlencode` send, is Slack's too, and so is a JSON object sent under a form's content type, which is what `curl -d` does when no type is named. A JSON body with nothing but `text` is piazza's own and is read in piazza's formatting, as it always was.

**The address with `/slack` after it** (`https://chat.example.com/api/hooks/3f9a…/slack`) reads everything posted to it as Slack's, whatever its fields and its content type. Use it for a tool or a script that sends only `{"text": "…"}` written in Slack's mrkdwn. It is the same webhook: the same key, the same room, the same limits.

**The answer** to a post in Slack's format is what Slack answers: `200`, `text/plain`, `ok`. A payload that cannot be said is answered `400` with a few plain words that begin `invalid_payload` or `no_text`; a body over one megabyte `413`; more than 60 posts a minute `429`.

**What is read:**

| Field | Said as |
| --- | --- |
| `text` | The message, its mrkdwn translated (below). With `blocks` that say something, the blocks are the message and `text` is left out, as in Slack. |
| `username`, `icon_emoji` | A first line in bold with the emoji before it, unless the name is the webhook's own. The message is still the webhook's: a payload does not choose who speaks. |
| `attachments[]` | `pretext`; `title` in bold, followed by `title_link`; `text`; each of `fields[]` as **title**: value; `footer` in italic; `blocks`. `fallback` is said only when an attachment has nothing else. The first 20 are read, and the first 20 fields of each. |
| `blocks[]` | `section` (its `text`, then its `fields`, one to a line), `header` (a heading), `context` (its texts, on one line), `divider` (a line of `---`). The first 50 are read. |

Slack's mrkdwn is written the way piazza renders it: `*bold*`, `_italic_`, `~struck~`, `` `code` ``, fenced code, `>` and `>>>` quotes and `•` bullets become piazza's own; `<https://example.com|label>` becomes `label (https://example.com)`, since piazza links addresses and has no labelled link; `&amp;`, `&lt;` and `&gt;` become `&`, `<` and `>`; `:shortcodes:` stay as they are. A message longer than 8000 characters is cut at 8000 and ends in `…`.

**What is not, and why:**

- **`channel`.** A webhook writes in the room its admin pointed it at, and in no other, whatever the payload asks. To write in another room, make another webhook.
- **Mentions.** `<!channel>`, `<!here>`, `<!everyone>`, `<@U…>`, `<!subteam^…>` and any `@name` written out are said as words and call nobody: no one is rung, counted as mentioned or written a letter. An address handed to a tool must not be a way to ring a whole room. Words people asked to be called by still call them. A script that should name somebody posts in piazza's own format, or as a bot with a token.
- **Pictures.** `icon_url`, `image_url`, `thumb_url`, `footer_icon` and `image` blocks are left out. Showing them would send every reader's browser, or the server, to an address the payload chose.
- **Link previews.** The addresses in a message posted in Slack's format are links and nothing more: piazza fetches none of them, so a payload cannot make the server call anything.
- **Buttons, menus and inputs** (`actions` blocks and attachment `actions`, `accessory`): there is nothing to answer them. **`color`**, `thread_ts`, `link_names`, `mrkdwn`, `parse`, `unfurl_*`, `ts`, `author_*`, and `rich_text` blocks are ignored. A field piazza does not know is ignored, never refused.
- A payload nested more than 32 levels deep is refused.

#### Grafana and Alertmanager

In Grafana, under **Alerting → Contact points**, add a contact point with the integration **Slack** and paste the piazza address into **Webhook URL**; leave the token and the recipient empty. Grafana sends attachments, so the address works as it is.

For Alertmanager, in `alertmanager.yml`:

```yaml
receivers:
  - name: piazza
    slack_configs:
      - api_url: https://chat.example.com/api/hooks/3f9a…
        send_resolved: true
        title: '{{ .CommonLabels.alertname }} ({{ .Status }})'
        text: '{{ range .Alerts }}{{ .Annotations.summary }}{{ "\n" }}{{ end }}'
```

`channel` in a `slack_config` can stay or go: piazza does not read it.

#### A step of GitHub Actions

Keep the address as a secret of the repository, here `PIAZZA_WEBHOOK`, with `/slack` at its end, since the step sends only `text`:

```yaml
- name: Tell the room
  if: always()
  env:
    PIAZZA_WEBHOOK: ${{ secrets.PIAZZA_WEBHOOK }}
    TEXT: "${{ github.workflow }} on `${{ github.ref_name }}`: *${{ job.status }}* (<${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}|run ${{ github.run_number }}>)"
  run: |
    jq -n --arg text "$TEXT" '{text: $text}' |
      curl --fail --silent --show-error -H 'Content-Type: application/json' -d @- "$PIAZZA_WEBHOOK"
```

## An address piazza posts to

An outgoing webhook is tied to a room and hears either everything said there by people, or only what begins with a word, like `/deploy`. A word that begins with a slash is listed in that room's command menu, under the bot's name, for whoever reads the room. Each time, piazza posts this to the address:

```json
{
  "workspace": "acme",
  "channel": { "id": 12, "name": "releases" },
  "message": {
    "id": 4711,
    "body": "/deploy staging",
    "threadRoot": 0,
    "alsoInRoom": false,
    "createdAt": "2026-12-05T14:03:11Z",
    "user": { "username": "ada", "displayName": "Ada" }
  },
  "trigger": "/deploy",
  "text": "staging"
}
```

- **It is signed.** `X-Piazza-Signature: sha256=<hex>` is the HMAC-SHA256 of the body, byte for byte as sent, under the secret shown when the hook was made. Check it before believing the post.
- **It hears the threads of its room too.** `threadRoot` is the message a thread hangs under when what was said is an answer in one, and `0` when it was said in the room; `alsoInRoom` says whether an answer was said in the room as well.
- **An answer is said where the question was.** If the address answers `2xx` with `Content-Type: application/json` and `{"text": "…"}`, that is posted as an answer to the message, in the hook's name: in the message's thread, and in the room as well when the room is where the message was said. Anything else is taken as "received".
- **What a bot or a webhook says wakes no hook**, so two of them cannot answer each other for ever.
- **A delivery that fails is tried again**, later each time: about five seconds after the first try, then ten, twenty, and so on up to an hour apart, ten tries in all, up to three quarters of an hour from first to last. Each try waits six seconds at most for an answer. A timeout, a refused connection, `408`, `429` and a `5xx` are tried again; any other `4xx`, a redirect, or an address the server may not post to is not, since it would be answered the same. A restart of the server loses none of them: they wait in the database.
- **It may arrive twice.** If the address took a post but its answer was lost, the post is tried again. `X-Piazza-Delivery` is the same on every try of one post, and different for every other: keep the ones you have seen to do the work once.
- After twenty deliveries in a row that failed - each one after all its tries, or refused for good - a hook is stopped, and says so in the settings. A post the server gave up on is listed, with the reason, on the instance's `/admin` page, where its admin can try it again or throw it away.
- Redirects are not followed.

### Where it may post

Whoever runs the server decides, with `OUTGOING_HOOKS`:

| Value | Meaning |
| --- | --- |
| `public` (default) | Only addresses on the public internet, on ports 80 and 443. An address that is, or resolves to, this machine, a private network or a cloud's metadata service is never called. The right answer for a server whose workspaces are run by people other than its operator. |
| `any` | Private addresses too: for a server that belongs to the organisation whose services it calls, where the CI sits on the same network. |
| `off` | None can be made, and none is called. |
