# The api, route by route

<!-- written by `bun scripts/openapi.ts` from the code: do not edit by hand -->

Every route of piazza's api, what it takes, what it gives back, and whether a token reaches it. The same as an OpenAPI 3.1 document is [`api/openapi.json`](../api/openapi.json), and every instance serves it at `/api/openapi.json`. Who a token is and what it may do is in [Bots and webhooks](integrations.md).

**Token**: `read` or `write` is the scope a token needs; `-` is a route no token reaches. The names under *Takes* and *Gives* are the shapes in `components.schemas` of the document.

## admin

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/admin/actions` | - |  | `AdminActions` | What was done from this page, newest first. |
| `GET` | `/api/admin/jobs` | - |  | `AdminWork` | The work waiting, running, done and given up, by kind, and what gave up with the reason. |
| `DELETE` | `/api/admin/jobs/{id}` | - |  | `Done` |  |
| `POST` | `/api/admin/jobs/{id}/retry` | - |  | `Done` | a dead job is given all its attempts again, from now |
| `GET` | `/api/admin/overview` | - |  | `AdminOverview` |  |
| `GET` | `/api/admin/security` | - |  | `SecurityEvents` | Everything, for the people who run the instance. |
| `GET` | `/api/admin/security/export` | - |  | not JSON |  |
| `GET` | `/api/admin/settings` | - |  | `SettingList` |  |
| `DELETE` | `/api/admin/settings/{key}` | - |  | `Setting` | Back to what .env says. |
| `PUT` | `/api/admin/settings/{key}` | - | `SettingChange$Request` | `Setting` | One setting decided from the page. |
| `GET` | `/api/admin/statistics` | - |  | `Statistics` |  |
| `GET` | `/api/admin/statistics/export` | - |  | not JSON |  |
| `GET` | `/api/admin/users` | - |  | `AdminUsers` |  |
| `DELETE` | `/api/admin/users/{user}` | - |  | `Done` |  |
| `POST` | `/api/admin/users/{user}/admin` | - | `AdminGrant$Request` | `Done` |  |
| `POST` | `/api/admin/users/{user}/reset-link` | - |  | `ResetLink` | How somebody gets back in on a server that sends no mail |
| `POST` | `/api/admin/users/{user}/suspend` | - | `Suspension$Request` | `Done` | a suspended account signs in nowhere |
| `POST` | `/api/admin/users/{user}/two-step-off` | - |  | `Done` | For whoever lost the phone and the codes with it |
| `GET` | `/api/admin/workspaces` | - |  | `AdminWorkspaces` |  |
| `DELETE` | `/api/admin/workspaces/{id}` | - |  | `Done` |  |

## attachments

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `DELETE` | `/api/attachments/{id}` | `write` |  | `Done` | taking a file back before it is sent |
| `GET` | `/api/attachments/{id}` | `read` |  | not JSON | Served by go, not by public/ |
| `GET` | `/api/attachments/{id}/thumb/{size}` | `read` |  | not JSON | the small copy, to whoever may have the picture |

## avatars

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/avatars/{key}` | - |  | not JSON | a face is shown to whoever is signed in |

## emoji

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/emoji/{key}` | - |  | not JSON | to whoever is in the workspace it belongs to, and to nobody else |

## gifs

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/gifs` | - |  | `GifResults` |  |
| `GET` | `/api/gifs/{id}/{size}` | - |  | not JSON |  |

## hooks

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/api/hooks/{token}` | - | `HookPost$Request` | `HookDone` | Anybody who holds the address writes in its room, as its bot |
| `POST` | `/api/hooks/{token}/slack` | - | `HookPost$Request` | `HookDone` | The same address with /slack after it reads everything posted to it as Slack's format. |

## imports

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/imports` | - |  | `ImportList` |  |
| `POST` | `/api/imports` | - | `NewImport$Request` | `Transfer` |  |
| `PUT` | `/api/imports/{id}` | - |  | `Received` | One piece of the archive, its bytes the body, at the offset it says |
| `POST` | `/api/imports/{id}/start` | - |  | `Transfer` | The archive has arrived whole |

## instance

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/instance` | - |  | `Instance` |  |

## invites

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/invites/{token}` | - |  | `InviteInfo` |  |
| `POST` | `/api/invites/{token}/accept` | - |  | `Workspace` |  |

## language

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/language` | - |  | not JSON | A plain link, so that it works where no script runs |

## login

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/api/login` | - |  | not JSON |  |
| `POST` | `/api/login/passkey` | - | `PasskeySignIn$Request` | `Me` | The answer of a passkey at the door |
| `POST` | `/api/login/passkey/begin` | - |  | `PasskeyOptions` | For a sign-in by passkey alone |

## logout

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/api/logout` | - |  | not JSON |  |

## me

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/me` | `read` |  | `Me` |  |

## openapi.json

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/openapi.json` | `read` |  | not JSON | Open to anybody, as the source it is written from is |

## password

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/api/password/forgot` | - | `ForgotPassword$Request` | `Done` | Always the same answer, whether or not the address has an account |
| `GET` | `/api/password/reset/{token}` | - |  | `ResetInfo` |  |
| `POST` | `/api/password/reset/{token}` | - | `NewPassword$Request` | `Done` |  |

## profile

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/profile` | - |  | `Profile` |  |
| `PATCH` | `/api/profile` | - | `ProfilePatch$Request` | `Profile` |  |
| `GET` | `/api/profile/activity` | - |  | `SecurityEvents` | A person's own |
| `DELETE` | `/api/profile/avatar` | - |  | `Profile` |  |
| `POST` | `/api/profile/avatar` | - | `AvatarForm$Request` | `Profile` |  |
| `POST` | `/api/profile/delete` | - | `AccountDeletion$Request` | `Done` |  |
| `PUT` | `/api/profile/digest` | - | `DigestChoice$Request` | `DigestChoice` |  |
| `PUT` | `/api/profile/drafts` | - | `DraftsSetting$Request` | `DraftsSetting` | Kept on the device or on the server too. |
| `POST` | `/api/profile/email` | - | `EmailChange$Request` | `Profile` | the password is asked again |
| `GET` | `/api/profile/export` | - |  | not JSON | everything the server holds that this person wrote or set, as one file |
| `PUT` | `/api/profile/language` | - | `LanguageChoice$Request` | `LanguageChoice` |  |
| `PUT` | `/api/profile/notifications` | - | `NotificationChoice$Request` | `NotificationChoice` |  |
| `PUT` | `/api/profile/notify-detail` | - | `NotifyDetail$Request` | `NotifyDetail` |  |
| `GET` | `/api/profile/passkeys` | - |  | `PasskeyList` |  |
| `POST` | `/api/profile/passkeys` | - | `PasskeyMade$Request` | `PasskeyAdded` | The second half |
| `PATCH` | `/api/profile/passkeys/{id}` | - | `PasskeyName$Request` | `Done` |  |
| `POST` | `/api/profile/passkeys/{id}/remove` | - | `PasskeyRemove$Request` | `Done` | Taking a passkey away takes the password, as turning the app's code off does. |
| `POST` | `/api/profile/passkeys/begin` | - | `PasskeyBegin$Request` | `PasskeyOptions` | The first half of making a passkey |
| `POST` | `/api/profile/password` | - | `PasswordChange$Request` | `Done` |  |
| `PUT` | `/api/profile/quiet` | - | `Quiet$Request` | `Quiet` |  |
| `GET` | `/api/profile/sessions` | - |  | `SessionList` |  |
| `DELETE` | `/api/profile/sessions/{id}` | - |  | `Done` |  |
| `POST` | `/api/profile/sessions/revoke` | - |  | `Done` |  |
| `POST` | `/api/profile/two-step/begin` | - |  | `TwoStepBegin` |  |
| `POST` | `/api/profile/two-step/confirm` | - | `TwoStepCode$Request` | `RecoveryCodes` |  |
| `POST` | `/api/profile/two-step/off` | - | `TwoStepOff$Request` | `Done` |  |
| `POST` | `/api/profile/verify` | - |  | `Done` | a letter with a new confirmation link, for whoever lost the first |

## push

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/push/key` | - |  | `PushKey` |  |
| `DELETE` | `/api/push/subscriptions` | - | `PushGone$Request` | `Done` |  |
| `POST` | `/api/push/subscriptions` | - | `PushSubscription$Request` | `Done` |  |

## read

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/api/read` | - |  | `ReadAllDone` | Every room of every workspace this person is in, read. |

## scim

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/scim/v2/Groups` | - |  | not JSON |  |
| `POST` | `/api/scim/v2/Groups` | - |  | not JSON |  |
| `DELETE` | `/api/scim/v2/Groups/{id}` | - |  | not JSON | A group deleted is the workspace's group gone with it. |
| `GET` | `/api/scim/v2/Groups/{id}` | - |  | not JSON |  |
| `PATCH` | `/api/scim/v2/Groups/{id}` | - |  | not JSON |  |
| `PUT` | `/api/scim/v2/Groups/{id}` | - |  | not JSON |  |
| `GET` | `/api/scim/v2/ResourceTypes` | - |  | not JSON |  |
| `GET` | `/api/scim/v2/Schemas` | - |  | not JSON |  |
| `GET` | `/api/scim/v2/ServiceProviderConfig` | - |  | not JSON | GET /ServiceProviderConfig |
| `GET` | `/api/scim/v2/Users` | - |  | not JSON |  |
| `POST` | `/api/scim/v2/Users` | - |  | not JSON |  |
| `DELETE` | `/api/scim/v2/Users/{id}` | - |  | not JSON | A person deleted is put away, as one made inactive is, and is no SCIM person here any more |
| `GET` | `/api/scim/v2/Users/{id}` | - |  | not JSON |  |
| `PATCH` | `/api/scim/v2/Users/{id}` | - |  | not JSON |  |
| `PUT` | `/api/scim/v2/Users/{id}` | - |  | not JSON |  |

## signup

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/api/signup` | - | `SignUp$Request` | `Me` |  |

## sso

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/sso/callback` | - |  | not JSON |  |
| `POST` | `/api/sso/second-step` | - | `SSOSecondStep$Request` | `SSOSignedIn` | The second half of a sign-in through the provider, where SSO_SECOND_STEP is "piazza" |
| `GET` | `/api/sso/second-step/passkey` | - |  | `PasskeyOptions` | The challenge for a passkey of somebody the identity provider has just named, where SSO_SECOND_STEP is "piazza" |
| `GET` | `/api/sso/start` | - |  | not JSON |  |

## stats

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/stats` | - |  | `Stats` | the same numbers for every visitor |

## transfers

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/transfers/{id}` | - |  | `Transfer` | how an export, or an import, is getting on |
| `GET` | `/api/transfers/{id}/download` | - |  | not JSON | Its owner takes it once, within the day, and only while they still own the workspace. |

## verify

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/api/verify/{token}` | - |  | `Done` | No session asked |

## waiting

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/waiting` | - |  | `Waiting` |  |

## workspace

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `DELETE` | `/api/w/{workspace}` | - | `WorkspaceDeletion$Request` | `Done` |  |
| `GET` | `/api/w/{workspace}` | `read` |  | `WorkspaceView` |  |
| `PATCH` | `/api/w/{workspace}` | - | `WorkspacePatch$Request` | `Workspace` |  |

## workspace: actions

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/actions` | - |  | `ActionList` |  |

## workspace: bots

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/api/w/{workspace}/bots` | - | `NewBot$Request` | `Secret` |  |
| `DELETE` | `/api/w/{workspace}/bots/{id}` | - |  | `Done` |  |
| `POST` | `/api/w/{workspace}/bots/{id}/token` | - |  | `Secret` | a new key for a bot |

## workspace: channels

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/channels` | `read` |  | `ChannelList` |  |
| `POST` | `/api/w/{workspace}/channels` | `write` | `NewChannel$Request` | `Channel` |  |
| `DELETE` | `/api/w/{workspace}/channels/{channel}` | - |  | `Done` | A room is archived before it is deleted |
| `GET` | `/api/w/{workspace}/channels/{channel}` | `read` |  | `ChannelDetail` |  |
| `PATCH` | `/api/w/{workspace}/channels/{channel}` | - | `ChannelPatch$Request` | `Channel` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/attachments` | `write` | `AttachmentForm$Request` | `Attachment` | An upload waits, unlinked, for the message that carries it |
| `GET` | `/api/w/{workspace}/channels/{channel}/commands` | `read` |  | `RoomCommands` | the commands a room's bots hear, to whoever may read the room. |
| `GET` | `/api/w/{workspace}/channels/{channel}/draft` | `read` |  | `Draft` |  |
| `PUT` | `/api/w/{workspace}/channels/{channel}/draft` | `write` | `DraftSave$Request` | `Draft` | The draft as it is now |
| `POST` | `/api/w/{workspace}/channels/{channel}/join` | `write` |  | `Channel` | Back into a public room one had left, or was never in. |
| `POST` | `/api/w/{workspace}/channels/{channel}/members` | - | `ChannelInvite$Request` | `Person` | how a private room gains a member, and how a guest gains a room at all |
| `DELETE` | `/api/w/{workspace}/channels/{channel}/members/{user}` | - |  | `Done` | Walking out of a room, or being shown out of it. |
| `GET` | `/api/w/{workspace}/channels/{channel}/messages` | `read` |  | `MessageList` | ?before=<id> pages back through history |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages` | `write` | `NewMessage$Request` | `Message` |  |
| `DELETE` | `/api/w/{workspace}/channels/{channel}/messages/{message}` | `write` |  | `Done` |  |
| `PATCH` | `/api/w/{workspace}/channels/{channel}/messages/{message}` | `write` | `MessageEdit$Request` | `Message` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages/{message}/close` | `write` |  | `Message` | whoever asked closes it, or whoever keeps the room |
| `GET` | `/api/w/{workspace}/channels/{channel}/messages/{message}/edits` | `read` |  | `EditHistory` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages/{message}/follow` | `write` | `FollowToggle$Request` | `FollowToggle` | Asked of any message of a conversation |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages/{message}/forward` | `write` | `ForwardTo$Request` | `Message` | Carried to another room this person can write in, with what it said and who said it where. |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages/{message}/pin` | `write` | `PinToggle$Request` | `Message` | pinning is for whoever takes part in the room as a member, or for its admins, as the workspace says |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages/{message}/reactions` | `write` | `ReactionToggle$Request` | `ReactionUpdate` | one click puts a reaction on, the same click takes it off |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages/{message}/report` | - | `NewReport$Request` | `Done` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages/{message}/save` | `write` | `SaveToggle$Request` | `SaveToggle` |  |
| `GET` | `/api/w/{workspace}/channels/{channel}/messages/{message}/thread` | `read` |  | `Thread` | Asked of any message of it. |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages/{message}/thread/read` | `write` |  | `Done` | The thread is read to its end |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages/{message}/unread` | `write` |  | `Done` | Back among the unread, from this message on |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages/{message}/vote` | `write` | `Vote$Request` | `Message` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/mute` | `write` | `MuteToggle$Request` | `Channel` | a muted room keeps counting and stops ringing. |
| `POST` | `/api/w/{workspace}/channels/{channel}/notify` | `write` | `NotifyLevel$Request` | `NotifyLevel` |  |
| `GET` | `/api/w/{workspace}/channels/{channel}/pins` | `read` |  | `MessageList` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/polls` | `write` | `NewPoll$Request` | `Message` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/read` | `write` |  | `Done` |  |
| `PUT` | `/api/w/{workspace}/channels/{channel}/retention` | - | `RoomRetentionChange$Request` | `RoomRetentionChange` | A room's own rule, or back to the workspace's. |
| `POST` | `/api/w/{workspace}/channels/{channel}/scheduled` | `write` | `NewScheduled$Request` | `Scheduled` |  |
| `PUT` | `/api/w/{workspace}/channels/{channel}/section` | `write` | `RoomPlacement$Request` | `RoomPlacement` | A room moved into a section of this person's, before one of its rooms or at its end |
| `POST` | `/api/w/{workspace}/channels/{channel}/star` | `write` | `StarToggle$Request` | `StarToggle` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/typing` | `write` |  | `Done` | who is typing is said by Go, with the name from the session |
| `GET` | `/api/w/{workspace}/channels/{channel}/voice` | - |  | `VoiceState` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/voice/beat` | - | `VoicePeer$Request` | `VoiceState` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/voice/decline` | - |  | `Done` | "not now", from the side that was rung |
| `POST` | `/api/w/{workspace}/channels/{channel}/voice/ice` | - | `VoicePeer$Request` | `VoiceIce` | a relay's credential runs out |
| `POST` | `/api/w/{workspace}/channels/{channel}/voice/join` | - |  | `VoiceSeat` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/voice/leave` | - | `VoicePeer$Request` | `Done` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/voice/show` | - | `VoiceShow$Request` | `VoiceState` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/voice/signal` | - | `VoiceSignals$Request` | `Done` | Two browsers finding each other. |

## workspace: directory

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/directory` | - |  | `DirectoryView` |  |
| `PUT` | `/api/w/{workspace}/directory/decides` | - | `DirectoryDecides$Request` | `Done` | The owner's word that the provider decides who is in at all. |
| `GET` | `/api/w/{workspace}/directory/preview` | - |  | `DirectoryPreview` | Who would be put away if the provider decided who is in, as the rules stand |
| `PUT` | `/api/w/{workspace}/directory/rules` | - | `NewDirectoryRule$Request` | `Done` | A rule is written by the admins, as an invite is |
| `DELETE` | `/api/w/{workspace}/directory/rules/{id}` | - |  | `Done` |  |
| `POST` | `/api/w/{workspace}/directory/tokens` | - |  | `SCIMTokenMade` |  |
| `DELETE` | `/api/w/{workspace}/directory/tokens/{id}` | - |  | `Done` |  |

## workspace: dms

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/api/w/{workspace}/dms` | `write` | `NewDM$Request` | `Channel` | a direct conversation is a channel of its people, found again by its address |

## workspace: emoji

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/api/w/{workspace}/emoji` | - | `EmojiForm$Request` | `CustomEmoji` | Who adds a picture to the workspace's own is the workspace's to say |
| `DELETE` | `/api/w/{workspace}/emoji/{name}` | - |  | `Done` | An admin removes any |

## workspace: events

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/events` | `read` |  | `StreamEvent` | The stream of a token's workspace. |

## workspace: export

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/export` | - |  | not JSON | A small workspace's export, written as it is read and never held |

## workspace: exports

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/exports` | - |  | `ExportList` |  |
| `POST` | `/api/w/{workspace}/exports` | - |  | `Transfer` | The export is made by the queue and waits a day for its owner to take it, once. |

## workspace: files

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/files` | `read` |  | `FileList` |  |

## workspace: groups

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/api/w/{workspace}/groups` | - | `GroupForm$Request` | `UserGroup` |  |
| `DELETE` | `/api/w/{workspace}/groups/{id}` | - |  | `Done` |  |
| `PUT` | `/api/w/{workspace}/groups/{id}` | - | `GroupForm$Request` | `UserGroup` |  |

## workspace: holds

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/holds` | - |  | `LegalHolds` | The holds of a workspace, standing first. |
| `POST` | `/api/w/{workspace}/holds` | - | `NewLegalHold$Request` | `LegalHold` |  |
| `DELETE` | `/api/w/{workspace}/holds/{id}` | - |  | `Done` | Released |

## workspace: inbox

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/inbox` | `read` |  | `FoundList` | Everything that names one person in a workspace, in one place |

## workspace: integrations

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/integrations` | - |  | `Integrations` |  |

## workspace: invites

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/invites` | - |  | `InviteList` |  |
| `POST` | `/api/w/{workspace}/invites` | - | `NewInvite$Request` | `Invite` | Who writes invites is the workspace's to say |
| `POST` | `/api/w/{workspace}/invites/{id}/revoke` | - |  | `Done` | taken back by its number, as the people page knows it |
| `DELETE` | `/api/w/{workspace}/invites/{token}` | - |  | `Done` | Taken back by its secret, as every invite was before it had a number. |
| `POST` | `/api/w/{workspace}/invites/bulk` | - | `NewInvites$Request` | `InvitesWritten` | Many people at once |

## workspace: keywords

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/keywords` | `read` |  | `Keywords` |  |
| `PUT` | `/api/w/{workspace}/keywords` | `write` | `Keywords$Request` | `Keywords` |  |

## workspace: members

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `DELETE` | `/api/w/{workspace}/members/{user}` | - |  | `Done` | leaving, or being shown the door |
| `POST` | `/api/w/{workspace}/members/{user}/claim` | - | `ClaimInvite$Request` | `Invite` |  |
| `POST` | `/api/w/{workspace}/members/{user}/deactivate` | - |  | `Done` | The lines are removeMember's |
| `POST` | `/api/w/{workspace}/members/{user}/reactivate` | - | `Comeback$Request` | `Done` | Back as they went |
| `PUT` | `/api/w/{workspace}/members/{user}/until` | - | `GuestUntil$Request` | `Done` | A guest's last day, set, moved or taken away by an admin. |
| `GET` | `/api/w/{workspace}/members/away` | `read` |  | `AwayList` | who is away, for the admins who bring them back |
| `POST` | `/api/w/{workspace}/members/role` | - | `RoleChange$Request` | `Membership` |  |

## workspace: notify-detail

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/notify-detail` | - |  | `NotifyDetail` |  |
| `PUT` | `/api/w/{workspace}/notify-detail` | - | `NotifyDetail$Request` | `NotifyDetail` |  |

## workspace: outgoing

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/api/w/{workspace}/outgoing` | - | `NewOutgoing$Request` | `Secret` |  |
| `DELETE` | `/api/w/{workspace}/outgoing/{id}` | - |  | `Done` |  |

## workspace: permissions

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/permissions` | - |  | `PermissionList` | read by the admins, who live by these |
| `PUT` | `/api/w/{workspace}/permissions` | - | `PermissionChange$Request` | `PermissionSetting` | One permission, moved to one level. |

## workspace: presence

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/api/w/{workspace}/presence` | `write` |  | `Presence` |  |

## workspace: read

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/api/w/{workspace}/read` | `write` |  | `ReadAllDone` | Every room of one workspace, read. |

## workspace: reminders

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/reminders` | `read` |  | `ReminderList` |  |
| `POST` | `/api/w/{workspace}/reminders` | `write` | `NewReminder$Request` | `Reminder` |  |
| `DELETE` | `/api/w/{workspace}/reminders/{id}` | `write` |  | `Done` |  |

## workspace: reports

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/reports` | - |  | `ReportList` | The reports of a workspace, for its admins and owners |
| `POST` | `/api/w/{workspace}/reports/{id}` | - | `ReportDecision$Request` | `Done` | Resolved or dismissed, by an admin or an owner, once. |
| `GET` | `/api/w/{workspace}/reports/mine` | - |  | `OwnReports` | What I reported, and what became of each. |

## workspace: retention

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/retention` | - |  | `Retention` |  |
| `PUT` | `/api/w/{workspace}/retention` | - | `Retention$Request` | `Retention` |  |
| `POST` | `/api/w/{workspace}/retention/preview` | - | `RetentionTrial$Request` | `RetentionPreview` |  |

## workspace: rooms

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/rooms/left` | `read` |  | `ChannelList` | The public rooms of a workspace this person reads and is not in |

## workspace: saved

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/saved` | `read` |  | `FoundList` |  |

## workspace: scheduled

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/scheduled` | `read` |  | `ScheduledList` |  |
| `DELETE` | `/api/w/{workspace}/scheduled/{id}` | `write` |  | `Done` |  |

## workspace: search

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/search` | `read` |  | `SearchResults` | the words somebody may find are the words they may read |

## workspace: sections

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/sections` | `read` |  | `SectionList` |  |
| `POST` | `/api/w/{workspace}/sections` | `write` | `NewSection$Request` | `SidebarSection` |  |
| `PUT` | `/api/w/{workspace}/sections` | `write` | `SectionOrder$Request` | `Done` |  |
| `DELETE` | `/api/w/{workspace}/sections/{id}` | `write` |  | `Done` | the section goes |
| `PATCH` | `/api/w/{workspace}/sections/{id}` | `write` | `SectionPatch$Request` | `Done` |  |

## workspace: security

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/security` | - |  | `SecurityEvents` | A workspace's own lines, for its owners |
| `GET` | `/api/w/{workspace}/security/export` | - |  | not JSON |  |

## workspace: sessions

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/sessions` | - |  | `SessionPolicyView` |  |
| `PUT` | `/api/w/{workspace}/sessions` | - | `SessionPolicy$Request` | `SessionPolicy` |  |

## workspace: statistics

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/statistics` | - |  | `Statistics` |  |
| `GET` | `/api/w/{workspace}/statistics/export` | - |  | not JSON |  |

## workspace: threads

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/threads` | `read` |  | `ThreadList` | The threads one person follows across a workspace, in the rooms they are in, those with something unread first, each with its last answers. |
| `POST` | `/api/w/{workspace}/threads/read` | `write` |  | `Done` | Every thread this person follows here is read to its end, and so is every answer that names them in one. |

## workspace: tokens

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/tokens` | - |  | `PersonalTokens` | Mine, or with ?all=1 and as an owner, everybody's. |
| `POST` | `/api/w/{workspace}/tokens` | - | `NewPersonalToken$Request` | `PersonalTokenMade` |  |
| `DELETE` | `/api/w/{workspace}/tokens/{id}` | - |  | `Done` | Withdrawn |

## workspace: usage

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/usage` | - |  | `Usage` |  |

## workspace: webhooks

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/api/w/{workspace}/webhooks` | - | `NewWebhook$Request` | `Secret` |  |
| `DELETE` | `/api/w/{workspace}/webhooks/{id}` | - |  | `Done` |  |

## workspaces

| | Route | Token | Takes | Gives | |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/workspaces` | - |  | `WorkspaceList` |  |
| `POST` | `/api/workspaces` | - | `NewWorkspace$Request` | `Workspace` |  |

## The stream of events

What `GET /api/w/{workspace}/events` writes, besides `ready`, `missed` and `closed`: each event's data is `{topic, data}`, and `data` is the shape below. The ones marked *asked* are sent only to a stream that names them in `?events=`.

| Topic | Event | Data | |
| --- | --- | --- | --- |
| `channel:{id}` | `message` | `Message` |  |
| `channel:{id}` | `message-deleted` | `MessageRef` |  |
| `channel:{id}` | `message-edited` | `Message` |  |
| `channel:{id}` | `message-reactions` | `ReactionUpdate` |  |
| `channel:{id}` | `thread` | `ThreadMark` |  |
| `channel:{id}` | `typing` | `Typing` | asked |
| `thread:{id}` | `message` | `Message` |  |
| `thread:{id}` | `message-deleted` | `MessageRef` |  |
| `thread:{id}` | `message-edited` | `Message` |  |
| `thread:{id}` | `message-reactions` | `ReactionUpdate` |  |
| `user:{id}` | `activity` | `Activity` |  |
| `user:{id}` | `changed` | `Changed` |  |
| `user:{id}` | `read` | `ReadMark` |  |
| `user:{id}` | `read-all` | `ReadAll` |  |
| `user:{id}` | `reminder` | `Rang` |  |
| `user:{id}` | `thread-activity` | `ThreadActivity` |  |
| `user:{id}` | `thread-read` | `ThreadRead` |  |
| `workspace:{id}` | `changed` | `Changed` |  |
| `workspace:{id}` | `presence` | `Presence` | asked |

## The shapes

What each name above holds: a field and its type, `?` where it may be left out. A `$Request` is a body as the server reads it, where every field may be left out or null.

- `AccountDeletion$Request`: `password?` string | null
- `Action`: `id` number, `actor` string, `action` string, `target` string, `at` string
- `ActionList`: `actions` Action[] | null, `hasMore` boolean
- `Activity`: `workspace` string, `channelId` number, `mention` boolean, `quiet` boolean
- `AdminAction`: `id` number, `admin` string, `action` string, `target` string, `createdAt` string
- `AdminActions`: `actions` AdminAction[] | null, `hasMore` boolean
- `AdminGrant$Request`: `admin?` boolean | null
- `AdminOverview`: `version` string, `people` number, `suspended` number, `workspaces` number, `messages` number, `files` number, `storageBytes` number, `signups` string, `mail` boolean, `rateLimits` boolean, `filesAtRest` RestReport, `requireTwoStep` string, `ssoSecondStep` string, `sso` string, `withoutTwoStep` number, `securityLogDays` number, `signin` string, `breakGlass` number, `sessionLifetimeMinutes` number, `sessionIdleMinutes` number, `stricterWorkspaces` number, `passwordMin` number, `commonRefused` number
- `AdminUser`: `id` number, `username` string, `displayName` string, `email` string, `emailVerified` boolean, `admin` boolean, `suspended` boolean, `createdAt` string, `workspaces` number, `messages` number, `twoStep` boolean, `bot` boolean
- `AdminUsers`: `users` AdminUser[] | null, `total` number
- `AdminWork`: `counts` WorkCount[] | null, `dead` DeadJob[] | null
- `AdminWorkspace`: `id` number, `slug` string, `name` string, `createdAt` string, `owners` string, `members` number, `messages` number, `storageBytes` number, `lastMessage` string | null
- `AdminWorkspaces`: `workspaces` AdminWorkspace[] | null, `total` number
- `Attachment`: `id` string, `channelId` number, `filename` string, `mime` string, `bytes` number, `url` string, `width` number, `height` number, `thumb` string, `tiny` string, `huge` boolean, `voiceMs` number, `wave` string
- `AttachmentForm$Request`: `file?` file | null, `voiceMs?` number | null, `wave?` string | null
- `AvatarForm$Request`: `file?` file | null
- `AwayList`: `people` AwayMember[] | null
- `AwayMember`: `id` number, `username` string, `displayName` string, `avatar` string, `role` "owner" | "admin" | "member" | "guest", `why` string, `since` string, `until` string | null, `by` string, `claimEmail` string
- `Bot`: `id` number, `name` string, `username` string, `lastUsed` string | null
- `Can`: `openPublicRoom` boolean, `openPrivateRoom` boolean, `invite` boolean, `callRoom` boolean, `pin` boolean, `addEmoji` boolean
- `Changed`: `workspace` string
- `Channel`: `id` number, `workspaceId` number, `slug` string, `name` string, `kind` string, `topic` string, `archived` boolean, `unread` number, `mentions` number, `muted` boolean, `peerId` number, `peerName` string, `peerAvatar` string, `group` boolean, `posting` string, `calling` string, `default` boolean, `left` boolean, `starred` boolean, `notify` string
- `ChannelDetail`: `channel` Channel, `members` Person[] | null, `canManage` boolean, `canCall` boolean, `canPin` boolean
- `ChannelInvite$Request`: `userId?` number | null
- `ChannelList`: `channels` Channel[] | null
- `ChannelPatch$Request`: `name?` string | null, `topic?` string | null, `archived?` boolean | null, `posting?` string | null, `kind?` string | null, `calling?` string | null, `default?` boolean | null
- `ClaimInvite$Request`: `email?` string | null
- `Comeback$Request`: `until?` string | null
- `CustomEmoji`: `name` string, `url` string, `by` number
- `DeadJob`: `id` number, `kind` string, `key` string, `attempts` number, `lastError` string, `createdAt` string, `diedAt` string
- `DigestChoice`: `on` boolean
- `DigestChoice$Request`: `on?` boolean | null
- `DirectoryDecides$Request`: `decides?` boolean | null
- `DirectoryPreview`: `leaving` string[] | null, `count` number
- `DirectoryRoom`: `id` number, `name` string, `kind` string
- `DirectoryRule`: `id` number, `group` string, `role` string, `rooms` DirectoryRoom[] | null
- `DirectoryView`: `provider` boolean, `providerName` string, `groupsClaim` string, `recheckHours` number, `decides` boolean, `rules` DirectoryRule[] | null, `scim` boolean, `scimUrl` string, `tokens` SCIMToken[] | null, `people` number, `groups` number
- `Done`: `ok` boolean
- `Draft`: `channelId` number, `thread` number, `body` string, `updatedAt` string | null
- `DraftChanged`: `workspace` string, `channelId` number, `thread` number, `body` string, `updatedAt` string | null, `tab` string
- `DraftSave$Request`: `thread?` number | null, `body?` string | null, `tab?` string | null
- `DraftsSetting`: `local` boolean
- `DraftsSetting$Request`: `local?` boolean | null
- `EditHistory`: `edits` PastBody[] | null
- `EmailChange$Request`: `email?` string | null, `password?` string | null
- `EmojiForm$Request`: `name?` string | null, `file?` file | null
- `ExportList`: `exports` Transfer[] | null
- `Face`: `userId` number, `displayName` string, `avatar` string
- `FileEntry`: `file` Attachment, `messageId` number, `by` string, `at` string, `channelName` string, `channelKind` string, `snippet` string
- `FileList`: `files` FileEntry[] | null, `hasMore` boolean
- `FollowToggle`: `following` boolean
- `FollowToggle$Request`: `following?` boolean | null
- `ForgotPassword$Request`: `email?` string | null
- `ForwardTo$Request`: `channelId?` number | null, `body?` string | null
- `Forwarded`: `author` string, `body` string, `room` string
- `Found`: `message` Message, `channelName` string, `channelKind` string
- `FoundList`: `items` Found[] | null
- `Gif`: `id` string, `title` string, `preview` string, `full` string, `width` number, `height` number
- `GifResults`: `enabled` boolean, `gifs` Gif[] | null
- `GroupForm$Request`: `handle?` string | null, `name?` string | null, `userIds?` number[] | null
- `GuestUntil$Request`: `until?` string | null
- `HookDone`: `ok` boolean, `id` number
- `HookPost$Request`: `text?` string | null, `body?` string | null, `thread?` number | null, `alsoInRoom?` boolean | null
- `ImportList`: `may` boolean, `why` string, `maxBytes` number, `chunk` number, `imports` Transfer[] | null
- `Instance`: `version` string, `publicUrl` string, `signups` string, `workspaceCreation` string, `empty` boolean, `mail` boolean, `hosted` boolean, `operatorName` string, `operatorEmail` string, `operatorCountry` string, `maxUploadMb` number, `maxStorageMb` number, `maxWorkspaces` number, `maxMembers` number, `gifs` boolean, `sso` string, `ssoGroups` boolean, `scim` boolean, `signupDomains` string[] | null, `requireTwoStep` string, `ssoSecondStep` string, `signin` string, `passwordMin` number, `passkeys` boolean, `voice` boolean, `voiceMax` number, `voiceRelay` boolean, `voiceStun` boolean, `voiceMessages` boolean, `voiceMessageSeconds` number, `draftDays` number, `statsMinCount` number, `reports` boolean, `reportContact` string, `personalTokens` boolean, `retentionDefaultDays` number, `accessibilityStatus` string, `accessibilityNotes` string, `filesSealed` boolean
- `Integrations`: `bots` Bot[] | null, `webhooks` Webhook[] | null, `outgoing` Outgoing[] | null, `outgoingTo` string
- `Invite`: `id` number, `token` string, `role` "owner" | "admin" | "member" | "guest", `expiresAt` string, `createdBy` string, `email` string, `sent` boolean, `maxUses` number, `uses` number, `until` string | null, `rooms` string[] | null, `usedBy` InviteUse[] | null
- `InviteInfo`: `workspace` string, `slug` string, `role` "owner" | "admin" | "member" | "guest", `invitedBy` string, `until` string | null
- `InviteList`: `invites` Invite[] | null
- `InviteUse`: `name` string, `at` string
- `InvitesWritten`: `invites` Invite[] | null
- `Keywords`: `words` string[] | null
- `Keywords$Request`: `words?` string[] | null
- `LanguageChoice`: `language` string, `browser` string
- `LanguageChoice$Request`: `language?` string | null, `browser?` string | null
- `LegalHold`: `id` number, `kind` string, `channelId` number, `userId` number, `name` string, `reason` string, `setBy` string, `setAt` string, `releasedAt` string | null, `releasedBy` string, `kept` number
- `LegalHolds`: `holds` LegalHold[] | null
- `Me`: `userId` number, `username` string, `displayName` string, `sid?` string, `lang?` string, `script?` boolean, `personal?` boolean, `sso?` boolean
- `Membership`: `workspaceId` number, `userId` number, `role` "owner" | "admin" | "member" | "guest"
- `Message`: `id` number, `channelId` number, `userId` number, `username` string, `displayName` string, `avatar` string, `body` string, `createdAt` string, `editedAt` string | null, `pinned` boolean, `replyTo` Quote | null, `threadRoot` number, `alsoInRoom` boolean, `deleted` boolean, `answers` number, `lastAnswerAt` string | null, `faces` Face[] | null, `attachments` Attachment[] | null, `reactions` Reaction[] | null, `forward` Forwarded | null, `poll` Poll | null, `previews` Preview[] | null, `callRefused` boolean, `voice` VoiceNote | null
- `MessageEdit$Request`: `body?` string | null
- `MessageList`: `messages` Message[] | null, `hasMore` boolean, `hasNewer` boolean, `saved` number[] | null, `unread` ThreadUnread[] | null
- `MessageRef`: `id` number
- `MuteToggle$Request`: `muted?` boolean | null
- `NewBot$Request`: `name?` string | null
- `NewChannel$Request`: `slug?` string | null, `name?` string | null, `kind?` string | null, `topic?` string | null
- `NewDM$Request`: `userId?` number | null, `userIds?` number[] | null
- `NewDirectoryRule$Request`: `group?` string | null, `role?` string | null, `rooms?` number[] | null
- `NewImport$Request`: `source?` string | null, `address?` string | null, `name?` string | null, `size?` number | null
- `NewInvite$Request`: `role?` "owner" | "admin" | "member" | "guest" | null, `email?` string | null, `maxUses?` number | null, `days?` number | null, `until?` string | null, `rooms?` number[] | null
- `NewInvites$Request`: `emails?` string[] | null, `role?` "owner" | "admin" | "member" | "guest" | null, `until?` string | null, `rooms?` number[] | null
- `NewLegalHold$Request`: `kind?` string | null, `channelId?` number | null, `userId?` number | null, `reason?` string | null
- `NewMessage$Request`: `body?` string | null, `attachments?` string[] | null, `key?` string | null, `replyTo?` number | null, `alsoInRoom?` boolean | null, `draft?` number | null
- `NewOutgoing$Request`: `name?` string | null, `channelId?` number | null, `url?` string | null, `trigger?` string | null
- `NewPassword$Request`: `password?` string | null
- `NewPersonalToken$Request`: `name?` string | null, `scopes?` string[] | null, `days?` number | null
- `NewPoll$Request`: `question?` string | null, `options?` string[] | null, `multiple?` boolean | null
- `NewReminder$Request`: `note?` string | null, `remindAt?` string | null, `messageId?` number | null, `channelId?` number | null
- `NewReport$Request`: `category?` string | null, `reason?` string | null
- `NewScheduled$Request`: `body?` string | null, `sendAt?` string | null
- `NewSection$Request`: `name?` string | null
- `NewWebhook$Request`: `name?` string | null, `channelId?` number | null
- `NewWorkspace$Request`: `slug?` string | null, `name?` string | null
- `NotificationChoice`: `email` boolean
- `NotificationChoice$Request`: `email?` boolean | null
- `NotifyDetail`: `detail` string, `most` string
- `NotifyDetail$Request`: `detail?` string | null, `most?` string | null
- `NotifyLevel`: `level` string
- `NotifyLevel$Request`: `level?` string | null
- `Outgoing`: `id` number, `name` string, `channelId` number, `channelName` string, `url` string, `trigger` string, `lastStatus` number, `lastAt` string | null, `stopped` boolean
- `OwnReport`: `id` number, `at` string, `category` string, `reason` string, `status` string, `removed` boolean, `handledAt` string | null, `note` string
- `OwnReports`: `reports` OwnReport[] | null
- `PasskeyAdded`: `passkey` PasskeyEntry, `codes` string[] | null
- `PasskeyBegin$Request`: `password?` string | null
- `PasskeyCredential$Request`: `id?` string | null, `clientDataJSON?` string | null, `authenticatorData?` string | null, `signature?` string | null, `userHandle?` string | null, `publicKey?` string | null, `algorithm?` number | null, `transports?` string[] | null
- `PasskeyEntry`: `id` number, `name` string, `createdAt` string, `lastUsed` string | null, `synced` boolean
- `PasskeyList`: `passkeys` PasskeyEntry[] | null, `password` boolean, `on` boolean
- `PasskeyMade$Request`: `name?` string | null, `credential?` PasskeyCredential$Request | null
- `PasskeyName$Request`: `name?` string | null
- `PasskeyOptions`: `challenge` string, `rpId` string, `userId?` string, `userName?` string, `userDisplayName?` string, `credentials` PasskeyRef[] | null, `userVerification` string, `algorithms?` number[] | null, `timeoutMs` number
- `PasskeyRef`: `id` string, `transports` string[] | null
- `PasskeyRemove$Request`: `password?` string | null
- `PasskeySignIn$Request`: `credential?` PasskeyCredential$Request | null
- `PasswordChange$Request`: `current?` string | null, `next?` string | null
- `PastBody`: `body` string, `replacedAt` string
- `PermissionChange$Request`: `permission?` string | null, `level?` string | null
- `PermissionList`: `permissions` PermissionSetting[] | null
- `PermissionSetting`: `permission` string, `level` string, `default` string
- `Person`: `id` number, `username` string, `displayName` string, `role` "owner" | "admin" | "member" | "guest", `avatar` string, `statusEmoji` string, `statusText` string, `bio` string, `timezone` string, `bot` boolean, `until` string | null
- `PersonalToken`: `id` number, `name` string, `scopes` string[] | null, `userId` number, `username` string, `createdAt` string, `expiresAt` string, `lastUsed` string | null, `expired` boolean
- `PersonalTokenMade`: `token` PersonalToken, `secret` string
- `PersonalTokens`: `tokens` PersonalToken[] | null, `on` boolean, `maxDays` number
- `PinToggle$Request`: `pinned?` boolean | null
- `Poll`: `multiple` boolean, `closed` boolean, `options` PollOption[] | null
- `PollOption`: `id` number, `label` string, `userIds` number[] | null
- `Presence`: `online` number[] | null, `away` number[] | null
- `Preview`: `url` string, `title` string, `description` string, `site` string
- `Profile`: `userId` number, `username` string, `email` string, `displayName` string, `avatar` string, `statusEmoji` string, `statusText` string, `bio` string, `emailVerified` boolean, `instanceAdmin` boolean, `notifyEmail` boolean, `statusUntil` string | null, `quiet` Quiet, `twoStep` boolean, `passkeys` number, `mustTwoStep` boolean, `digest` boolean, `language` string, `draftsLocal` boolean, `notifyDetail` string, `notifyDetailMax` string
- `ProfilePatch$Request`: `displayName?` string | null, `statusEmoji?` string | null, `statusText?` string | null, `bio?` string | null, `statusUntil?` string | null
- `PushGone$Request`: `endpoint?` string | null
- `PushKey`: `key` string
- `PushSubscription$Request`: `endpoint?` string | null, `keys?` { p256dh: string | null, auth: string | null } | null
- `Quiet`: `timezone` string, `from` string, `to` string, `until` string | null
- `Quiet$Request`: `timezone?` string | null, `from?` string | null, `to?` string | null, `until?` string | null
- `Quote`: `id` number, `displayName` string, `body` string
- `Rang`: `workspace` string, `id` number, `note` string
- `Reaction`: `emoji` string, `userIds` number[] | null
- `ReactionToggle$Request`: `emoji?` string | null
- `ReactionUpdate`: `id` number, `reactions` Reaction[] | null
- `ReadAll`: `workspace` string
- `ReadAllDone`: `rooms` number
- `ReadMark`: `channelId` number
- `Received`: `bytes` number
- `RecoveryCodes`: `codes` string[] | null
- `Reminder`: `id` number, `note` string, `remindAt` string, `rang` boolean, `messageId` number, `channelId` number, `excerpt` string
- `ReminderList`: `items` Reminder[] | null
- `Report`: `id` number, `at` string, `reporter` string, `category` string, `reason` string, `author` string, `body` string, `files` string, `saidAt` string, `room` string, `roomKind` string, `channelId` number, `messageId` number, `readable` boolean, `context` ReportLine[] | null, `gone` boolean, `status` string, `removed` boolean, `handledBy` string, `handledAt` string | null, `note` string
- `ReportDecision$Request`: `status?` string | null, `remove?` boolean | null, `note?` string | null
- `ReportLine`: `id` number, `author` string, `body` string, `at` string, `reported` boolean
- `ReportList`: `reports` Report[] | null, `hasMore` boolean, `open` number
- `ResetInfo`: `username` string, `displayName` string
- `ResetLink`: `path` string, `expiresAt` string
- `RestReport`: `sealing` boolean, `keyId` string, `done` string[] | null, `pending` string[] | null, `sealed` number, `resealed` number, `unreadable` number
- `Retention`: `days` number, `dmDays` number | null, `fileDays` number | null, `voiceDays` number | null, `rooms` RoomRetention[] | null
- `Retention$Request`: `days?` number | null, `dmDays?` number | null, `fileDays?` number | null, `voiceDays?` number | null, `rooms?` RoomRetention$Request[] | null
- `RetentionPreview`: `roomMessages` number, `dmMessages` number, `files` number, `voiceMessages` number, `pinned` number, `held` number, `oldest` string | null
- `RetentionTrial$Request`: `days?` number | null, `dmDays?` number | null, `fileDays?` number | null, `voiceDays?` number | null, `rooms?` RoomRetention$Request[] | null, `channelId?` number | null, `roomDays?` number | null
- `RoleChange$Request`: `username?` string | null, `role?` "owner" | "admin" | "member" | "guest" | null
- `RoomCommand`: `command` string, `bot` string
- `RoomCommands`: `commands` RoomCommand[] | null
- `RoomPlacement`: `section` number, `before` number
- `RoomPlacement$Request`: `section?` number | null, `before?` number | null
- `RoomRetention`: `channelId` number, `name` string, `days` number
- `RoomRetention$Request`: `channelId?` number | null, `name?` string | null, `days?` number | null
- `RoomRetentionChange`: `days` number | null
- `RoomRetentionChange$Request`: `days?` number | null
- `SCIMToken`: `id` number, `createdAt` string, `createdBy` string, `lastUsed` string | null
- `SCIMTokenMade`: `token` SCIMToken, `secret` string, `url` string
- `SSOSecondStep$Request`: `code?` string | null, `passkey?` PasskeyCredential$Request | null
- `SSOSignedIn`: `next` string
- `SaveToggle`: `saved` boolean
- `SaveToggle$Request`: `saved?` boolean | null
- `Scheduled`: `id` number, `channelId` number, `channelName` string, `channelKind` string, `body` string, `sendAt` string, `failed` string
- `ScheduledList`: `items` Scheduled[] | null
- `SearchHit`: `message` Message, `channelName` string, `channelKind` string
- `SearchResults`: `hits` SearchHit[] | null, `hasMore` boolean, `sort` string, `next` string, `terms` string[] | null, `people` Person[] | null, `files` FileEntry[] | null
- `Secret`: `id` number, `name` string, `secret` string, `url` string
- `SectionList`: `sections` SidebarSection[] | null
- `SectionOrder$Request`: `order?` number[] | null
- `SectionPatch$Request`: `name?` string | null, `collapsed?` boolean | null
- `SecurityEvent`: `id` number, `at` string, `kind` string, `outcome` string, `reason` string, `actor` string, `subject` string, `workspace` string, `target` string, `network` string, `agent` string, `byOther` boolean
- `SecurityEvents`: `events` SecurityEvent[] | null, `hasMore` boolean
- `SessionEntry`: `id` string, `current` boolean, `createdAt` string, `lastSeen` string, `userAgent` string, `ip` string
- `SessionList`: `sessions` SessionEntry[] | null
- `SessionPolicy`: `lifetimeMinutes` number, `idleMinutes` number
- `SessionPolicy$Request`: `lifetimeMinutes?` number | null, `idleMinutes?` number | null
- `SessionPolicyView`: `lifetimeMinutes` number, `idleMinutes` number, `serverLifetimeMinutes` number, `serverIdleMinutes` number
- `Setting`: `key` string, `group` string, `kind` string, `choices` string[] | null, `min` number, `max` number, `unit` string, `value` string, `env` string, `decided` boolean, `by` string, `at` string | null
- `SettingChange$Request`: `value?` string | null
- `SettingList`: `settings` Setting[] | null
- `SidebarSection`: `id` number, `name` string, `collapsed` boolean, `rooms` number[] | null
- `SignUp$Request`: `username?` string | null, `password?` string | null, `email?` string | null, `displayName?` string | null, `invite?` string | null, `language?` string | null, `chosen?` string | null
- `Skip`: `code` string, `count` number
- `StarToggle`: `starred` boolean
- `StarToggle$Request`: `starred?` boolean | null
- `Statistics`: `from` string, `to` string, `by` string, `minCount` number, `points` StatsPoint[] | null, `rooms` StatsRoom[] | null, `totals` StatsTotals
- `Stats`: `workspaces` number, `channels` number, `messages` number, `people` number
- `StatsPoint`: `starts` string, `messages` number | null, `active` number | null, `files` number | null, `fileBytes` number | null, `voiceMessages` number | null, `calls` number | null, `members` number, `joined` number, `storageBytes` number
- `StatsRoom`: `id` number, `name` string, `kind` string, `messages` number | null, `files` number | null
- `StatsTotals`: `messages` number | null, `files` number | null, `fileBytes` number | null, `voiceMessages` number | null, `calls` number | null
- `Suspension$Request`: `suspended?` boolean | null
- `Thread`: `root` Message, `answers` Message[] | null, `hasMore` boolean, `hasNewer` boolean, `following` boolean, `unread` number, `firstUnread` number, `saved` number[] | null
- `ThreadActivity`: `workspace` string, `channelId` number, `rootId` number, `mention` boolean, `quiet` boolean
- `ThreadCounts`: `unread` number, `mentions` number
- `ThreadEntry`: `root` Message, `last` Message[] | null, `unread` number, `channelName` string, `channelKind` string
- `ThreadList`: `threads` ThreadEntry[] | null
- `ThreadMark`: `rootId` number, `answers` number, `lastAnswerAt` string | null, `faces` Face[] | null
- `ThreadRead`: `workspace` string, `rootId` number
- `ThreadUnread`: `rootId` number, `unread` number
- `Transfer`: `id` string, `kind` string, `state` string, `address` string, `name` string, `size` number, `bytes` number, `progress` TransferProgress, `report` TransferReport | null, `error` string, `downloaded` boolean, `createdAt` string, `expiresAt` string
- `TransferProgress`: `rooms` number, `roomsDone` number, `messages` number, `files` number
- `TransferReport`: `workspace` string, `rooms` number, `messages` number, `files` number, `people` number, `matched` number, `placeholders` number, `skipped` Skip[] | null
- `TwoStepBegin`: `secret` string, `uri` string
- `TwoStepCode$Request`: `code?` string | null
- `TwoStepOff$Request`: `password?` string | null
- `Typing`: `userId` number, `displayName` string
- `Usage`: `storageBytes` number, `storageMax` number, `members` number, `maxMembers` number, `rooms` number, `messages` number, `files` number
- `UserGroup`: `id` number, `handle` string, `name` string, `userIds` number[] | null
- `VoiceCandidate`: `candidate` string, `sdpMid` string, `sdpMLineIndex` number | null, `usernameFragment` string
- `VoiceCandidate$Request`: `candidate?` string | null, `sdpMid?` string | null, `sdpMLineIndex?` number | null, `usernameFragment?` string | null
- `VoiceDeclined`: `channelId` number, `userId` number
- `VoiceIce`: `ice` VoiceIceServer[] | null
- `VoiceIceServer`: `urls` string[] | null, `username?` string, `credential?` string
- `VoiceLeft`: `channelId` number, `peer` string, `reason` string
- `VoiceNote`: `sessionId` number, `startedAt` string, `endedAt` string | null, `seconds` number, `peak` number
- `VoicePeer$Request`: `peer?` string | null
- `VoicePerson`: `userId` number, `sitting` number, `muted` boolean, `camera` boolean, `screen` boolean
- `VoiceRing`: `workspace` string, `channelId` number, `from` number, `fromName` string, `ringing` boolean
- `VoiceSeat`: `peer` string, `state` VoiceState, `ice` VoiceIceServer[] | null, `relay` boolean, `beat` number
- `VoiceShow$Request`: `peer?` string | null, `muted?` boolean | null, `camera?` boolean | null, `screen?` boolean | null
- `VoiceSignal`: `kind` string, `sdp` string, `main` string, `screen` string, `candidate` VoiceCandidate | null
- `VoiceSignal$Request`: `kind?` string | null, `sdp?` string | null, `main?` string | null, `screen?` string | null, `candidate?` VoiceCandidate$Request | null
- `VoiceSignalled`: `channelId` number, `from` number, `sitting` number, `signals` VoiceSignal[] | null
- `VoiceSignals$Request`: `peer?` string | null, `to?` number | null, `signals?` VoiceSignal$Request[] | null
- `VoiceState`: `channelId` number, `on` boolean, `sessionId` number, `startedBy` number, `startedAt` string | null, `people` VoicePerson[] | null, `max` number, `rev` number
- `Vote$Request`: `optionId?` number | null, `on?` boolean | null
- `Waiting`: `count` number, `latest?` WaitingNote | null
- `WaitingNote`: `title` string, `url` string, `at` string
- `Webhook`: `id` number, `name` string, `channelId` number, `channelName` string, `lastUsed` string | null
- `WorkCount`: `kind` string, `state` string, `n` number
- `Workspace`: `id` number, `slug` string, `name` string, `role` "owner" | "admin" | "member" | "guest"
- `WorkspaceDeletion$Request`: `confirm?` string | null
- `WorkspaceList`: `workspaces` Workspace[] | null, `canCreate` boolean, `why` string
- `WorkspacePatch$Request`: `name?` string | null
- `WorkspaceView`: `workspace` Workspace, `channels` Channel[] | null, `members` Person[] | null, `online` number[] | null, `away` number[] | null, `notifyDetail` string, `groups` UserGroup[] | null, `maxUploadMb` number, `emoji` CustomEmoji[] | null, `can` Can, `namedElsewhere` number, `voice` boolean, `voiceMax` number, `voiceRelay` boolean, `voiceMessages` boolean, `voiceMessageSeconds` number, `fileSearch` boolean, `threads` ThreadCounts, `deactivated` number[] | null, `sections` SidebarSection[] | null, `draftsLocal` boolean, `reports` boolean, `reportsOpen` number, `reportContact` string, `personalTokens` boolean
- `ErrorBody`: `error` string, `field?` string
- `StreamEvent`: `topic` string, `data` anything
