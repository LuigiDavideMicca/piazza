# How long things are kept, and legal holds

A workspace keeps everything until its owner says otherwise. From 0.8 the owner says it by room and by kind, sees what a rule would delete before setting it, and can suspend all of it for a room or a person with a legal hold. All of this is under *Workspace settings* → *How long things are kept* and *Legal holds*.

## The rules

| Rule | What it covers | Unset |
| --- | --- | --- |
| Messages in rooms | every public and private room | everything is kept |
| A room's own | that room alone: a number of days, or *for good*, whatever the workspace says | the room follows the workspace |
| Conversations between people | every conversation of two or more | they follow the rooms' rule; *for good* keeps them whatever the rooms do |
| Files | a file leaves its message after this many days; the message stays | a file goes when its message goes |
| Voice messages | the same, for what was said into the microphone | as files |

- Past its time a message is deleted for everybody, with its files, its reactions and what it said before it was edited. A message that answers still hang under keeps its place, empty, until the last of them has gone.
- **A pinned message stays**, and so do its files: pinning is how something is said to matter past its day.
- A message that was nothing but a file whose time came is left as a deleted message is.
- The owner sets the rules; admins read them. A private room an admin is not in is not named to them among the rooms with a rule of their own.
- The sweep runs when a rule is saved and every hour, up to 25,000 messages a pass.
- `RETENTION_DEFAULT_DAYS` is what a workspace opened from now on starts with ([configuration.md](configuration.md#tokens-reports-retention-and-notices)).
- A workspace's export carries the rules, and an import takes them.

### The preview

Nothing is deleted on a guess. The form's first button is *See what this would delete*: it counts, with the rules as they are in the form and changing nothing, the messages in rooms, the messages between people, the files and the voice messages that would go now, the oldest of them, and what is past its day and would stay because it is pinned or held. Only then does the button save. The count is made by the same statement the sweep runs (`api/retention.go`), so the two cannot disagree.

```
POST /api/w/{workspace}/retention/preview   {"days": 90, "dmDays": 30, "fileDays": null, "voiceDays": 14}
PUT  /api/w/{workspace}/retention           the same body: saved
PUT  /api/w/{workspace}/channels/{id}/retention   {"days": 7}   (null: follow the workspace)
```

Owners only; no token calls any of them.

## Legal holds

A hold says that something must not be lost while a matter is being settled: a dispute, an audit, a request from an authority. An owner places it on **a room**, or on **what a person wrote** (everywhere in the workspace, conversations included), with a few words of why - the matter's name, not its story.

While it stands:

- **Retention deletes nothing it covers**: not the messages, not their files. The preview counts them as *kept by a legal hold*.
- **A message somebody deletes by hand still leaves its room** - its author, or an admin, sees it gone like any other - and its words and files are kept aside, where nobody reads them in the app.
- **The room cannot be deleted**, nor a room somebody under a hold wrote in, and **the workspace cannot be closed**, by its owner or by an instance admin. Each refusal says why.
- What a message said before each edit was always kept with it, and still is.

A hold **keeps; it does not open**. It gives nobody anything to read that they could not read before: not the owner who set it, not an admin.

Who set a hold, when and why, and how many deleted messages it has kept aside, is listed for the **owners** of the workspace and for nobody else - an admin who is not an owner does not learn that somebody is held. Setting and releasing are lines of the security log (`hold.set`, `hold.released`), without the reason.

**Released**, retention runs again over what it covered, and what was kept aside only because of it is destroyed, bytes included. A released hold stays in the list, as what was.

### What a hold does not do

- It does not stop an account from being deleted by its own person, or by an instance admin. What they wrote stays in the rooms, as it always did, signed *deleted user* - and is then nobody's by name, so a hold on *that person* no longer covers it. **Where the person may leave, hold the rooms as well.** A workspace somebody is alone in does not go with their account while a hold stands in it: they release the hold, or hand the workspace over, first.
- It does not stop a message from being edited; the earlier words are in *What it said before*.
- It does not reach backups, which age out on the operator's schedule, nor what an outgoing webhook already sent elsewhere.
- It is not a judgement about what the law asks of you: that is yours and your counsel's.

## Exports and holds

The owner's export ([using-piazza.md](using-piazza.md#for-whoever-keeps-a-workspace)) is how what a hold kept is handed over. An archive of a workspace that has, or had, a hold carries `holds.json`: every hold with who set and released it, when and why, and each message deleted by hand while a hold covered it - its room, author, words, when it was said, when it was deleted and by whom - with its files under `held/`. Conversations between people are in no export, and what was kept aside from one is not in this one either: it is kept, and reached only as the next section says. An import reads none of `holds.json`: a hold is a duty of the place it was set in, not of a copy.

## Reading what you are not in: break-glass

piazza has no button that lets an owner or an admin read a private room they are not in, or a conversation between other people, and 0.8 does not add one. When that is needed - a hold to honour, an authority's order, a person in danger - these are the ways, each of them written down by the software:

1. **Private rooms: the export.** A workspace's export holds every room, the private rooms the owner is not in included. It is asked for by an owner, prepared, and downloaded once; asking for it is a line of the security log (`export.workspace`) that **every owner** of the workspace reads, with the network and the browser it was asked from. An owner who needs one room should say so to the other owners first: the log will.
2. **A reported message.** Somebody who is in the room can report a message; the admins then see that message and nothing else of the room ([reports.md](reports.md)).
3. **Conversations between people: the operator.** No role in the app reads them and no export holds them. Whoever runs the server has the database, as the privacy page says. If that access is ever used, do it as a procedure and not as a favour: a written request naming the matter, the room or the people and the dates; a second person who agrees; the narrowest query that answers it; a note of who looked, when and at what, kept with the matter; and, unless the law forbids it, a word to the people concerned afterwards. piazza cannot log what is done to its database from outside it - **this step is logged only if you log it**. On a server you host for others, your data processing agreement should say that you do this only on the customer's documented instruction ([legal/dpa-template.md](legal/dpa-template.md)).

If you need more than this - an in-app, two-person, time-limited access with its own log - it does not exist yet; say so in an issue.
