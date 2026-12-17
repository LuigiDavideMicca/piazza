# Accessibility

What piazza itself, as it is made, was checked for against the Web Content Accessibility Guidelines (WCAG) 2.1, level AA - the level EN 301 549 asks of a web application - how, and what it is known not to do yet. It is piazza's own report on itself. What a server says of itself is its operator's to say: `ACCESSIBILITY_STATUS` and `ACCESSIBILITY_NOTES` ([configuration](configuration.md)), shown on its `/accessibility` page under this report, and the longer form in [legal/accessibility-statement-template.md](legal/accessibility-statement-template.md).

**Status, as measured for 0.9: partially conformant.** Every page and layer the tests reach meets the automated checks, and the keyboard, focus and screen reader names below are tested. Nobody has yet used every part of the release with a screen reader, and the four things listed under [Known not to work yet](#known-not-to-work-yet) miss a criterion. Last assessed on 17 December 2026, for piazza 0.9.

## How it is checked, in every release

- **axe-core in a real browser** (`e2e/a11y.e2e.ts` on a desk, in Chromium; `e2e/phone-a11y.e2e.ts` on the phone a release is checked on, an iPhone 16 Pro in WebKit). Every rule of WCAG 2.0 and 2.1, levels A and AA, in light and in dark, on: the landing page, logging in (and a refused password), signing up, a forgotten password, a reset link, a code by mail, about, privacy, terms, this statement and a page that is not there; the list of workspaces; a room with a mention, a list, code, a link, a thread, reactions, a poll, a picture and a file; the thread open; every layer over a room - the emoji picker, a message's menu, the pinned messages, the keys, *Go to…*, *Send later*, a poll being written, a picture closer, and on the phone the drawer and every sheet; every page of a workspace (rooms, waiting for you, threads, kept, later, files, search, people, directory, reports, statistics, the security log, tokens, settings); the account's settings with a second step being set up; moving in; and every tab of the server's admin. Zero violations is the bar, and no rule is switched off. CI runs them in a step of their own: `bunx playwright test --grep @axe`.
- **Contrast in every look** (`lib/look.test.ts`): every pair of colours that carries words against 4.5:1 and the focus ring against 3:1, in both themes, at each of the four hours of the square, with more contrast and without - a mention and a word found included.
- **Reflow**: nothing scrolls sideways at 320 CSS pixels (a desk at 400%), nor at 360, 393, 402 and 430 on a phone, except what is made to (a table, a block of code).
- **The keyboard and the focus** (`e2e/keys.e2e.ts` and the rest of the suite): every layer holds the focus while it is open, closes with Escape and hands the focus back to what opened it; `?` lists every key.
- **On a phone**, everything a finger is asked to press is 44 points each way (`fingerSized`, `e2e/iphone.ts`).

## What is in place

- A *Skip to the content* link first on every page, past the header and the rooms.
- Landmarks on every page - a header, the workspace's navigation, the main content - and headings in order; the room and the page you are on marked `aria-current`.
- Every control named; a face, a room's badge and its muted mark say in words what they show.
- New messages and answers in a thread are read out as they arrive, and nothing else (a count of reactions changing is not news); who is writing is said politely; a refusal is an alert, and a refused sign-in marks its fields and is read with them.
- *Go to…* is a combobox: the arrows move through rooms and people, and a screen reader is told which one.
- Reactions say whether one is yours (`aria-pressed`).
- Motion reduced when the system asks: the clouds and the lamps stand still, nothing slides or flashes, and the page scrolls to a message without gliding.
- Windows' high contrast (`forced-colors`): switches, buttons, popovers, sheets and the page you are on keep an edge where only a colour said it.
- The village and the sky are pictures of what the page says in words, and a screen reader is not read them.

## Known not to work yet

| What | WCAG 2.1 | Meanwhile |
| --- | --- | --- |
| Calls have no captions: what is said aloud reaches only whoever hears it. | 1.2.4 Captions (live) | Write in the room beside the call. |
| A voice message has no written version, unless whoever sent it writes one beside it. | 1.2.1 Audio-only | Ask for it in writing; a workspace can ask its people to write a line with every voice message. |
| A picture sent in a room is described by its file name alone: there is no way yet to write a description for it. | 1.1.1 Non-text content | Say what it shows in the message it is sent with. |
| What people write is marked as being in the language of the page, whatever language it is really in: a screen reader may read it with the wrong voice. | 3.1.2 Language of parts | - |

What people write and upload - a pdf nobody tagged, a video without captions - is as accessible as its author made it; a page a message links to is its own site's.

## What a person should check before 1.0

Automated checks find only part of what can stand in somebody's way. Before piazza claims full conformance, a person should use it, end to end, with NVDA on Windows (Firefox and Chrome), VoiceOver on a Mac (Safari) and on an iPhone, and TalkBack on Android: signing in, reading a room, writing, answering in a thread, reacting, searching, uploading a file, a call, the settings and the admin's pages. And somebody who uses a screen reader every day, rather than somebody trying one out.
