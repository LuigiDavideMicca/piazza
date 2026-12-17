# Using piazza

What this covers: how to write a message, how to mention somebody, how to follow a conversation, what the three dots on a message do, how to find things again, how a room rings and when nothing does, how you sign in, and the keys that save a trip to the mouse. The last part is for whoever keeps a workspace. For installing and running a server, see [self-hosting](self-hosting.md).

## Writing

| You type | You get |
| --- | --- |
| `**bold**` | **bold** |
| `*italic*` or `_italic_` | *italic* |
| `~~struck~~` | ~~struck~~ |
| `` `code` `` | `code` |
| three backticks on a line, the code, three backticks | a block of code, kept as typed |
| three backticks and a word (`go`, `python`, `sql`), the code, three backticks | the same block, coloured |
| `> ` at the start of a line | a quote |
| `- ` or `* ` at the start of a line | a line of a list |
| `1. ` or `1) ` at the start of a line | a line of a numbered list |
| `# `, `## ` or `### ` at the start of a line | a heading, in three sizes |
| `:tada:` | the emoji by that name |
| a row of cells between pipes, `| :--- | ---: |` under it, a row per line | a table |
| a link, as is | a link |

`Enter` sends. `Shift` + `Enter` starts a new line.

The colour in a block of code comes from the shape of comments, strings, numbers and reserved words, not from a grammar for each language: it helps the eye and never changes what the code says. A block with no language named, or named `text`, gets none.

**Tables.** A table is written as on GitHub: the first row between pipes, a row of dashes under it with as many cells, then a row per line, until a line without a pipe:

```
| Who   | When   | Hours |
| :---- | :----: | ----: |
| Ada   | Monday |     4 |
| Piero | Friday |    12 |
```

A colon on the left of the dashes keeps that column to the left, on both sides centres it, on the right keeps it to the right, figures in line. A pipe inside a cell is written `\|`; a cell holds what a line does - **bold**, `code`, a link, a name. A table wider than the message scrolls sideways by itself, on a phone too, and the page stays where it is. Pasted from a spreadsheet it is tabs, not pipes: it stays as it came.

`:name:` works for every emoji in the picker, by any of the words it is found by there: `:thumbs_up:` and `:yes:` are the same hand. A name that belongs to no emoji stays as you typed it. A workspace can add small pictures of its own, typed the same way; the picker lists them first, under *This workspace's*.

**A draft follows you.** What you start writing in a room or a thread and do not send waits there for you: in this browser at once, and - a moment after you stop typing - on the server, so that the phone shows what the laptop began. Open the same room in another tab or on another device and the words are there; change them in one and the others follow, but never while you are typing in them: what you are writing right now always wins, and goes up at your next pause. Sending clears it everywhere. Only the words are kept, never a file on its way, and only you can read them: not the workspace's owners, not its export. A draft goes when you send it, when you can no longer read the room, and after 30 days untouched (`DRAFT_DAYS`). *Settings → Your data → Keep drafts on this device only* keeps them in the browser alone, and lets go at once of every draft the server held.

Up to ten files go with a message: paste them, drop them on the room, or pick them. A picture is shown, an audio or video file plays in the room, anything else is a download. A pdf has *read here* beside it, which opens it over the room, as a picture opens.

### The card under a link

When a message carries a link, a card appears under it a moment later with the title, a line of description and the name of the site, as the linked page declares them. The server reads the page, once; your browser does not, so the site never learns who reads the room. There is no picture in the card for the same reason. The first two links of a message get a card, a link inside code gets none, and whoever runs the server can turn the cards off.

### Sending later

The clock beside the composer is *Send later*. Write the message, open the clock, pick a time - *in 20 minutes*, *in an hour*, *in three hours*, *tomorrow at 9*, *Monday at 9*, or a day and hour of your own, up to a year ahead - and *Keep it for then*. At that time it is said in your name. Until then it waits on the [Later](#later) page, where it can be let go.

Whether you may still write in that room is asked when the time comes. If you have left the room since, or it was archived, the message is not said, and Later tells you why. A message kept this way is text: files and answers go with a message sent now. Fifty can wait at once.

### Asking the room

The button beside the clock is *Ask the room*: a question and two to ten choices, with a tick for *more than one choice may be made*. The question is a message like any other, with its choices under it. Each choice is a button that shows how many chose it; pressing it again takes your choice back. Votes are open, as a show of hands is: resting on a choice shows who chose it. Whoever asked can *close it*, and so can an admin; a closed question keeps its count and takes no more.

### Commands

A slash at the start of the composer opens the list of commands, each with what follows it and what it does; typing narrows the list, the arrows move in it, `Tab` (or `Enter`) takes one, and `Esc` puts the list away. `Enter` on a command typed whole does it.

| You type | It does |
| --- | --- |
| `/status 🌴 on holiday for 3d` | sets your status: an emoji if the first word is one, the words, and how long (`for 30m`, `for 2h`, `for 1d`, `for 1w`); `/status` alone clears it |
| `/away`, `/away for 2h` | goes quiet - nothing rings, as with *quiet from now* in Settings - and sets your status to 💤 away; without a time, until `/back` |
| `/back` | rings again, and takes the away status off |
| `/mute`, `/unmute` | this room rings only when you are named, or for everything: the bell in the room's header |
| `/topic the new topic` | changes the room's topic (an admin's, as from the gear); `/topic` alone clears it |
| `/invite @name` | lets somebody into this room, as *Let somebody in* does |
| `/leave` | leaves this room |
| `/poll "Lunch?" "Pizza" "Sushi"` | asks the room a question with those choices; `Lunch? \| Pizza \| Sushi` works too |
| `/remind 30m call Ada`, `/remind tomorrow the invoices` | a reminder of your own, as from [Later](#later): `in` before the time is allowed, and *tomorrow* is nine in the morning |
| `/shrug no idea` | sends *no idea ¯\\\_(ツ)\_/¯* |
| `/me waves` | sends *waves*, in italics |

Each command does what the same button does, and is asked what the button is asked: a member's `/topic` is refused as the gear would refuse it, and says why. The words *for*, *in* and *tomorrow* are written in English whatever the language of the page. A thread's composer has the commands that are not about the room. A room whose admins made an [outgoing webhook](integrations.md) with a word that begins with a slash, like `/deploy`, lists that word too, with the bot that hears it: it is sent as the message it always was, for the bot to answer.

A slash that names no command is not sent: the composer says so. To send words that begin with a slash, begin with two - `//shrug` is sent as `/shrug`. A path, like `/etc/hosts`, is words already.

### Saying it aloud

With nothing written, the button that sends is a microphone: *Record a voice message*. The browser asks for the microphone the first time, and only then; the composer becomes a row with a red dot, the time said out of the time allowed (five minutes unless whoever runs the server says otherwise), and how loud you are now. The arrow stops and sends it at once, with anything that waits in the composer; the bin throws it away and nothing leaves your browser. At the limit the recording stops by itself and waits in the composer, to be listened to, sent or removed like any file. The microphone is let go the moment the recording stops.

In the room a voice message is a button, the shape of what was said, and how long it lasts. Press the button to hear it, and the shape to jump to that point (the arrow keys move five seconds). One voice plays at a time. A browser that cannot play the kind of file another made - an old one, mostly - offers it to download instead. It is a file like any other: it counts towards what the workspace may keep, it is found among the files as a *voice message*, it goes with its message, and whoever cannot read the room cannot hear it. Nothing is written down of what it says.

If you refused the microphone, the composer says so and how to allow it: in the browser's settings for this site. A page reached over plain `http://` (other than `localhost`) is never given a microphone by a browser.

## Mentioning people

- `@name` mentions one person. Start typing after the `@` and pick from the list with the arrows and `Enter` or `Tab`.
- `@channel` mentions everybody in the room.
- `@here` mentions those of them who are around right now.
- `@handle` mentions a [group](#groups): each of its people who is in the room.

The list offers all four. In a direct conversation it offers the people only.

A mention shows as a count on the room and on *Waiting for you*, rings in a room set to ring *only when you are named*, and becomes a browser notification if you allowed those. If you are not around at all and your address is confirmed, it reaches you as an email: one per room every quarter of an hour at most, with what was said and a link to it. The same goes for a direct message. Settings has the switch.

A guest can mention the people in the room by name, but cannot call the whole room. A workspace can keep `@channel` and `@here` for its admins, and so can one room for itself. Written by somebody who may not call the room, the message is still sent: the two words stay plain words in it, nobody is called, and its writer is told so under the composer. The people it names one by one are named all the same. An address that writes in a room is treated as a member would be.

### Words that call you

On *Waiting for you*, under *Words that call you*, you list up to twenty words or short phrases, each of 3 to 40 characters. A message that says one of them waits for you as if it named you. The word has to stand as a word: `invoice` is not called by `invoices`. Capitals do not matter, what you say yourself never calls you, and the list is yours in that workspace only.

## Answering, and threads

*Answer* on a message opens its thread: the message, the answers written under it, and a field of its own at the bottom. What you write there is an answer, and it stays in the thread - the room's flow does not show it. The message says so in the room instead: *3 answers · last at 14:20*, with the faces of the last people who answered, kept up to date as answers arrive. That line opens the thread too.

A thread is one level deep. *Answer* on an answer quotes it above yours, in the same thread.

**Also in the room.** Under the thread's field, *also say it in the room* sends that one answer to the room as well, where it shows with what it answers and leads back to its thread. It is off each time: an answer goes to the room because you chose so, once.

**The thread as a place.** On a wide screen it opens beside the room; on a phone it is a sheet as tall as the screen, with its field above the keyboard. The field takes what the room's does - files, emoji, mentions, formatting, `↑` for your last answer - except a question with choices and a message for later, which are said in a room. An answer is edited, deleted, reacted to, pinned, kept for later and carried to another room as any message is. A long thread loads a page at a time, and opens where you left it: at the first answer you have not read. A message's address (*Copy its address*) works for an answer as for anything else: it opens the thread at that answer.

**Following a thread.** You follow a thread when you wrote in it, when you were named in it, when it hangs under a message of yours and somebody answers, or when you ask to. What you chose is kept: after *stop following*, answering again or being named does not make you a follower again. The thread says which it is - *You hear of new answers here* or *New answers here do not reach you* - with *stop following* or *follow it* beside it. Anybody who can read the room can follow a thread they took no part in; they hear of what is said from then on. In a direct conversation everybody in it follows its threads: an answer there is for the others.

**What is unread.** For whoever follows a thread, the answers after the last one they read are unread until they open it: the message shows how many are new, and the *Threads* page lists it first. An answer that stays in its thread does not make the room unread, for anybody: the room counts what is said in the room. An answer also said in the room is a message of the room as well, and counts there like one.

**Names in a thread.** `@name`, a group, or one of your words in an answer reaches its person as a mention does anywhere, and makes them a follower of the thread. `@channel` and `@here` call nobody from inside a thread: there they are words. In an answer *also said in the room* they are the room's again: they call it if you may call that room, and stay plain words if you may not. An answer is for the people of the conversation, who hear of it already; say it in the room as well, and the call is a call.

**How it rings.** An answer rings for the people who follow its thread as the room it is in is set to ring for each of them: not at all in a room that *never rings*, only for a name in one set to *only when you are named*, and never during your quiet hours. With leave given, it reaches a closed browser the same way.

**Deleting.** A deleted answer leaves its thread. A message deleted with answers under it stays where it was, as *This message was deleted.* - without its words, its files or its author - for as long as one answer hangs under it, and goes when the last one does. A workspace that keeps messages for a number of days treats an old message with newer answers the same way.

A thread is as private as its room: whoever cannot read the room finds nothing of it, on any page.

## The three dots on a message

The three dots among a message's tools open what is done with it besides answering.

- **Keep for later** marks the message for you alone and lists it under [Kept for later](#kept-for-later). The same place on a kept message says *Let it go*.
- **Unread from here** puts the room back among the unread from that message on, for when you opened something and did not deal with it.
- **Copy its address** copies a link that opens the room at that message, for whoever can read the room.
- **Carry to another room** posts the message in another room you can write in, with who said it and where, and *A word with it* of your own if you like. It is a copy: an edit or a deletion at the source does not reach it. A long message is carried up to its first 2000 characters, and a message that was only a file is carried as the file's name.
- **Remind me of it** rings at a time you choose and waits on the [Later](#later) page.
- **Report to the admins**, on a message that is not yours: say what kind of thing is wrong with it and, if you like, why. The admins and owners of the workspace see the message as it was, your name and your words; whoever wrote it is not told who reported it. You are told what was decided, and *Reports* in the address `/w/…/reports` lists what you reported. [reports.md](reports.md)
- **What it said before** is there on an edited message: each text an edit replaced, with the time it was replaced, for whoever can read the room. An edit changes a message, not the record of it.

## Waiting for you, Threads, Kept for later, Later, Files

Five pages at the top of the sidebar, each for one workspace.

### Waiting for you

One list, across rooms, of where you were named, called with `@channel`, `@here` or a group, or called by one of your words, and have not read yet. What was said in a room waits until you read the room; what was said in a thread, until you open the thread. The number beside the page's name is the same count.

### Threads

The threads you follow, those with something unread first, each with its last answers. Opening one reads it; *mark as read* does the same without opening it, and *Mark all as read* for all of them. The number beside the page's name counts the unread answers.

### Every room read at once

Back after a while, *Mark every room read* - in the sidebar, under the links, whenever something is unread, or `Shift` + `Esc` - reads every room of the workspace up to now, and every thread you follow in it: the counts, the bold rooms, *Waiting for you* and *Threads* are empty, in every tab and on every device. It reads what you can read and nothing more: no room is opened to you by it. *Your workspaces* has *Mark every room read, in every workspace* for all of them at once. A message said a moment later is new as any other.

The two pages do not overlap: an answer that names you waits in *Waiting for you*, any other answer in a thread you follow waits in *Threads*, and opening the thread clears it from either.

### Kept for later

What you kept with the three dots, newest first. Only you see it. A message kept in a room you can no longer read is not shown.

### Later

Two lists.

*Reminders* are about a message, set from its three dots, or about a note of your own, written here under *Remind me to*. When its time comes a reminder rings in your open tabs, shows as a browser notification if you allowed those - with every tab of the workspace closed too, on a browser you allowed to [notify you](#not-being-rung), unless it is your quiet time - and waits in the list as *It is time* until you press *done*. What a reminder was about is shown only while you can still read its room. A hundred are kept at most.

*Waiting to be said* are the messages you [sent later](#sending-later): when, where, and what. *let it go* cancels one. One that could not be said stays with the reason until you *put it away*.

### Files

Every file sent in a room you can read, newest first: its name, who sent it, where, and the way to that message. The field at the top narrows the list to one room. A file uploaded and not yet sent is in nobody's list.

## Finding things

*Search* finds the messages that hold every word you typed, in any order, in the rooms you can read. Part of a word finds it, and so does one character: in Chinese, Japanese or Korean, type the two characters of a word, or a piece of a sentence, and it is found wherever it stands. Capitals do not matter, nor whether a letter was typed wide or narrow: `budget` finds `ＢＵＤＧＥＴ`. Nor do the accents of Latin letters: `perche` finds `perché`, `manana` finds `mañana`, `acao` finds `ação`, and the other way round. A mark on a letter of another script is the letter's own: `и` does not find `й`.

Words between quotes are looked for in a row: `"quarterly report"` finds that, and not a message that says *report* in one sentence and *quarterly* in the next.

The best match comes first. Words standing in a row as you typed them count the most, then words that stand on their own and are not part of longer ones, then a message that is little more than what you looked for. Of two messages that match alike, the newer comes first, and a message of this week comes before one of last year that matches only a little better. To read the answers by date, add `sort:new`, or press *Newest first* on the page: that is the order for "when did somebody last say this".

Each result shows the piece of the message around what was found, with every term marked. Results come forty at a time, with a link to the next ones; a result opens the room at that message, however old.

Among the words, a few say where to look:

| You type | It keeps |
| --- | --- |
| `from:ada` | what that person said, by username |
| `in:general` | what was said in that room |
| `has:file` | messages that carry a file |
| `has:link` | messages that carry a link |
| `after:2026-01-31` | what was said from that day on |
| `before:2026-03-01` | what was said before that day |
| `sort:new` | the newest first, where the best match first is the rule |

A filter alone is a search, newest first: `from:ada has:file` lists every file Ada sent. Anything that is not one of these is looked for as written, so `re: budget` still finds those words, and between quotes nothing is a filter. A filter never opens a room you cannot read.

A search by words alone also shows, above the first page of messages, the people and the files those words name. A hit that carries files says which.

**Inside files.** A file is found by the words inside it too, when it is a pdf, a Word document (`.docx`) or a file of text - notes, markdown, csv, json, source code. Every word must be in the file, as for a message; the file is shown with the piece of its words around the first one, marked. The words are read by the server a few seconds after the file is sent, so a file sent this instant is found a moment later. Only the first 100,000 characters of a file and its first 300 pages are read. Not read: a pdf with a password, a scan (its words are a picture), a picture, a sound, a spreadsheet or a presentation. As with everything else, a file is found only by somebody who can read the room it was sent in, and no longer once its message is deleted. Whoever runs the server can turn this off.

*Pinned* keeps the messages a room wants at hand.

**Links at the top of a room.** Under a room's head, a bar holds a few links everybody there needs at hand - the board, the document everybody edits, the calendar - and messages of the room itself. Whoever may pin in the room keeps them (the same setting as pinning, under *Who may do what*; never a guest, never in an archived room, never from outside a room you left): with nothing kept yet, *Pinned* → *Keep a link at the top of this room*; after that, the pencil at the end of the bar. Each link has a name and an address; the arrows put them in order, the bin takes one away, and *Save* writes the whole bar at once, for everybody in the room at the same moment. A message goes there from its three dots, *Keep it at the top of the room*, named by its first words until somebody renames it, or by pasting its address (*Copy its address*) where a link's address goes; pressed, it takes you to the message. A room keeps up to ten, each name up to 80 characters.

They are addresses and nothing more. Only `https://` and `http://` are taken, and never one with a name or a password before the `@`, which can hide where it really goes. Beside each name the bar shows the domain the link goes to, in the letters your browser sends it: an address written in another alphabet shows as its `xn--` form, so a link that pretends to be somewhere else says where it is. A link opens in a tab of its own and tells the page nothing of where it was opened from. piazza fetches none of them - no preview, no title, no icon - so no other server learns who is reading the room, or when. On a phone the bar is one button that says how many links there are; it opens as a list, each link a finger's height, and the editor is a sheet. The links go and come back with the workspace in its export; a message's link only when the message came too.

## Keys

`?` opens this list from anywhere that is not a place to type. *Keys* in the sidebar does the same.

| Key | What it does |
| --- | --- |
| `Ctrl` + `K` (`⌘` + `K`) | go to a room or a person |
| `?` | the list of keys |
| `Enter` / `Shift` + `Enter` | send / new line |
| `↑` in an empty composer | edit the last thing you said |
| `@` | name somebody, a group, or the room |
| `/` at the start of a message | a command: your status, the room, a question, a reminder |
| `:name:` | an emoji by its name |
| `Tab` | take the suggestion |
| `Esc` | cancel an answer, or close what is open |
| `Shift` + `Esc` | mark every room of the workspace read |

What opens over the page - a menu, a picker, a thread, a picture - holds the keyboard while it is open: `Tab` goes round inside it, and closing it puts you back where you were. On a narrow screen, where a message shows its tools when touched, a small button on each message opens them from the keyboard too.

## Rooms

**Kept at the top.** The star in a room's header keeps that room at the top of your own list, under *Kept at the top*, whatever kind of room it is. It is your list: nobody else's changes.

**Sections of your own.** *New section*, under the rooms in the sidebar, makes a section with a name you choose - *Clients*, *Team* - and you put rooms and conversations in it: drag one onto the section with a mouse, or, on a phone or from the keyboard, choose the section from the menu in the room's header, beside the star. A room is in one section at a time; dragged onto *Rooms*, *Behind closed doors* or *Face to face*, or set to *in no section*, it goes back there. A room in a section shows there, starred or not. The heading folds a section and opens it again - folded, it still shows the room you are in and the ones with something waiting, with the count beside its name - and its three dots rename it, move it up or down, or delete it, which puts its rooms back where they were. Up to 50 sections in a workspace, each name up to 40 characters, no two alike. They are yours alone, in each workspace: kept by the server, the same on your phone and your laptop, and changed in every open tab at once. A room you can no longer read is in none of them, and goes from them for good; deleting your account takes them with it, and *Take a copy* in your settings has them.

**How a room rings.** Beside the star, each room has three levels, for you alone:

- *rings for everything*;
- *only when you are named*: it still counts what is said, and rings for a mention or a group or word that calls you - in the room or in one of its threads;
- *never rings*: it counts, and nothing in it rings, notifies a closed browser or writes you a letter.

**Rooms of announcements.** An admin can make a room one where only the workspace's admins write. Everybody else reads it and reacts. That holds by every way in: a message typed, carried, sent later or asked as a question. The header says *announcements*.

**Private, and open again.** An admin can make a room private: whoever has been in it stays, and nobody else reads it from then on. The admin who closes it is in it. A private room can be opened to the workspace, and every member then reads it, its past included. Both ask before they happen. The room everybody starts in stays open.

An admin can archive a room, which stops anything more being said in it and keeps it readable, and delete an archived one, which takes away everything said in it for good.

**Leaving a public room, and joining one.** The gear in a public room's header has *leave this room*. Leaving takes the room off your list and stops its noise: no unread count, no ring, no `@channel` or `@here`, no group or word that calls you, and nothing from its threads: a thread you follow there stops counting and leaves your page of threads until you are back. It does not take the room away. A public room is read by every member, so you can still open it, search it and find its files; you read it from outside, and write, react, vote and pin in it again once you are back in. *All rooms* lists it under *Rooms you are not in*, with *Join* beside it; joined again, it counts from that moment. One thing still reaches you from a room you left: a message that names you, `@you`, in the room or in one of its threads, which waits under *Waiting for you* like any other. The room everybody starts in, `general`, is the one room nobody leaves. A private room and a direct conversation are as they were: leaving a private room is leaving it, and there is no reading it from outside.

**Where newcomers start.** An admin marks a public room from its gear: *start newcomers in this room*. While no room is marked, whoever joins the workspace starts in every public room. Once any is marked, a newcomer starts in `general` and the marked rooms, and finds the others under *All rooms*; marking `general` alone starts them in `general` and nothing else. A guest made a member starts the same way, and keeps the rooms they had been let into. Whoever is already in the workspace stays where they are: the marks are for arrivals. A guest still starts in no room at all.

## Talking aloud

The telephone in a room's header starts a call there: your voice first, and from inside the call your camera and your screen. The browser asks for the microphone when you join, and for the camera or the screen when you press their buttons, not before; all three are let go the moment you leave. If you refuse the microphone you are in the call and hear it, and the call says nobody hears you.

**Face to face**, the other person is rung: a card with *Answer* and *Not now*, a notification if they are not looking, and their closed browser if they asked to be reached there. It rings for forty-five seconds. **In a room** nobody is rung: the room says *A call is on here*, with who is in it and a *Join* button, for whoever likes. One call per room at a time. Where only admins write, only an admin starts one; anybody who reads the room joins it.

In the call: mute, camera, share your screen (one person at a time; it is shown large, the faces beside it), the gear to choose which microphone and camera, and the red button to leave. With up to four people everybody is the same size; with more, whoever is speaking is the large one. Press any picture to keep it large. The arrow at the top folds the call into a bar above the page: you go on reading and writing anywhere in the workspace, the bar shows who is in and whether your microphone, camera or screen is on, and mutes or leaves without opening it. Leaving the workspace, or closing the tab, leaves the call.

A call leaves one line in its room: that it started, and when it is over, how long it lasted and how many were in it. Deleting the line deletes what the server kept about the call.

A call holds up to six people unless whoever runs the server says otherwise, and never more than twelve: the browsers send to each other directly, each to every other. That is also why what you say never reaches the server - and why, on a server with no relay, two people on two different home networks may see each other "connecting…" and never connect. That is the network, not you; whoever runs the server can add a relay.

## Conversations between several people

A direct conversation holds up to nine people. On the People page, *Write to several people at once* lists everybody with a tick beside each name; tick up to eight and *Open the conversation*. The same people always find the same conversation, whoever opens it and in whatever order they were ticked, and each of them sees it under the names of the others. A member who is not one of them cannot read it. A guest opens none. For more than nine there are private rooms.

**Adding somebody.** The gear in a conversation's header lists who is in it and has *Add somebody*: tick one person or more and *Open the new conversation*. It is a new conversation, of all of you - the one you were in stays as it is, with everything said in it, and whoever you added does not read a word of it. That is on purpose: what was said between three people was said to those three. If you want the newcomer to know something, say it again in the new one, or carry a message there with *Carry to another room*. If the same people already have a conversation, that one opens, with what they said there. A face-to-face conversation grows the same way, into one of three.

## Groups

A group is a handle that names several people at once: `@strings` in a message mentions each of the group's people who reads that room. It names them and lets nobody in: somebody who cannot read the room is not called and is not added.

The People page lists a workspace's groups and who is in each. Admins make them there - a handle of 2 to 31 characters as it is typed after the `@`, a name, and the people - and change or remove them. A handle cannot be somebody's username, and it is not changed afterwards: remove the group and make another.

## Not being rung

Settings, under *This browser, and the others*.

**Notifications** asks the browser for leave to notify you when somebody mentions you or writes to you face to face and you are not looking. With leave given it works in two ways: with a tab in the background, and with every tab closed. For the second, the browser is subscribed with its maker's push service, and when you are named, called by one of your words, answered in a conversation you follow or written to face to face while no tab of yours is open, it is sent a few words: who, where, the start of what was said, and the way there. They are encrypted for that one browser, so the push service carries what it cannot read. This needs a server reached over https and a browser that supports it; where it cannot be done, the switch says why and the open-tab notifications still work. Up to ten browsers per person are kept, and turning the switch off forgets this one.

**On an iPhone or an iPad** a tab cannot notify, of Safari or of any other browser: notifications come once piazza is on the Home Screen. The settings say so where the switch would be, with the steps for the browser you are in - in Safari the Share button, *Add to Home Screen*, *Add*; in Chrome the Share button at the right of the address bar, then the same - and from then on you open piazza from its icon, which also shows how much waits for you. [piazza on a phone](phone.md) has the whole of it.

**What a notification says** is yours to choose, just under that switch: who wrote, where and the first words; who wrote and where, and nothing of what was said; or only that something waits. It holds for every device of yours and for the letters, which cross the mail on their way to you. A workspace's admins may allow less for what is said there, and so may whoever runs the server: the most private of the choices is what is written.

**A sound for a message** plays two soft notes when something rings for you while piazza is open. It is off until you turn it on, on that device only.

**Without a connection** piazza still opens once it has been opened before: on your rooms as they last were, saying that it is offline. What you write then waits on the device, shown above the field with *Send now* and *Discard*, and is sent by itself when the connection is back - once, however many times it had to be tried. Signing out empties what the device kept.

**Away.** Somebody who has piazza open and has not touched it for five minutes is shown with their lamp turned down: in the square, and not looking. What is for them then reaches their phone as if they had left.

**A letter a day about what waits** is an email once a day at most, and only when something is unread: how much, in which rooms, and the way there. Nothing of what was said is in the letter. It needs a confirmed address and a server with mail, is not written during your quiet hours, and leaves out rooms set to *never rings*. This is a different letter from *A letter when you are away*, which is about one mention or direct message and carries it.

**Not to be rung** sets quiet hours: *From* and *To*, every day, read on the clock of the place you name under *Where you are* (your browser suggests its own). Between them nothing rings, no closed browser is notified and no letter is written. What is said is still counted and waits for you. *And right now* asks for quiet from this moment for an hour, two, eight, or a day, whatever the hours say.

The place you name is also shown on your profile card as the time it is where you are.

**A status that ends.** Under *How people see you*, a status can stay *until you change it*, or for half an hour, an hour, four hours, a day or a week. After that it is gone for everybody, by itself.

## Signing in

**A second step at sign-in.** In Settings, *A second step at sign-in*: type your password, then *Set it up* shows a QR code, a link and a key. (An account the organisation's provider made has no password: it is asked to have signed in within the last ten minutes.) In your authenticator app, add an account by scanning the code, by following the link on the device the app is on, or by typing the key. The code is drawn in your browser: the secret in it goes to no other server. Type the six digits the app shows and *Turn it on*. From then on the digits are asked after your password, and the other browsers you were signed in with are signed out.

Turning it on shows ten codes for the day the phone is not with you. Each signs you in once, in place of the app's digits. They are shown once and never again: keep them somewhere that is not that computer. At sign-in, after the password, the form comes back asking for *The code your authenticator shows*: type the six digits, or one of the ten codes, and your password again with it. The same six digits are not taken twice, and six codes may be tried in five minutes: past that, the account waits.

Turning it on sends a letter to your address. If it was not you who turned it on, somebody has your password: the link in that letter, good for three days, takes the second step and every passkey away, signs every browser out and lets you choose a new password. A password reset from *Forgot your password?* keeps the second step, as it should.

Turning it off takes your password. If the phone and the codes are both gone, whoever runs the server can take the second step off your account; your password then signs you in alone, and you are sent a letter saying so. After ten wrong codes in a row no code is taken for a while, the right one included, and you are sent a letter: somebody who has your password has been guessing. A new password from *Forgot your password?* ends the wait.

**Passkeys.** A passkey is kept by your phone, your computer or a security key, and used with your fingerprint, your face or the device's PIN. In Settings, *Passkeys* → *Add a passkey*: give it a name you will recognise, type your password, *Go on*, then *Make the passkey*, and your device asks where to keep it. The first passkey of an account that had no second step turns the second step on: the other browsers are signed out, and ten codes for the day the device is not with you are shown once, as for the app. From then on a passkey is your second step after the password - *Use your passkey* sits above the place for the code - and on the sign-in page *Sign in with a passkey* signs you in by itself, without the password, where the device asked for your fingerprint, face or PIN. A browser that can also lists your passkey among the suggestions as you start typing your name: pick it, and you are in. A server can keep passkeys to the second step only: then the sign-in page offers none before the password, and Settings says so. A passkey only answers this server, at its own address: a page that looks like it, at another address, gets nothing from it. The list says when each was made and last used, and whether your device syncs it to your others; rename one, or take it away with your password. The last second step taken away takes the ten codes with it. Taking the app's code off leaves your passkeys, and the codes, as they are.

A server can ask for the second step: of its admins, or of every account. If it asks you and you have none, signing in takes you to a page that sets it up, and says why; nothing else opens until it is on. An authenticator app or a passkey: either is a second step. Turn it off later, and you are taken back there.

**Where you are signed in** lists each browser signed in as you: what it says it is, the address it came from, when it signed in and when it was last here. *sign it out* closes one, and from its next request that browser is nobody. *Signed in somewhere you should not be?*, further down, signs out every browser but this one.

**Recent activity**, under it, lists your last thirty sign-ins - the ones that failed too, and why - the browsers you signed out, and what changed on your account: password, address, second step, a recovery code used, and what an admin of the server did to it. Each says when, the kind of browser, and the network it came from, cut to its first three parts: never the whole address. If one was not you, *This wasn't me* says what to do: sign every other browser out, then change your password. [The security log](security-log.md) has the rest.
**How long a browser stays signed in** is the server's to say: fourteen days as shipped, and some servers sign a browser out after a while without being used too. The owner of a workspace you are in may have asked for less; then that holds for you wherever you are on the server. When the time is over, the next thing you open asks you to sign in again. A page left open on the screen is not using it: only what you do counts.

**A new password** has at least ten characters, or as many as the server asks; it is not one of the most common passwords, and it does not contain your username or the name in your address. Your password is checked against a list kept on the server itself, and goes nowhere else. A password you already have goes on working.

**A server that signs people in through your organisation only** says so on its sign-in page: the *Continue with ...* button is the way in, and there is no password to set, change or forget. A first visit through it makes your account.

**Signing in through your organisation.** Where the server has been set up for it, the sign-in page has a *Continue with ...* button that takes you to the identity provider your organisation already uses, and back. It signs you into the account that has the address the provider has verified, once that address is confirmed here too: an account whose address was never confirmed is not opened by the provider, and the sign-in page says to confirm it with *Forgot your password?*. An account made this way has no password until you set one from *Forgot your password?*. A second step set in piazza is not asked when you come through the provider: there, the second step is the provider's to ask - unless whoever runs the server set it to ask piazza's own too, and then the code, a passkey, or one of your ten codes, is asked on a page of its own after the provider sends you back.

## How piazza looks

*Settings → How piazza looks* holds three choices, kept on your account: every device you sign in on looks the same, from the first page it shows, and a choice made on one is taken at once by your other open tabs and devices.

- **Light or dark**: *by the hour: dark at night*, which is everybody's until they choose another; *light*; *dark*; or *as your system says*, which follows your phone's or your computer's own setting and changes when it does. By the hour, the paper turns dark at eight in the evening and light again at five in the morning, on the clock of the device you are looking at, while the page is open - nothing to reload. It is the paper and the words on it: the sky at the top keeps the hour on your wall whatever you choose - pink at dawn, lamps at night - and the sun button at the foot of the sidebar still pins it to one hour, which the paper then follows too if you are by the hour. Visitors who are not signed in see piazza by the hour.
- **Room between messages**: *comfortable*, as it always was, or *compact*: smaller faces, tighter lines, and more messages on a screen. On a phone, whatever you touch stays as big as a finger in both.
- **More contrast**: *when your system asks for it* (Windows, macOS, iOS and Android each have a setting for it), or *always*. Every soft word becomes nearly as strong as the rest, lines are drawn darker, and the accent deeper, in the light and in the dark.

Every colour piazza writes words in reaches the contrast WCAG 2.2 asks at level AA, in both themes, at each of the four hours, with more contrast and without; the tests check it on every change. With Windows' high contrast on, the system's own colours are used, and what only a colour said - a switch on or off, a button's edge - is drawn with a line.

## The language

piazza speaks English, Italian, Spanish, Portuguese, Russian, Chinese, Japanese, Korean and Afrikaans. In Settings, *Language · Lingua* chooses one; left on *as your browser asks*, it is the first of those your browser asks for, and English when it asks for none of them. What people write stays as they wrote it.

The letters piazza sends you - a reset, a confirmation, a mention you missed, the day's letter - and what it tells a closed browser are written in the same language. A page can ask your browser each time; a letter cannot, so while the setting is *as your browser asks*, letters follow what your browser asked for when you signed up, or when you last saved the setting. An invite to an address with no account is written in the language of whoever sends it. What the server says when it refuses something is shown in your language too; a script calling the api is answered in English. The lines of a workspace's record stay in English.

## For whoever keeps a workspace

*Workspace settings* is open to its owner and admins.

**Who may do what.** The owner decides, for six things, whether every member does them or only the admins: opening a public room, opening a private room, inviting people, calling a whole room with `@channel` and `@here`, pinning messages, adding emoji. Each starts where it always was - members open public rooms, call a room and pin; admins open private rooms, invite and add emoji - so nothing changes until the owner changes it. A guest does none of them at either setting, and an owner all of them. A member who may invite writes invites for members and guests, reads and takes back their own, and an invite of theirs stops opening the door the moment the setting is taken back. A member who may add emoji takes back their own, and reaches the shelf from *Workspace emoji*. The pages hide what you may not do; the server is what refuses. Admins read the settings and do not change them.

**Roles of your own.** From 0.9 an owner names roles for the workspace - *HR*, *Support lead* - under *Workspace settings* → *Roles of your own*, each a set of capabilities from one fixed list, and gives them from *People* (a member's row → *roles of the workspace*), or through a rule of the identity provider an owner wrote. A member or an admin holds any number; a guest holds none, and a member made a guest, or removed, loses theirs. The list, and what each opens:

| capability | what its holder may do |
|---|---|
| `open-public-room`, `open-private-room`, `invite`, `pin`, `add-emoji` | the five things of *Who may do what* (calling a whole room is not one), held as an admin holds them whatever the workspace set. Invites are for members and guests only |
| `manage-integrations` | *Bots and webhooks*: list them, make bots, and hooks in rooms they read; a hook or a bot's key of a private room they are not in is not theirs to take or remove |
| `manage-groups` | make, change and remove the groups called by one `@name` (never a group the provider keeps over SCIM) |
| `handle-reports` | the *Reports* of the whole workspace, cut as for an admin outside a room; a message is taken away only from a room they read |
| `moderate-rooms` | a moderator of every room they read (below) |
| `see-statistics` | *Statistics*, and their download |
| `read-record` | *What was done here*, with *a private room* for the private rooms they are not in |

A role only adds. Whatever it holds, it never does an owner's work (the security log, the export, *Who may do what*, roles themselves, the workspace's name, closing it), never names or lowers an admin, never reads or acts in a private room its holder is not in, and nothing of the instance. Every question is answered in one place on the server (`access.Decide`).

**Moderators of a room.** An admin or an owner who reads a room names its moderators in the room's settings (the gear) → *Moderators*, among the members and admins who read it - in a private room, its people. A moderator keeps that room in order: sets its topic, makes it a room of announcements or keeps `@channel` for its admins, deletes somebody's message, pins whatever the workspace keeps pinning for, lets people in and shows members and guests out, closes a question, and decides the reports of that room under *Reports*. They do not rename, close, archive or delete it, show out an admin or another moderator, name moderators, or reach any other room. A moderator steps down from the same place; taken out of a private room, they moderate it no more.

**How long things are kept, legal holds, reports, tokens.** From 0.8 the owner sets how long messages are kept by room and by kind, after seeing what a rule would delete, and can place a legal hold on a room or on what a person wrote: [retention-and-holds.md](retention-and-holds.md). Admins and owners decide the messages people report, under *Reports*: [reports.md](reports.md). Members cut tokens of their own under *Your tokens*, and an owner sees and withdraws them: [integrations.md](integrations.md#a-token-of-your-own).

**The people.** The People page lists everybody, the members, the guests and - for the admins - whoever is deactivated, each with a count.

- *Deactivate* closes the workspace to somebody at once: every page and every request of theirs is refused, the live connection their browser holds is cut, and no invite brings them back. Everything they wrote and sent stays where it is, under their name, with a *deactivated* mark beside it. *Bring back*, under *Deactivated*, gives them the same role, the same rooms and the same unread marks; on a server with a limit on people it needs a free place, since a deactivated person holds none. An admin deactivates and brings back members and guests; admins and owners are an owner's, and the last owner is never deactivated. *Remove* is for good: their rooms go with them, and an invite later brings them in as a newcomer. Neither is the instance admin's suspension, which closes the whole account.
- **A guest's last day.** A guest can be given a last day when invited, or later from their row on the People page; it is shown under their name. After that day the workspace is closed to them as if they had been deactivated - on their very next request, and within a minute for a page left open - and they are listed under *Deactivated* as a guest whose day passed. Bringing them back asks for a new last day, or none. Made a member, a guest has no last day any more.
- **Inviting.** An invite for one person lets one person in, for a week. *A link for many people* lets in up to 500, open for 1 to 30 days, and anybody holding it walks in, so post it where only the people you mean read it. *Invite many people by email* takes up to 100 addresses at once and writes each its own invite for one person and a week: sent by mail where the server sends mail, shown once otherwise. Any invite can name rooms to land in besides the ones every newcomer starts in, and a guest lands only in those: whoever may invite names public rooms for members, and an admin names private rooms they are in and any room for a guest. An invite stands only while its writer could still write it, and its rooms only while its writer could still let somebody in.
- **Waiting to be used** lists the invites still open: whom and how many they let in, until when, which rooms, how many have used a link for many and who. A link is shown once, when it is written: the server keeps only a fingerprint of it, so it cannot show it again. Write a new one if it is lost, and revoke the old.

**Its own emoji.** Up to 200 small pictures, each under a name of 2 to 30 characters (`a-z`, `0-9`, `_`, `+`, `-`) and each a png, jpeg, webp or gif under 256 KB. Give the name, then *Choose its picture*. Members type `:name:` or pick it from the picker when writing, and react with it from the same picker. A picture removed later leaves its reactions behind as its `:name:`, in words. The pictures are served to whoever is in the workspace and to nobody else. A name the workspace chose wins over a standard emoji with the same name.

**Bots and webhooks.** A bot that speaks with a token, an address that writes in a room, and an address piazza posts to when something is said. From 0.8 a token also listens: the rooms it reads come to it as things happen. [Bots and webhooks](integrations.md) is the guide, and [the api, route by route](api-reference.md) the reference.

**What was done here.** A record of who joined, left and was removed, who was deactivated and brought back and whose last day as a guest came, which roles changed, the invites written and taken back, which rooms were opened, changed and deleted and who was let into or taken out of one, the emoji and groups added and removed, what was decided about how long things are kept, who may do what, who calls a room and where newcomers start. Each line is written when the thing is done, with the name of whoever did it as it was then, fifty to a page. Admins read it; it records actions, never what anybody said.

**The security log.** For the owner, from *What was done here*: the bot tokens made, used (once a day) and taken away, the webhooks made and removed, the roles changed, the people shown the door, the settings and the name changed, and the exports taken, each with who did it, the network it came from and the kind of browser. *What* and the days filter it; *CSV* and *JSON* download what is shown. Sign-ins are each person's own and are not in it. [The security log](security-log.md) says what is never written there.

**Taking it with you.** The owner prepares the export under *Take it with you*: every room, private and archived ones included, with everything said in them, the files, the people, the groups and the emoji, as one zip that piazza reads back - here or on another server. It is ready after a moment, or a while for a big workspace; *Download the export* works once, for a day. Conversations face to face are never in it: they belong to the people in them, who each take their own from their account. [Moving a workspace](self-hosting.md#moving-a-workspace) says what is in it.

**Statistics.** *Statistics*, in the sidebar of the owners and admins, says how the workspace is used, in counts: messages and the people who wrote them, files sent and their size, voice messages, calls, and the members - by day or by week, over the last 30 days, 90 days, a year, or any range of up to two years. Each count is a chart and, under *The same numbers as a table*, a table; *Download as CSV* gives the same numbers, and *The rooms as CSV* the rooms. Below, the public rooms by name, and the private rooms and the conversations each counted together, never named. What the statistics never say: who wrote what, how much any one person wrote, who writes most, or a word of what was said. Where fewer than three people wrote in a room on a day (`STATS_MIN_COUNT`), nothing of what happened there is shown - not its messages, files, voice messages or calls - and it is left out of every total, every week and every sum of rooms, so that no subtraction finds it again; a count with nothing else in it shows as *fewer than 3*, drawn as a dashed stub. Days are in UTC. The numbers are counted every hour from the messages and files themselves, and kept as counts: a message deleted later, or taken by retention, is still in the day it was written. A server that upgrades counts the two years before it at its first start. The members are counted from the members there are: for the days before the first count, whoever has left since is not in that line. *Size of all files sent* adds up the files of the rooms and days shown, from the first count on, and does not shrink when a file is deleted. Whoever runs the server reads the same for the whole instance, by workspace, at `/admin` → *Statistics*.

**How long things are kept.** The owner chooses how long messages are kept: for good, or 7, 30, 90 or 180 days, a year, or two years. Past that time a message is deleted with its files, for everybody and for good. It starts the moment the choice is saved, which is why the button asks first, and then runs every hour. A pinned message stays: pinning is how something is said to matter past its day. A workspace that chose nothing keeps everything.

**How long people stay signed in.** The owner may ask for a browser to be signed out sooner than the server says: an hour, 8 or 12 hours, a day, 3 or 7 days after signing in, and after 15 or 30 minutes, an hour, 4 or 8 hours or a day without being used - only what is shorter than the server's own is offered, and the server refuses anything longer. A browser is signed in to the whole server, not to one workspace, so everybody in this workspace is held to it wherever they are on the server, and somebody in several workspaces to the shortest any of them asks: think of the guests. It holds from the next request, and open pages lose their live updates within seconds. Admins read it; the record says who changed it.

## Moving to piazza from Slack

1. In Slack, the workspace's owner exports it (*Settings & administration → Workspace settings → Import/Export data → Export*) and downloads the zip.
2. On piazza, whoever may bring a workspace in - an instance admin, unless the server says otherwise - opens *Bring a workspace in* from the list of workspaces, chooses *Slack's export of a workspace*, the zip, a name and an address, and waits for the report.
3. The channels are rooms, with their messages, threads, reactions and pins, formatted as piazza writes; private channels and conversations come in when the export holds them, readable by the same people. Whoever already has an account here with the same address is in the workspace; for everybody else, *People → Deactivated* lists them as brought in by an import, and *invite to claim* sends each an invite that makes what they wrote theirs.
4. Files come when the zip holds them, or when a Slack token with `files:read` is given on the page; the token is used once and forgotten. Without either, each message that had one says its name.

## Moving to piazza from Mattermost or Discord

On *Bring a workspace in*, choose *Mattermost's bulk export* (the zip `mmctl export create` writes) or *A Discord server exported by DiscordChatExporter* (its JSON export, zipped), and name the team or the server if the export holds several. [Moving in](moving-in.md) says how to make each export, and what comes across and what does not.
