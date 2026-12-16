# Reporting a message

From 0.8 anybody who can read a message can report it to the people who keep the workspace. `MESSAGE_REPORTS=off` switches it off for a server.

## Reporting

*Report to the admins*, in the three dots of a message that is not yours: what kind of thing is wrong - spam, abuse or harassment, against the law, something else - and, in your own words, why (needed only for *something else*; 1000 characters at most).

- The admins and owners of the workspace see the message as it was at that moment, your name and what you wrote. Whoever wrote the message is not told who reported it, nor that it was.
- One report of a message per person while it waits. Ten reports an hour and thirty a day for one account; a workspace with 500 waiting takes no more until some are decided.
- No token reports anything.
- `/w/{workspace}/reports` lists what you reported and what became of each. When it is decided you are told - in the app, by a notification to a closed browser if you allowed them, and by a letter where the server sends mail - what was done, and never by whom.

## Deciding

Admins and owners find *Reports* in their sidebar, with the number that wait.

- A report shows **the reported message**, copied when it was reported: the author may edit or delete it a minute later, and what was reported is what must be looked at.
- **What was said around it** - two messages before and two after - and a link to the room are shown **only where the admin can read the room already**. For a private room they are not in, or a conversation between other people, the report says only that: *a private room you are not in*. Not its name, not who is in it, no way in. **A report opens no room to anybody.**
- **A report about an admin's own message is not theirs**: it is not shown to them - not who reported, not why - nor counted for them, and they do not decide it. The other admins and the owners do. Where the author is the only one who could decide, the report waits: what is against the law has the address below.
- **Resolved**, with or without **removing the message**; or **Dismiss**. A few words for the reporter, if any. A report is decided once.
- Removing through a report works also where the admin is not in the room: somebody who was in it handed the message over, and taking it away shows the admin nothing more. It is written in the security log as an admin's deletion is (`message.deleted`, *reported*), and under a legal hold the message is kept aside like any other.
- What else to do - a word with somebody, taking them out of a room, deactivating them - is done where it always was, under *People*.

## What is kept, and where it is written

The answer to the reporter follows what a notification may say ([phone.md](phone.md)): told to say only that something waits, the note and the letter name neither the workspace nor the report. A report holds who reported, the kind and the reason, a copy of the message and the names of its files, and who decided what and when. It is deleted, with that copy, 180 days after it was decided, and with its workspace. The security log says that a report was made, resolved or dismissed, the kind, and where - a public room by name, otherwise *a private room* or *a conversation* - and never the reason, the message, or a room its reader could not read.

## What is against the law

The admins of a workspace decide what is welcome in it. For what is illegal there is also whoever runs the server: `REPORT_CONTACT` - an address or a page - is shown where a message is reported, on the list of one's reports and on the terms page, to people with an account and without. On a server open to the public that is the notice-and-action point the Digital Services Act asks of a hosting service: [hosting-for-others.md](hosting-for-others.md).

```
POST /api/w/{workspace}/channels/{channel}/messages/{message}/report   {"category": "abuse", "reason": "…"}
GET  /api/w/{workspace}/reports?status=open|handled&before=<id>        admins and owners
POST /api/w/{workspace}/reports/{id}   {"status": "resolved", "remove": true, "note": "…"}
GET  /api/w/{workspace}/reports/mine
```
