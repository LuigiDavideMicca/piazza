# piazza on a desk

piazza has no program to download for a computer. It installs from the browser as an app of its own: a window, an icon in the taskbar or the Dock with the number of what waits for you on it, notifications with the window closed, `web+piazza:` links that open in it, and shortcuts on its icon. It is the same pages as in a tab, kept up to date by the server, with the browser's own passkeys, calls, screen sharing, spelling and certificates. This page says how to install it on each system, what works in which browser, and how a company puts it on every machine at once. Its twin for phones is [docs/phone.md](phone.md).

Why not a program of its own: one would be a copy of a browser to keep patched, and on macOS and Linux the system's web views cannot do passkeys for a server's own address or share a screen in a call. The study behind that choice, with its sources, is kept outside the repository; what it decided is below, and what would change it is at the end.

## Install it

Open your piazza in the browser, sign in, then:

| Browser | How |
| --- | --- |
| **Chrome** (Windows, macOS, Linux, ChromeOS) | The install button at the right of the address bar, or the menu ⋮ → *Cast, save and share* → *Install page as app*. piazza offers the same under *Your workspaces* and in *Settings* → *This browser, and the others* → *piazza on this computer*. |
| **Edge** (Windows, macOS, Linux) | The *App available* button in the address bar, or ⋯ → *Apps* → *Install this site as an app*. The same offer in piazza as for Chrome. |
| **Safari** 17 and later (macOS 14 Sonoma and later) | *File* → *Add to Dock*, keep the name, *Add*. piazza shows these two steps in Safari on a Mac. |
| **Firefox** | Firefox on Windows from 143 can pin a site as a web app from its menu. piazza works there as in a tab; the links, the shortcuts and the title bar below are Chromium's and are not offered. Not tried by piazza's tests. |

The installed app opens at *Your workspaces* (`/app`). One install per server: two piazzas on two addresses are two apps, each with its own icon.

## What the app does, and where

| | Chrome and Edge, Windows and macOS | Chrome and Edge, Linux | Safari web app, macOS |
| --- | --- | --- | --- |
| A window of its own, an icon in the taskbar or the Dock | yes | yes | yes |
| Its own title bar, the sky going up under the window's buttons | yes, *window-controls-overlay*: the chevron ⌃ in the bar turns it off and on | yes | no: Safari draws its own bar |
| The number of what waits, on the icon | yes | as the desktop allows: not promised, not tried | yes, once notifications are allowed |
| Notifications with the window closed | while the browser runs: on Windows, Chrome's *Continue running background apps when Google Chrome is closed* (Edge: *Continue running background extensions and apps when Microsoft Edge is closed*) must stay on; on macOS Chrome keeps running with no window | as on Windows | yes, delivered by the system |
| `web+piazza:` links open in the app | yes, after the browser asks you once | yes | no |
| Shortcuts on the icon: *Search*, *Waiting for you*, *Threads*, *Your workspaces* | yes: right click on the taskbar icon, or on the Dock icon | where the desktop shows a launcher's actions | no |
| A link or a shortcut comes to the window already open | yes (`launch_handler`) | yes | no: a second window |
| Share a page or a link to piazza from another app | where the system's share sheet lists web apps: Chrome on ChromeOS; on Windows, not tried | no | no |
| Start when you sign in to the computer | yes, by you: see below | yes | yes, by you: see below |
| Passkeys, calls, screen sharing, the camera | yes | yes | yes |

Nothing here needs piazza's server to do anything new: these are the manifest's (`public/manifest.webmanifest`) and the page's, read by the browser.

### The number on the icon

It is what rings for you and is not read, across all your workspaces: where you were named, and what was written to you face to face in a conversation you did not mute (`GET /api/waiting`, the same as on a phone). The app sets it when it opens, when it comes to the front, when you read something, and, on a desk, as soon as something new for you arrives while its window is open behind others; a push sets it while the window is closed. The tab's title says the same count for the workspace in sight.

### The title bar

Where the browser lets the page draw the title bar (Chrome and Edge on a desk, *window-controls-overlay*), the sky of the hour goes up to the top of the window, the window's buttons stand on it in its colour, and a strip of it along the top moves the window as a title bar does. Nothing that can be pressed is under the window's buttons or that strip: the workspace's name, the rooms' button and the header of the other pages start below it. The chevron the browser puts in the bar gives the window its ordinary title bar back.

### Links: `web+piazza:`

A link written as `web+piazza:/w/acme/c/12` opens the room `12` of the workspace `acme` on the server the app was installed from; `web+piazza:/w/acme/c/12#m-345` opens it at the message `345`. With the server's address, `web+piazza://chat.example.com/w/acme`, it opens on that server only if it is the app's own; another server's link opens a page that names it and asks before leaving. A link opens a workspace, a room or a message, the list of workspaces, the settings or an invitation, and nothing else: the rest opens the list of workspaces. Signed out, it opens the sign-in page, and the room after it.

The browser asks the first time a page or another program opens such a link, and remembers the answer (Chrome: *Settings* → *Privacy and security* → *Site settings* → *Additional permissions* → *Protocol handlers*). The `web+` is the standard's: a site may not take a scheme of its own such as `piazza:`.

### Shortcuts

*Search*, *Waiting for you* and *Threads* open in the workspace on screen, or the one you opened last on this computer (kept in the browser, on this device only), or your only one; otherwise the list of workspaces. *Your workspaces* opens the list.

### Sharing to piazza

Where the system's share sheet lists web apps, *Share* → *piazza* opens a page that shows what was shared and the rooms and conversations of your workspaces. The one you pick opens with the words in its field, as a draft of yours, after whatever you had half written there. Nothing is sent until you send it. Words and links only: a file is not taken this way yet.

## Start it when you sign in

There is no way for a site to start itself at login; you choose it.

- **Chrome**: open `chrome://apps` (or `about://apps`), right click piazza → *Start app when you sign in*.
- **Edge**: open `edge://apps`, piazza's ⋯ → *Auto-start on device login*.
- **Safari on a Mac**: *System Settings* → *General* → *Login Items* → *+*, and pick piazza in your *Applications* folder (`~/Applications`).

## For an organisation: install it on every machine

Chrome and Edge install a web app on every managed machine from the policy **`WebAppInstallForceList`**, and keep it installed: it cannot be removed by the person, and leaving the policy takes it away. The value is a list; for piazza:

```json
[{ "url": "https://chat.example.com/app", "default_launch_container": "window", "create_desktop_shortcut": true }]
```

- **Windows, Group Policy or Intune**: Chrome's ADMX, *Google Chrome* → *Web applications* → *Configure list of force-installed Web Apps*; Edge's, *Microsoft Edge* → *Configure list of force-installed Web Apps*, with the JSON above. Or the registry, as a string value holding the JSON: `HKLM\Software\Policies\Google\Chrome\WebAppInstallForceList`, `HKLM\Software\Policies\Microsoft\Edge\WebAppInstallForceList`.
- **macOS**: a configuration profile for `com.google.Chrome` or `com.microsoft.Edge` with the key `WebAppInstallForceList`, an array of dictionaries with the same keys.
- **Linux**: Chrome reads `/etc/opt/chrome/policies/managed/*.json`: `{ "WebAppInstallForceList": [ … ] }`; Edge reads `/etc/opt/edge/policies/managed/`.

The address must be the app's own, `PUBLIC_URL` followed by `/app`: the manifest's `id` is `/app`, so the policy installs the same app a person would. Google's and Microsoft's pages list every key: [Chrome Enterprise policy list](https://chromeenterprise.google/policies/#WebAppInstallForceList), [Microsoft Edge policy reference](https://learn.microsoft.com/deployedge/microsoft-edge-policies#webappinstallforcelist).

Safari and Firefox have no such policy for a web app.

## What is checked, and what only a real window can say

`e2e/desktop.e2e.ts`, in the desk half of the suite (`bunx playwright test --project=desk`): the manifest's fields, the shortcuts' pictures, where each `web+piazza:` link goes signed in and out and what it refuses, the shortcuts with one and with two workspaces, a shared page that waits in a room's field, and the title bar - in Chromium, given the `navigator.windowControlsOverlay` an installed window has (no engine driven by a test is one): the strip is there, it moves the window, and nothing that can be pressed is under it, on a workspace, the list, the settings and the landing, wide and narrow; and in a tab it is not there. `lib/protocol.test.ts` holds every way a link is read, `lib/desktop.test.ts` which browser is offered what.

No browser driven by a test is an installed window, so before a release, by hand, on Windows with Chrome and Edge and on a Mac with Chrome and Safari:

1. Install from the address bar and from piazza's own button; the app opens at *Your workspaces*.
2. The title bar: the window moves by its top, the buttons sit on the sky, nothing is under them; the chevron gives the plain bar back.
3. With the window behind others, a mention from another account: the number on the icon goes up; read it, and it goes.
4. With the window closed and the browser running, a mention: a notification, and a click on it opens the room in the app.
5. A `web+piazza:` link clicked in another program (a mail, a document): the browser asks once, then the room opens in the window already open.
6. Each shortcut from the taskbar's or the Dock's menu.
7. *Start app when you sign in*, then sign out of the computer and in again.
8. Safari on a Mac: *Add to Dock*, notifications allowed, the number on the icon.

## Not yet

- A file shared to piazza from another program (`share_target` with files, `file_handlers`): it needs a way to hand a file to a room's field before the room is chosen. Words and links come today.
- A tray icon, a shortcut for the whole system, notifications with the browser closed altogether, and an installer (MSI) of its own: a web app has none of them. They are what a thin program around piazza would add, and the reason one would be written - when an organisation asks for the installer or the tray, or when messages are encrypted end to end and the keys want a place of their own.
