# piazza on a phone

piazza has no app in a store. On a phone it is the same pages, added to the Home Screen: a window of its own, notifications with every window closed, a number on its icon, and a page for when there is no connection. This is what that rests on, what was verified and where, and what is still to be checked on a real device.

Everything about iPhones below was checked against WebKit's and Apple's own pages on 2026-12-09; each claim carries its source. **None of it was run on a real iPhone by this release's tests** - see [What only a real phone can say](#what-only-a-real-phone-can-say).

## Add it to the Home Screen

On an iPhone or an iPad every browser is WebKit, and a tab - of Safari, Chrome or any other - has no notifications at all: `Notification` and `PushManager` do not exist there. They exist only for a web app added to the Home Screen, since iOS 16.4 ([WebKit, *Web Push for Web Apps on iOS and iPadOS*](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/); [Apple, *Sending web push notifications in web apps and browsers*](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)). Other browsers can add to the Home Screen since the same version.

So a tab on an iPhone is not told "this browser has no notifications". In *Settings*, where the switch would be, and once on the list of workspaces, it is shown how to get there, in the words of the browser it is in (told apart by `CriOS/`, `FxiOS/`, `EdgiOS/` in the user agent, as [Chromium](https://chromium.googlesource.com/chromium/src/+/HEAD/docs/ios/user_agent.md) documents), with the other browser's steps one touch away:

- **Safari**: the Share button (on iOS 26, under the ••• button), *Add to Home Screen*, leave *Open as Web App* on, *Add* ([Apple's guide](https://support.apple.com/guide/iphone/iphea86e5236/ios)). On iOS 26 a person can turn *Open as Web App* off; the icon then opens a tab, and there are no notifications ([WebKit, Safari 26](https://webkit.org/blog/16993/news-from-wwdc25-web-technology-coming-this-fall-in-safari-26-beta/)).
- **Chrome**: the Share button at the right of the address bar, *Add to Home Screen*, *Add* ([Google's help page](https://support.google.com/chrome/answer/15085120?co=GENIE.Platform%3DiOS)).

Then: open piazza from the Home Screen, sign in, and turn notifications on in *Settings*.

What makes the icon an app: the manifest's `display: standalone` (an iPhone gives notifications only to a manifest with a display of its own), an `id` (`/app`, which iOS has used with the name to tell apps apart since 16.4), an `apple-touch-icon` of 180 px with no transparent corner (it takes precedence over the manifest's icons, and an iPhone ignores icons whose purpose is only `maskable`), and a first screen for each size of iPhone (`apple-touch-startup-image`; without one the app starts on a white page). `bun scripts/icons.ts` makes the pictures from the logo.

## Notifications

### What goes wrong on an iPhone, and what piazza does about each

1. **A push that shows nothing costs the subscription.** WebKit requires every push to show a notification; a `push` event that ends without `showNotification()` is counted, and at the third the browser removes every subscription of the site (`maxSilentPushCount = 3` in WebKit's [`WebPushDaemonConstants.h`](https://github.com/WebKit/WebKit/blob/main/Source/WebKit/Shared/WebPushDaemonConstants.h); Apple's page says only that "Safari revokes the push notification permission"). piazza's service worker used to show nothing when a window was in sight, or when it could not read the push. It now **always shows something**: what it was sent, or, for a push it cannot read, "Something new is waiting for you" in the reader's language.
2. **The server sent pushes the worker then swallowed.** "Not here" was decided for a whole workspace, so somebody reading workspace A was pushed about workspace B, and the worker - seeing a window - showed nothing. Now the worker shows it (the page in A says nothing about B, so the notification is the only word of it), and presence is counted by page: each open page beats under a name of its own, says when nobody has touched it for five minutes, and says so the moment it is hidden or closed. Somebody is *here* for a workspace when a page of it is in sight and touched; anything else - another workspace, a tab left open on a desk, a phone just put in a pocket - and what is for them goes to their closed browsers. A page put away no longer counts for fifty more seconds.
3. **A lost subscription stayed lost.** An iPhone drops subscriptions without telling anybody: WebKit never sends `pushsubscriptionchange` ([bug 294421](https://bugs.webkit.org/show_bug.cgi?id=294421), "We don't currently emit the pushsubscriptionchange event for any type of Web Push"). piazza asked only when the switch was turned. It now asks **at every launch, on any page**: the subscription is read, made again if it is gone, and the server is told when it changed (and twice a day regardless). A push service's `410 Gone` still removes a subscription on the server's side.
4. **A tab was told there were no notifications.** See above.
5. **A tap did not open the room.** On a Home Screen app `notificationclick` does not fire reliably ([bug 268797](https://bugs.webkit.org/show_bug.cgi?id=268797), open since February 2024, with reports through iOS 27.2 on the day this was written; also [263687](https://bugs.webkit.org/show_bug.cgi?id=263687)). piazza now sends **declarative web push**.

### Declarative web push

Every push piazza sends is a declarative message ([the Push API](https://www.w3.org/TR/push-api/#declarative-push-message); [WebKit, *Meet Declarative Web Push*](https://webkit.org/blog/16535/meet-declarative-web-push/)), sealed as before (RFC 8291):

```json
{ "web_push": 8030, "notification": { "title": "Ada in #general", "body": "…", "navigate": "https://chat.example/w/acme/c/7#m-123", "tag": "piazza-7", "lang": "it", "silent": false }, "app_badge": 3 }
```

- A browser that knows the form - every browser on an iPhone since iOS 18.4, Safari on a Mac since 18.5 - shows the notification itself and opens `navigate` when it is tapped. The service worker is not woken, so nothing of piazza's can fail to show it, and such a push is exempt from the penalty above.
- Every other browser hands the same bytes to `public/sw.js`, which reads them and shows the same thing; a tap is the worker's `notificationclick`, which focuses the open window and takes it to the room, or opens one.
- `navigate` must be a whole address: it is `PUBLIC_URL` where that is set, otherwise the address the browser subscribed from. The worker opens only paths of its own server, whatever a push says.
- `app_badge` stands beside `notification`, not inside it: that is where WebKit's parser reads it ([`NotificationJSONParser.cpp`](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/Modules/notifications/NotificationJSONParser.cpp)), whatever the example in its own article shows. The message is never `mutable`: a mutable message wakes the worker, which is what must not be needed.
- Reported in bug 268797: on some versions `navigate` is not followed when the app was already running in the background. For that case the app, when it comes to the front on an iPhone's Home Screen, offers the newest notification still unread in a small bar at the bottom - one touch away, never a jump the person did not ask for.

What an iPhone ignores in a notification: `badge`, `actions`, `image`, `icon` (the app's own icon is shown), and `tag` does not replace an earlier notification ([bug 258922](https://bugs.webkit.org/show_bug.cgi?id=258922)). None of these is relied on.

### The number on the icon

`GET /api/waiting` counts what rings for a person and is not read, across their workspaces: where they were named, and what was written to them face to face in a conversation they did not mute. The app sets it on its icon (the [Badging API](https://developer.mozilla.org/docs/Web/API/Badging_API): `navigator.setAppBadge`; on an iPhone it comes with the permission for notifications, since 16.4) when it is opened, when it comes to the front and when something is read; a push carries it for when the app is closed.

### What a notification says

A notification ends on a lock screen, and a letter crosses a mail relay as it is written. How much either says is chosen three times, and the most private choice is what is written:

| | Says |
| --- | --- |
| `full` | who wrote, where, and the first words (as before 0.8) |
| `sender` | who wrote and where; nothing of what was said |
| `hidden` | that something waits - no name, no room, no workspace; a letter's link goes to the list of workspaces |

- each person, in *Settings* → *What a notification says*;
- a workspace's owner or an admin, in the workspace's settings: the most any notification about that workspace says (written in the workspace's record and in the security log);
- whoever runs the instance: [`NOTIFY_DETAIL_MAX`](configuration.md).

It applies to pushes, to the notifications of an open tab, to the letter about a mention or a direct message, to reminders (whose text is the person's own words) and to calls; the day's letter, which never quoted anything, counts a room it may not name without naming it.

A browser's subscription belongs to the sign-in it was made in. Signing out removes it at once; a browser signed out from elsewhere, by a change of password or by the session's time running out is sent nothing more and its subscription is deleted at the next attempt.

## Without a connection

- **The app opens.** The service worker answers a page it cannot fetch with the offline page (`public/offline.html`, a file with nobody's data in it), which shows the rooms as they were when there was last a connection - names and counts, kept in the browser (IndexedDB) - says clearly that it is offline, and goes back to the app by itself when the connection returns. Nothing anybody wrote is kept: no page of the app and no answer of the api is cached.
- **What is written waits.** A message written with no connection - in a room, a thread, or on the offline page - is kept in the browser and shown above the field as *waiting*, with *Send now* and *Discard*. It is sent when the browser says the connection is back, when piazza is opened or looked at again, and every twenty seconds in between. There is no sending in the background: WebKit has no Background Sync and will not have ([bug 204117](https://bugs.webkit.org/show_bug.cgi?id=204117), WONTFIX). A message that waited more than a day is not sent by itself; its writer is asked.
- **Once.** Every message a browser sends carries a key made before the first try; the server says a key once and answers the second try with the message the first became (`message_keys`, kept thirty days). A message whose answer was lost in a tunnel is not said twice. Words only: a file is on the server already or not at all.
- **Nothing stays after signing out.** Signing out empties what the browser kept - the rooms, the queue, the drafts - turns notifications off and removes the subscription; so does finding the session ended, or somebody else signing in. A message still waiting when its writer's session ends is lost with it: privacy first.

## Presence, and a sound

Somebody who has a page of a workspace in sight and has not touched it for five minutes is *away*: still in the square, their lamp turned down, and what is for them goes to their phone. Presence is held in memory; nothing is written of when anybody came or went.

A sound for a message that rings - two soft notes made in the browser, no file fetched - is off until its person turns it on in *Settings*, on that device only.

## The phone check

`bunx playwright test --project=phone` runs every `e2e/phone*.e2e.ts` in WebKit with the profile of the phone a release is checked on (`e2e/iphone.ts`): an iPhone 16 Pro with Chrome.

- **393 × 852 at 3×**, Chrome's name in the user agent. Apple's own figure for the 16 Pro is 402 × 874; nothing may scroll sideways at **360, 393, 402 or 430**.
- From the Home Screen the app has the whole screen under a 59-point notch and over a 34-point home bar, both simulated. In a tab Chrome keeps its bars: **their height is not published anywhere and no engine on a desk has them**, so the tab is given Safari's measured 659 points until the figure is read off the phone (`E2E_IPHONE_TAB_HEIGHT`).
- What it holds: signing in, rooms, sending, search, slash commands, sections, drafts, statistics, the settings of notifications, the way to the Home Screen for Chrome and for Safari, the offline page and the queue, the language of the public pages - by a finger; no horizontal overflow on any page; and on the screens 0.8 touched, everything to press takes 44 points.
- The service worker's part runs in Chromium with the same profile, because the WebKit that runs on a desk has no service workers; recording a voice message likewise, because it has no microphone.

## What only a real phone can say

Before a release, on the iPhone itself (Chrome, then the Home Screen app):

1. A tab shows the steps for Chrome, and following them puts piazza on the Home Screen with its icon, its name and a first screen that is not white.
2. Notifications turn on; a mention and a direct message ring with the app closed, with the phone locked, and with the app open on another workspace; none rings while the room is being read.
3. A tap opens the right room: app closed, app in the background, app open elsewhere. Where it does not, the bar at the bottom offers it.
4. The icon shows a number, and loses it when the room is read.
5. After two days untouched, a mention still rings (the subscription survived, or was made again at launch).
6. In flight mode the app opens on the rooms, a message waits, and is sent once when the connection is back.
7. A voice message is recorded and plays (MP4/AAC on an iPhone).
8. `innerHeight` in a Chrome tab, bars shown: the number for `E2E_IPHONE_TAB_HEIGHT`.
9. *What a notification says* set to *only that something waits*: the lock screen shows no name and no room.
