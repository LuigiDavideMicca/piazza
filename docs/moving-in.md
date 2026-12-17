# Moving in: from Mattermost, from Discord, from Slack

piazza brings a workspace in from four kinds of archive: its own export, Slack's export, Mattermost's bulk export, and a Discord server exported with DiscordChatExporter. Each import makes a **new workspace**, which you own; it never writes into one that exists. Everything is brought in one transaction: it is all there at the end, or none of it is.

Who may import is the server's to say (`WORKSPACE_IMPORT`, its instance admins as it ships). The archive may weigh up to `IMPORT_MAX_MB`. The page is **Bring a workspace in** (`/import`), from *Your workspaces*.

What every import shares:

- **People.** Whoever the archive names by your own address is you. An instance admin's import finds everybody else among this server's accounts by their address; anybody else's import, and anybody not found, gives each person a **placeholder**: an account nobody signs in to, that keeps what they wrote under their name until an admin invites them to claim it (*People* -> the placeholder -> *Invite to claim*). Accepting the invite makes the account theirs, with everything they wrote.
- **Limits.** A file over `MAX_UPLOAD_MB`, the files past `MAX_STORAGE_MB`, the people past `MAX_MEMBERS` are left out and counted. Nothing in an archive is believed: a name is looked up in the zip and never opened as a path, a zip with an entry outside itself, a symbolic link or two entries of one name is refused whole, and every list is counted before it is decoded.
- **The report.** At the end the page says what came in - rooms, messages, files, people found and placeholders - and, under *Left out*, every kind of thing that did not, with how many and why.
- **Sidebar and settings.** Each person arranges their own sidebar; notification settings, read positions, drafts and saved messages are each person's and do not come across from anywhere.

## Moving from Mattermost

### Making the export

On the Mattermost server, as a system admin:

```sh
mmctl export create --team-name <team> --include-archived-channels
mmctl export list
mmctl export download <name-of-the-export>.zip
```

The zip holds `import.jsonl` and a `data/` folder with the files and the custom emoji's pictures. Files are in it unless `--no-attachments` was given; then each message names its file instead. Without `--team-name` the export holds every team of the server, and `--include-custom-emoji` brings the emoji into an export of one team. On Mattermost Cloud, ask support for the export, or use the same `mmctl` against your workspace's address.

On the import page choose **Mattermost's bulk export**. A Mattermost server may hold several teams and an import makes one workspace: name the team (its name or what it shows), or the first in the export is brought in. Bring the others in one at a time, each as a workspace.

### What comes across

| Mattermost | piazza |
| --- | --- |
| The team | The workspace |
| Public channels | Public rooms; *Town Square* becomes `general` |
| Private channels, with who is in them | Private rooms, with the same people |
| Archived channels (exported with `--include-archived-channels`) | Archived rooms |
| A channel's header (or its purpose, when there is no header) | The room's topic |
| Direct messages and group messages | Conversations; a group of more than piazza's limit, or with somebody the export does not name, becomes a private room |
| Posts, in the order they were written, with their edit time | Messages, marked edited |
| Threads (`root_id`, the replies of a post) | Threads |
| Reactions, standard emoji and the server's custom emoji | Reactions |
| Custom emoji, with their pictures | The workspace's own emoji |
| Pinned posts | Pinned messages |
| Files (unless `--no-attachments`) | Files, held to this server's limits |
| An integration's message attachments | Quoted text under the message |
| Mentions `@name` | Mentions of the person's username here |
| Users: system and team admins, guests, deactivated users, bots | Admins, guests, deactivated members, bot placeholders |

### What does not come across

- **Other teams** of the same export: counted, and brought in as workspaces of their own.
- **System messages** (joined, left, header changed): counted, not brought.
- **Saved (flagged) posts**: saving is each person's; counted.
- **Passwords, sign-in methods (LDAP, SAML, GitLab), sessions, tokens**: nobody's credentials leave Mattermost. People claim their placeholder by invite, and sign in the way this server does.
- **Webhooks, slash commands, bots' tokens, plugins, Boards, Playbooks, Calls recordings**: make them again here ([integrations](integrations.md)).
- **Read positions, notification preferences, favourites, channel categories of each person's sidebar, themes.**
- **Message priority and acknowledgements, scheduled posts, drafts.**
- **Permission schemes and custom roles**: piazza's roles are its own (owner, admin, member, guest), and its permissions are set in *Settings*.
- **Thread followers**: whoever wrote in a thread follows it here, with everything read.

## Moving from Discord

Discord does not let a server's owner export it. What people use is [DiscordChatExporter](https://github.com/Tyrrrz/DiscordChatExporter), a free program that reads the channels you can read with your own account or a bot's token. Running it on your own account is against Discord's terms of service; a bot you add to your server is the way Discord allows.

### Making the export

With a bot token (the bot needs to read the channels and their history):

```sh
DiscordChatExporter.Cli exportguild -t <bot-token> -g <server-id> -f Json --media --include-threads All -o export/
```

- `-f Json` is the format piazza reads; HTML, text and CSV are not read.
- `--media` downloads the files, the pictures of the server's emoji and the rest into folders beside the JSON. Without it each file is a line naming it: Discord's links to files expire and are not fetched.
- `--include-threads All` (or `Active`) exports the threads; without it they are not in the export.
- Conversations (`exportdm`) may be exported beside the server's channels, into the same folder.

Zip the folder (`export/`) as it is, and on the import page choose **A Discord server exported by DiscordChatExporter**. A zip may hold several servers: name one (its name or its id), or the one with the most channels is brought in.

### What comes across

| Discord | piazza |
| --- | --- |
| The server | The workspace |
| Text, announcement and voice channels' messages | Public rooms, with their topics |
| Categories | Sections of your own sidebar, in their order (everybody else arranges theirs) |
| Threads whose channel is in the export | Threads, under the message they were started from |
| Threads whose channel is not (a forum's posts) | Rooms of their own |
| Replies | Replies, pointing at the message they answer |
| Reactions, standard emoji and the server's emoji whose picture was exported | Reactions, by the people DiscordChatExporter names |
| The server's emoji seen in reactions, with `--media` | The workspace's own emoji |
| Pinned messages, edits | Pinned, marked edited |
| Files and pictures, with `--media` | Files, held to this server's limits |
| Embeds (a link's card, a bot's message) | Quoted text: the title, the link, the description, the fields |
| Stickers | Their name |
| Mentions of people, channels, roles; custom emoji in text; timestamps `<t:…>` | `@username`, `#room`, `@a-role`, `:name:`, a date |
| Direct messages exported beside the server | Conversations |
| Authors, bots among them | Placeholders, bots marked as bots |

### What does not come across

- **Nobody's address**: Discord's export has none, so every person is a placeholder, to be claimed by invite. An instance admin's import cannot find them among this server's accounts either.
- **Roles and permissions, channel permission overrides**: all rooms come in public. Make private rooms, groups and admins here afterwards.
- **Private threads and channels the exporting account could not read**: they are not in the export.
- **Files without `--media`**: each message names the file.
- **Who reacted**, past the people DiscordChatExporter names for each reaction: counted.
- **System messages** (joined, boosted, pinned a message): counted, not brought.
- **Voice, stage events, scheduled events, polls, the server's settings, bots and webhooks.**
- **Other servers** in the same zip: counted, and brought in one at a time.

## Moving from Slack

### Making the export

A workspace's owner or admin exports it from *Settings & administration* -> *Workspace settings* -> *Import/Export Data* -> *Export*. On the free and Pro plans the export holds public channels; on Business+ and Enterprise Grid an owner may export private channels and direct messages as well. The zip holds `users.json`, `channels.json` (and `groups.json`, `dms.json`, `mpims.json` when it has them) and a folder per channel with a file per day.

On the import page choose **Slack's export of a workspace**.

### Files

Slack's export does not hold the files: it names each with an address on Slack's servers that opens only with a token. There are two ways to bring them:

1. **A zip that holds them.** Tools that export a workspace with its files (slackdump, among others) put them beside the export, under `__uploads/<file id>/<name>` or `<channel>/attachments/<file id>-<name>`. piazza takes each by its file id, from either place; nothing else is needed.
2. **A token, given once.** In the *A Slack token* field, give a token of a Slack app installed in the workspace with the `files:read` scope (a bot token `xoxb-…`, or a user token `xoxp-…` to reach files in conversations the bot is not in). When the import starts, before anything is written, this server fetches each file the export names and the zip does not hold:
   - only from `https://files.slack.com`; an address on any other host or scheme is not fetched, a redirect is followed only to that host, and the host must resolve to a public address;
   - each file held to `MAX_UPLOAD_MB`, all of them to `MAX_STORAGE_MB`, and the disk to `DISK_FREE_MIN_MB`; five minutes a file and three hours in all;
   - the token is kept in the server's memory from the moment the import starts until its job takes it, and then forgotten: it is never written to the database, the queue, a file or the log. If the server restarts in between, the import runs without it, and says the files were not fetched. Revoke the token in Slack once the import is done.

   Three files in a row that Slack refuses stop the fetch: the token does not open them, and the rest are counted.

Without either, each message that carried a file says its name, `📎 deck.pdf (not carried over from Slack)`.

### What comes across

Channels, private channels and conversations the export holds, with their members; messages with threads (an answer also sent to the channel stays in both), reactions in standard emoji, edits, pins, topics or purposes; bots' messages, under the bot's name; mentions of people and channels, Slack's formatting turned into piazza's; people, with owners and admins as admins, guests as guests, deactivated accounts away.

### What does not come across

- **Custom emoji**: Slack's export has none, so reactions with them are counted.
- **System messages** (joined, left, renamed): counted.
- **Files**, without a zip that holds them or a token (above); files Slack hid past the free plan's limit, and deleted files.
- **Canvases, lists, huddles, clips' transcripts, workflows, apps and their tokens, user groups, scheduled messages, saved items, bookmarks.**
- **Shared channels** with other organisations: their messages from the other side are in the export only as far as Slack puts them there.
- **Passwords and sign-in**: people claim their placeholder by invite.
