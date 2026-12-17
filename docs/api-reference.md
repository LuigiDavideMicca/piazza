# The api, route by route

<!-- written by `bun scripts/openapi.ts` from the code: do not edit by hand -->

Every route of piazza's api, what it takes, what it gives back, and whether a token reaches it. The same as an OpenAPI 3.1 document is [`api/openapi.json`](../api/openapi.json), and every instance serves it at `/api/openapi.json`. Who a token is and what it may do is in [Bots and webhooks](integrations.md).

**Signed in**: `yes` is a route for a person signed in, `no` one anybody may call, `SCIM` one only the directory's SCIM token opens. **Token**: `read` or `write` is the scope a token needs; `-` is a route no token reaches. **Query**: the parameters it reads after `?`. **Answers**: each status it answers with when it does what was asked, and what it gives back with it. The names under *Takes* and *Answers* are the shapes in `components.schemas` of the document.

## admin

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/admin/actions` | yes | - | `before` |  | `200` `AdminActions` | What was done from this page, newest first. |
| `POST` | `/api/admin/confirm` | yes | - |  | `AdminConfirm$Request` | `200` `AdminConfirmed` |  |
| `GET` | `/api/admin/jobs` | yes | - |  |  | `200` `AdminWork` | The work waiting, running, done and given up, by kind, and what gave up with the reason. |
| `DELETE` | `/api/admin/jobs/{id}` | yes | - |  |  | `200` `Done` |  |
| `POST` | `/api/admin/jobs/{id}/retry` | yes | - |  |  | `200` `Done` | a dead job is given all its attempts again, from now |
| `GET` | `/api/admin/overview` | yes | - |  |  | `200` `AdminOverview` |  |
| `GET` | `/api/admin/security` | yes | - | `before` `kind` |  | `200` `SecurityEvents` | Everything, for the people who run the instance. |
| `GET` | `/api/admin/security/export` | yes | - | `format` `kind` |  | `200` not JSON |  |
| `GET` | `/api/admin/settings` | yes | - |  |  | `200` `SettingList` |  |
| `DELETE` | `/api/admin/settings/{key}` | yes | - |  |  | `200` `Setting` | Back to what .env says. |
| `PUT` | `/api/admin/settings/{key}` | yes | - |  | `SettingChange$Request` | `200` `Setting` | One setting decided from the page. |
| `GET` | `/api/admin/statistics` | yes | - | `by` `from` `to` |  | `200` `Statistics` |  |
| `GET` | `/api/admin/statistics/export` | yes | - | `by` `from` `table` `to` |  | `200` not JSON |  |
| `GET` | `/api/admin/users` | yes | - | `before` `q` |  | `200` `AdminUsers` |  |
| `DELETE` | `/api/admin/users/{user}` | yes | - |  |  | `200` `Done` |  |
| `POST` | `/api/admin/users/{user}/admin` | yes | - |  | `AdminGrant$Request` | `200` `Done` |  |
| `POST` | `/api/admin/users/{user}/reset-link` | yes | - |  |  | `201` `ResetLink` | How somebody gets back in on a server that sends no mail |
| `POST` | `/api/admin/users/{user}/suspend` | yes | - |  | `Suspension$Request` | `200` `Done` | a suspended account signs in nowhere |
| `POST` | `/api/admin/users/{user}/two-step-off` | yes | - |  |  | `200` `Done` | For whoever lost the phone and the codes with it |
| `GET` | `/api/admin/workspaces` | yes | - | `before` `q` |  | `200` `AdminWorkspaces` |  |
| `DELETE` | `/api/admin/workspaces/{id}` | yes | - |  |  | `200` `Done` |  |

## attachments

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `DELETE` | `/api/attachments/{id}` | yes | `write` |  |  | `200` `Done` | taking a file back before it is sent |
| `GET` | `/api/attachments/{id}` | yes | `read` | `preview` |  | `200` not JSON | Served by go, not by public/ |
| `GET` | `/api/attachments/{id}/thumb/{size}` | yes | `read` |  |  | `200` not JSON | the small copy, to whoever may have the picture |

## avatars

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/avatars/{key}` | yes | - |  |  | `200` not JSON | a face is shown to whoever is signed in |

## demo

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/demo` | no | - |  | `DemoEntry$Request` | `200` `DemoEntered`, `201` `DemoEntered` | Somebody walks in |

## emoji

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/emoji/{key}` | yes | - |  |  | `200` not JSON | to whoever is in the workspace it belongs to, and to nobody else |

## gifs

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/gifs` | yes | - | `q` |  | `200` `GifResults` |  |
| `GET` | `/api/gifs/{id}/{size}` | yes | - |  |  | `200` not JSON |  |

## hooks

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/hooks/{token}` | no | - |  | `HookPost$Request` | `200` `HookDone`, `201` `HookDone` | Anybody who holds the address writes in its room, as its bot |
| `POST` | `/api/hooks/{token}/slack` | no | - |  | `HookPost$Request` | `200` `HookDone`, `201` `HookDone` | The same address with /slack after it reads everything posted to it as Slack's format. |

## imports

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/imports` | yes | - |  |  | `200` `ImportList` |  |
| `POST` | `/api/imports` | yes | - |  | `NewImport$Request` | `201` `Transfer` |  |
| `PUT` | `/api/imports/{id}` | yes | - | `at` |  | `200` `Received` | One piece of the archive, its bytes the body, at the offset it says |
| `POST` | `/api/imports/{id}/start` | yes | - |  |  | `200` `Transfer` | The archive has arrived whole |

## instance

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/instance` | no | - |  |  | `200` `Instance` |  |

## invites

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/invites/{token}` | no | - |  |  | `200` `InviteInfo` |  |
| `POST` | `/api/invites/{token}/accept` | yes | - |  |  | `200` `Workspace` |  |

## language

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/language` | no | - | `to` |  | `303` | A plain link, so that it works where no script runs |

## login

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/login` | no | - |  |  | `200` not JSON | The password is borgo's to check - its limit, its hash slot, its events. |
| `POST` | `/api/login/ldap` | no | - |  | `LDAPSignIn$Request` | `200` `LDAPSignedIn` | A sign-in with the name and password of the directory. |
| `POST` | `/api/login/passkey` | no | - |  | `PasskeySignIn$Request` | `200` `Me` | The answer of a passkey at the door |
| `POST` | `/api/login/passkey/begin` | no | - |  |  | `200` `PasskeyOptions` | For a sign-in by passkey alone |

## logout

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/logout` | no | - |  |  | `204` | borgo's own, with a line in the security log for whoever was signed in. |

## me

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/me` | yes | `read` |  |  | `200` `Me` |  |

## openapi.json

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/openapi.json` | no | `read` |  |  | `200` not JSON | Open to anybody, as the source it is written from is |

## password

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/password/forgot` | no | - |  | `ForgotPassword$Request` | `200` `Done` | Always the same answer, whether or not the address has an account |
| `GET` | `/api/password/reset/{token}` | no | - |  |  | `200` `ResetInfo` |  |
| `POST` | `/api/password/reset/{token}` | no | - |  | `NewPassword$Request` | `200` `Done` |  |

## profile

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/profile` | yes | - |  |  | `200` `Profile` |  |
| `PATCH` | `/api/profile` | yes | - |  | `ProfilePatch$Request` | `200` `Profile` |  |
| `GET` | `/api/profile/activity` | yes | - | `before` `kind` |  | `200` `SecurityEvents` | A person's own |
| `DELETE` | `/api/profile/avatar` | yes | - |  |  | `200` `Profile` |  |
| `POST` | `/api/profile/avatar` | yes | - |  | `AvatarForm$Request` | `200` `Profile` |  |
| `POST` | `/api/profile/delete` | yes | - |  | `AccountDeletion$Request` | `200` `Done` |  |
| `PUT` | `/api/profile/digest` | yes | - |  | `DigestChoice$Request` | `200` `DigestChoice` |  |
| `PUT` | `/api/profile/drafts` | yes | - |  | `DraftsSetting$Request` | `200` `DraftsSetting` | Kept on the device or on the server too. |
| `POST` | `/api/profile/email` | yes | - |  | `EmailChange$Request` | `200` `Profile` | the password is asked again |
| `GET` | `/api/profile/export` | yes | - |  |  | `200` not JSON | everything the server holds that this person wrote or set, as one file |
| `PUT` | `/api/profile/language` | yes | - |  | `LanguageChoice$Request` | `200` `LanguageChoice` |  |
| `PUT` | `/api/profile/look` | yes | - |  | `Look$Request` | `200` `Look` |  |
| `PUT` | `/api/profile/notifications` | yes | - |  | `NotificationChoice$Request` | `200` `NotificationChoice` |  |
| `PUT` | `/api/profile/notify-detail` | yes | - |  | `NotifyDetail$Request` | `200` `NotifyDetail` |  |
| `GET` | `/api/profile/passkeys` | yes | - |  |  | `200` `PasskeyList` |  |
| `POST` | `/api/profile/passkeys` | yes | - |  | `PasskeyMade$Request` | `201` `PasskeyAdded` | The second half |
| `PATCH` | `/api/profile/passkeys/{id}` | yes | - |  | `PasskeyName$Request` | `200` `Done` |  |
| `POST` | `/api/profile/passkeys/{id}/remove` | yes | - |  | `PasskeyRemove$Request` | `200` `Done` | Taking a passkey away takes the password, as turning the app's code off does. |
| `POST` | `/api/profile/passkeys/begin` | yes | - |  | `PasskeyBegin$Request` | `200` `PasskeyOptions` | The first half of making a passkey |
| `POST` | `/api/profile/password` | yes | - |  | `PasswordChange$Request` | `200` `Done` |  |
| `PUT` | `/api/profile/quiet` | yes | - |  | `Quiet$Request` | `200` `Quiet` |  |
| `GET` | `/api/profile/sessions` | yes | - |  |  | `200` `SessionList` |  |
| `DELETE` | `/api/profile/sessions/{id}` | yes | - |  |  | `200` `Done` |  |
| `POST` | `/api/profile/sessions/revoke` | yes | - |  |  | `200` `Done` |  |
| `POST` | `/api/profile/two-step/begin` | yes | - |  | `TwoStepStart$Request` | `200` `TwoStepBegin` |  |
| `POST` | `/api/profile/two-step/confirm` | yes | - |  | `TwoStepCode$Request` | `200` `RecoveryCodes` |  |
| `POST` | `/api/profile/two-step/off` | yes | - |  | `TwoStepOff$Request` | `200` `Done` |  |
| `POST` | `/api/profile/verify` | yes | - |  |  | `200` `Done` | a letter with a new confirmation link, for whoever lost the first |

## push

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/push/key` | yes | - |  |  | `200` `PushKey` |  |
| `DELETE` | `/api/push/subscriptions` | yes | - |  | `PushGone$Request` | `200` `Done` |  |
| `POST` | `/api/push/subscriptions` | yes | - |  | `PushSubscription$Request` | `201` `Done` |  |

## read

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/read` | yes | - |  |  | `200` `ReadAllDone` | Every room of every workspace this person is in, read. |

## saml

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/saml/acs` | no | - |  |  | `303` | samlACS takes the provider's answer. |
| `GET` | `/api/saml/finish` | no | - | `t` |  | `303` |  |
| `GET` | `/api/saml/metadata` | no | - |  |  | `200` not JSON |  |
| `GET` | `/api/saml/start` | no | - | `next` |  | `303` |  |

## scim

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/scim/v2/Groups` | SCIM | - | `count` `excludedAttributes` `filter` `startIndex` |  | `200` not JSON |  |
| `POST` | `/api/scim/v2/Groups` | SCIM | - |  |  | `201` not JSON |  |
| `DELETE` | `/api/scim/v2/Groups/{id}` | SCIM | - |  |  | `204` | A group deleted is the workspace's group gone with it. |
| `GET` | `/api/scim/v2/Groups/{id}` | SCIM | - | `excludedAttributes` |  | `200` not JSON |  |
| `PATCH` | `/api/scim/v2/Groups/{id}` | SCIM | - |  |  | `200` not JSON |  |
| `PUT` | `/api/scim/v2/Groups/{id}` | SCIM | - |  |  | `200` not JSON |  |
| `GET` | `/api/scim/v2/ResourceTypes` | SCIM | - |  |  | `200` not JSON |  |
| `GET` | `/api/scim/v2/Schemas` | SCIM | - |  |  | `200` not JSON |  |
| `GET` | `/api/scim/v2/ServiceProviderConfig` | SCIM | - |  |  | `200` not JSON | GET /ServiceProviderConfig |
| `GET` | `/api/scim/v2/Users` | SCIM | - | `count` `filter` `startIndex` |  | `200` not JSON |  |
| `POST` | `/api/scim/v2/Users` | SCIM | - |  |  | `201` not JSON |  |
| `DELETE` | `/api/scim/v2/Users/{id}` | SCIM | - |  |  | `204` | A person deleted is put away, as one made inactive is, and is no SCIM person here any more |
| `GET` | `/api/scim/v2/Users/{id}` | SCIM | - |  |  | `200` not JSON |  |
| `PATCH` | `/api/scim/v2/Users/{id}` | SCIM | - |  |  | `200` not JSON |  |
| `PUT` | `/api/scim/v2/Users/{id}` | SCIM | - |  |  | `200` not JSON |  |

## signup

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/signup` | no | - |  | `SignUp$Request` | `201` `Me` |  |

## sso

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/sso/backchannel` | no | - |  |  | `200` not JSON | ssoBackChannel is the provider's server calling |
| `GET` | `/api/sso/callback` | no | - | `code` `error` `error_description` `state` |  | `303` |  |
| `POST` | `/api/sso/second-step` | no | - |  | `SSOSecondStep$Request` | `200` `SSOSignedIn` | The second half of a sign-in through the provider, where SSO_SECOND_STEP is "piazza" |
| `GET` | `/api/sso/second-step/passkey` | no | - |  |  | `200` `PasskeyOptions` | The challenge for a passkey of somebody the identity provider has just named, where SSO_SECOND_STEP is "piazza" |
| `GET` | `/api/sso/start` | no | - | `next` |  | `303` |  |

## stats

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/stats` | no | - |  |  | `200` `Stats` | the same numbers for every visitor |

## transfers

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/transfers/{id}` | yes | - |  |  | `200` `Transfer` | how an export, or an import, is getting on |
| `GET` | `/api/transfers/{id}/download` | yes | - |  |  | `200` not JSON | Its owner takes it once, within the day, and only while they still own the workspace. |

## verify

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/verify/{token}` | no | - |  |  | `200` `Done` | No session asked |

## waiting

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/waiting` | yes | - |  |  | `200` `Waiting` |  |

## workspace

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `DELETE` | `/api/w/{workspace}` | yes | - |  | `WorkspaceDeletion$Request` | `200` `Done` |  |
| `GET` | `/api/w/{workspace}` | yes | `read` |  |  | `200` `WorkspaceView` |  |
| `PATCH` | `/api/w/{workspace}` | yes | - |  | `WorkspacePatch$Request` | `200` `Workspace` |  |

## workspace: actions

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/actions` | yes | - | `before` |  | `200` `ActionList` |  |

## workspace: bots

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/w/{workspace}/bots` | yes | - |  | `NewBot$Request` | `201` `Secret` |  |
| `DELETE` | `/api/w/{workspace}/bots/{id}` | yes | - |  |  | `200` `Done` |  |
| `POST` | `/api/w/{workspace}/bots/{id}/token` | yes | - |  |  | `200` `Secret` | a new key for a bot |

## workspace: channels

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/channels` | yes | `read` |  |  | `200` `ChannelList` |  |
| `POST` | `/api/w/{workspace}/channels` | yes | `write` |  | `NewChannel$Request` | `201` `Channel` |  |
| `DELETE` | `/api/w/{workspace}/channels/{channel}` | yes | - |  |  | `200` `Done` | A room is archived before it is deleted |
| `GET` | `/api/w/{workspace}/channels/{channel}` | yes | `read` |  |  | `200` `ChannelDetail` |  |
| `PATCH` | `/api/w/{workspace}/channels/{channel}` | yes | - |  | `ChannelPatch$Request` | `200` `Channel` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/attachments` | yes | `write` |  | `AttachmentForm$Request` | `201` `Attachment` | An upload waits, unlinked, for the message that carries it |
| `GET` | `/api/w/{workspace}/channels/{channel}/commands` | yes | `read` |  |  | `200` `RoomCommands` | the commands a room's bots hear, to whoever may read the room. |
| `GET` | `/api/w/{workspace}/channels/{channel}/draft` | yes | `read` | `thread` |  | `200` `Draft` |  |
| `PUT` | `/api/w/{workspace}/channels/{channel}/draft` | yes | `write` |  | `DraftSave$Request` | `200` `Draft` | The draft as it is now |
| `POST` | `/api/w/{workspace}/channels/{channel}/join` | yes | `write` |  |  | `200` `Channel` | Back into a public room one had left, or was never in. |
| `GET` | `/api/w/{workspace}/channels/{channel}/links` | yes | `read` |  |  | `200` `RoomLinkList` |  |
| `PUT` | `/api/w/{workspace}/channels/{channel}/links` | yes | `write` |  | `RoomLinksChange$Request` | `200` `RoomLinkList` | the bar is written whole |
| `POST` | `/api/w/{workspace}/channels/{channel}/members` | yes | - |  | `ChannelInvite$Request` | `200` `Person` | how a private room gains a member, and how a guest gains a room at all |
| `DELETE` | `/api/w/{workspace}/channels/{channel}/members/{user}` | yes | - |  |  | `200` `Done` | Walking out of a room, or being shown out of it. |
| `GET` | `/api/w/{workspace}/channels/{channel}/messages` | yes | `read` | `after` `around` `before` `limit` |  | `200` `MessageList` | ?before=<id> pages back through history |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages` | yes | `write` |  | `NewMessage$Request` | `200` `Message`, `201` `Message` |  |
| `DELETE` | `/api/w/{workspace}/channels/{channel}/messages/{message}` | yes | `write` |  |  | `200` `Done` |  |
| `PATCH` | `/api/w/{workspace}/channels/{channel}/messages/{message}` | yes | `write` |  | `MessageEdit$Request` | `200` `Message` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages/{message}/close` | yes | `write` |  |  | `200` `Message` | whoever asked closes it, or whoever keeps the room |
| `GET` | `/api/w/{workspace}/channels/{channel}/messages/{message}/edits` | yes | `read` |  |  | `200` `EditHistory` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages/{message}/follow` | yes | `write` |  | `FollowToggle$Request` | `200` `FollowToggle` | Asked of any message of a conversation |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages/{message}/forward` | yes | `write` |  | `ForwardTo$Request` | `201` `Message` | Carried to another room this person can write in, with what it said and who said it where. |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages/{message}/pin` | yes | `write` |  | `PinToggle$Request` | `200` `Message` | pinning is for whoever takes part in the room as a member, or for its admins, as the workspace says |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages/{message}/reactions` | yes | `write` |  | `ReactionToggle$Request` | `200` `ReactionUpdate` | one click puts a reaction on, the same click takes it off |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages/{message}/report` | yes | - |  | `NewReport$Request` | `201` `Done` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages/{message}/save` | yes | `write` |  | `SaveToggle$Request` | `200` `SaveToggle` |  |
| `GET` | `/api/w/{workspace}/channels/{channel}/messages/{message}/thread` | yes | `read` | `after` `around` `before` |  | `200` `Thread` | Asked of any message of it. |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages/{message}/thread/read` | yes | `write` |  |  | `200` `Done` | The thread is read to its end |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages/{message}/unread` | yes | `write` |  |  | `200` `Done` | Back among the unread, from this message on |
| `POST` | `/api/w/{workspace}/channels/{channel}/messages/{message}/vote` | yes | `write` |  | `Vote$Request` | `200` `Message` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/moderators` | yes | - |  | `ModeratorForm$Request` | `200` `Done` | A moderator is named by an admin or an owner who reads the room, among the members and admins who read it too |
| `DELETE` | `/api/w/{workspace}/channels/{channel}/moderators/{user}` | yes | - |  |  | `200` `Done` | By an admin or an owner, or by the moderator stepping down. |
| `POST` | `/api/w/{workspace}/channels/{channel}/mute` | yes | `write` |  | `MuteToggle$Request` | `200` `Channel` | a muted room keeps counting and stops ringing. |
| `POST` | `/api/w/{workspace}/channels/{channel}/notify` | yes | `write` |  | `NotifyLevel$Request` | `200` `NotifyLevel` |  |
| `GET` | `/api/w/{workspace}/channels/{channel}/pins` | yes | `read` |  |  | `200` `MessageList` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/polls` | yes | `write` |  | `NewPoll$Request` | `201` `Message` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/read` | yes | `write` |  |  | `200` `Done` |  |
| `PUT` | `/api/w/{workspace}/channels/{channel}/retention` | yes | - |  | `RoomRetentionChange$Request` | `200` `RoomRetentionChange` | A room's own rule, or back to the workspace's. |
| `POST` | `/api/w/{workspace}/channels/{channel}/scheduled` | yes | `write` |  | `NewScheduled$Request` | `201` `Scheduled` |  |
| `PUT` | `/api/w/{workspace}/channels/{channel}/section` | yes | `write` |  | `RoomPlacement$Request` | `200` `RoomPlacement` | A room moved into a section of this person's, before one of its rooms or at its end |
| `POST` | `/api/w/{workspace}/channels/{channel}/star` | yes | `write` |  | `StarToggle$Request` | `200` `StarToggle` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/typing` | yes | `write` |  |  | `200` `Done` | who is typing is said by Go, with the name from the session |
| `GET` | `/api/w/{workspace}/channels/{channel}/voice` | yes | - |  |  | `200` `VoiceState` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/voice/beat` | yes | - |  | `VoicePeer$Request` | `200` `VoiceState` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/voice/decline` | yes | - |  |  | `200` `Done` | "not now", from the side that was rung |
| `POST` | `/api/w/{workspace}/channels/{channel}/voice/ice` | yes | - |  | `VoicePeer$Request` | `200` `VoiceIce` | a relay's credential runs out |
| `POST` | `/api/w/{workspace}/channels/{channel}/voice/join` | yes | - |  |  | `200` `VoiceSeat` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/voice/leave` | yes | - |  | `VoicePeer$Request` | `200` `Done` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/voice/show` | yes | - |  | `VoiceShow$Request` | `200` `VoiceState` |  |
| `POST` | `/api/w/{workspace}/channels/{channel}/voice/signal` | yes | - |  | `VoiceSignals$Request` | `200` `Done` | Two browsers finding each other. |

## workspace: directory

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/directory` | yes | - |  |  | `200` `DirectoryView` |  |
| `PUT` | `/api/w/{workspace}/directory/decides` | yes | - |  | `DirectoryDecides$Request` | `200` `Done` | The owner's word that the provider decides who is in at all. |
| `GET` | `/api/w/{workspace}/directory/preview` | yes | - |  |  | `200` `DirectoryPreview` | Who would be put away if the provider decided who is in, as the rules stand |
| `PUT` | `/api/w/{workspace}/directory/rules` | yes | - |  | `NewDirectoryRule$Request` | `200` `Done` | A rule is written by the admins, as an invite is |
| `DELETE` | `/api/w/{workspace}/directory/rules/{id}` | yes | - |  |  | `200` `Done` |  |
| `POST` | `/api/w/{workspace}/directory/tokens` | yes | - |  |  | `201` `SCIMTokenMade` |  |
| `DELETE` | `/api/w/{workspace}/directory/tokens/{id}` | yes | - |  |  | `200` `Done` |  |

## workspace: dms

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/w/{workspace}/dms` | yes | `write` |  | `NewDM$Request` | `200` `Channel` | a direct conversation is a channel of its people, found again by its address |

## workspace: emoji

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/w/{workspace}/emoji` | yes | - |  | `EmojiForm$Request` | `201` `CustomEmoji` | Who adds a picture to the workspace's own is the workspace's to say |
| `DELETE` | `/api/w/{workspace}/emoji/{name}` | yes | - |  |  | `200` `Done` | An admin removes any |

## workspace: events

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/events` | yes | `read` | `events` |  | `200` `StreamEvent` | The stream of a token's workspace. |

## workspace: export

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/export` | yes | - |  |  | `200` not JSON | A small workspace's export, written as it is read and never held |

## workspace: exports

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/exports` | yes | - |  |  | `200` `ExportList` |  |
| `POST` | `/api/w/{workspace}/exports` | yes | - |  |  | `201` `Transfer` | The export is made by the queue and waits a day for its owner to take it, once. |

## workspace: files

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/files` | yes | `read` | `before` `channel` |  | `200` `FileList` |  |

## workspace: groups

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/w/{workspace}/groups` | yes | - |  | `GroupForm$Request` | `201` `UserGroup` |  |
| `DELETE` | `/api/w/{workspace}/groups/{id}` | yes | - |  |  | `200` `Done` |  |
| `PUT` | `/api/w/{workspace}/groups/{id}` | yes | - |  | `GroupForm$Request` | `200` `UserGroup` |  |

## workspace: holds

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/holds` | yes | - |  |  | `200` `LegalHolds` | The holds of a workspace, standing first. |
| `POST` | `/api/w/{workspace}/holds` | yes | - |  | `NewLegalHold$Request` | `201` `LegalHold` |  |
| `DELETE` | `/api/w/{workspace}/holds/{id}` | yes | - |  |  | `200` `Done` | Released |

## workspace: inbox

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/inbox` | yes | `read` |  |  | `200` `FoundList` | Everything that names one person in a workspace, in one place |

## workspace: integrations

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/integrations` | yes | - |  |  | `200` `Integrations` |  |

## workspace: invites

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/invites` | yes | - |  |  | `200` `InviteList` |  |
| `POST` | `/api/w/{workspace}/invites` | yes | - |  | `NewInvite$Request` | `201` `Invite` | Who writes invites is the workspace's to say |
| `POST` | `/api/w/{workspace}/invites/{id}/revoke` | yes | - |  |  | `200` `Done` | taken back by its number, as the people page knows it |
| `DELETE` | `/api/w/{workspace}/invites/{token}` | yes | - |  |  | `200` `Done` | Taken back by its secret, as every invite was before it had a number. |
| `POST` | `/api/w/{workspace}/invites/bulk` | yes | - |  | `NewInvites$Request` | `201` `InvitesWritten` | Many people at once |

## workspace: keywords

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/keywords` | yes | `read` |  |  | `200` `Keywords` |  |
| `PUT` | `/api/w/{workspace}/keywords` | yes | `write` |  | `Keywords$Request` | `200` `Keywords` |  |

## workspace: members

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `DELETE` | `/api/w/{workspace}/members/{user}` | yes | - |  |  | `200` `Done` | leaving, or being shown the door |
| `POST` | `/api/w/{workspace}/members/{user}/claim` | yes | - |  | `ClaimInvite$Request` | `201` `Invite` |  |
| `POST` | `/api/w/{workspace}/members/{user}/deactivate` | yes | - |  |  | `200` `Done` | The lines are removeMember's |
| `POST` | `/api/w/{workspace}/members/{user}/reactivate` | yes | - |  | `Comeback$Request` | `200` `Done` | Back as they went |
| `PUT` | `/api/w/{workspace}/members/{user}/roles` | yes | - |  | `MemberRoles$Request` | `200` `Done` | The roles one person holds, all at once |
| `PUT` | `/api/w/{workspace}/members/{user}/until` | yes | - |  | `GuestUntil$Request` | `200` `Done` | A guest's last day, set, moved or taken away by an admin. |
| `GET` | `/api/w/{workspace}/members/away` | yes | `read` |  |  | `200` `AwayList` | who is away, for the admins who bring them back |
| `POST` | `/api/w/{workspace}/members/role` | yes | - |  | `RoleChange$Request` | `200` `Membership` |  |

## workspace: notify-detail

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/notify-detail` | yes | - |  |  | `200` `NotifyDetail` |  |
| `PUT` | `/api/w/{workspace}/notify-detail` | yes | - |  | `NotifyDetail$Request` | `200` `NotifyDetail` |  |

## workspace: outgoing

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/w/{workspace}/outgoing` | yes | - |  | `NewOutgoing$Request` | `201` `Secret` |  |
| `DELETE` | `/api/w/{workspace}/outgoing/{id}` | yes | - |  |  | `200` `Done` |  |

## workspace: permissions

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/permissions` | yes | - |  |  | `200` `PermissionList` | read by the admins, who live by these |
| `PUT` | `/api/w/{workspace}/permissions` | yes | - |  | `PermissionChange$Request` | `200` `PermissionSetting` | One permission, moved to one level. |

## workspace: presence

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/w/{workspace}/presence` | yes | `write` |  |  | `200` `Presence` |  |

## workspace: read

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/w/{workspace}/read` | yes | `write` |  |  | `200` `ReadAllDone` | Every room of one workspace, read. |

## workspace: reminders

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/reminders` | yes | `read` |  |  | `200` `ReminderList` |  |
| `POST` | `/api/w/{workspace}/reminders` | yes | `write` |  | `NewReminder$Request` | `201` `Reminder` |  |
| `DELETE` | `/api/w/{workspace}/reminders/{id}` | yes | `write` |  |  | `200` `Done` |  |

## workspace: reports

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/reports` | yes | - | `before` `status` |  | `200` `ReportList` | The reports of a workspace, for its admins and owners |
| `POST` | `/api/w/{workspace}/reports/{id}` | yes | - |  | `ReportDecision$Request` | `200` `Done` | Resolved or dismissed, by an admin or an owner, once. |
| `GET` | `/api/w/{workspace}/reports/mine` | yes | - |  |  | `200` `OwnReports` | What I reported, and what became of each. |

## workspace: retention

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/retention` | yes | - |  |  | `200` `Retention` |  |
| `PUT` | `/api/w/{workspace}/retention` | yes | - |  | `Retention$Request` | `200` `Retention` |  |
| `POST` | `/api/w/{workspace}/retention/preview` | yes | - |  | `RetentionTrial$Request` | `200` `RetentionPreview` |  |

## workspace: roles

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/roles` | yes | - |  |  | `200` `RoleList` | the roles of the workspace, and what a role may hold |
| `POST` | `/api/w/{workspace}/roles` | yes | - |  | `RoleForm$Request` | `201` `CustomRole` | A role named by an owner |
| `DELETE` | `/api/w/{workspace}/roles/{id}` | yes | - |  |  | `200` `Done` | A role removed by an owner, from everybody who held it and from every rule of the identity provider that gave it. |
| `PUT` | `/api/w/{workspace}/roles/{id}` | yes | - |  | `RoleForm$Request` | `200` `CustomRole` | A role renamed, or given other capabilities, by an owner |

## workspace: rooms

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/rooms/left` | yes | `read` |  |  | `200` `ChannelList` | The public rooms of a workspace this person reads and is not in |

## workspace: saved

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/saved` | yes | `read` |  |  | `200` `FoundList` |  |

## workspace: scheduled

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/scheduled` | yes | `read` |  |  | `200` `ScheduledList` |  |
| `DELETE` | `/api/w/{workspace}/scheduled/{id}` | yes | `write` |  |  | `200` `Done` |  |

## workspace: search

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/search` | yes | `read` | `before` `from` `q` |  | `200` `SearchResults` | the words somebody may find are the words they may read |

## workspace: sections

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/sections` | yes | `read` |  |  | `200` `SectionList` |  |
| `POST` | `/api/w/{workspace}/sections` | yes | `write` |  | `NewSection$Request` | `201` `SidebarSection` |  |
| `PUT` | `/api/w/{workspace}/sections` | yes | `write` |  | `SectionOrder$Request` | `200` `Done` |  |
| `DELETE` | `/api/w/{workspace}/sections/{id}` | yes | `write` |  |  | `200` `Done` | the section goes |
| `PATCH` | `/api/w/{workspace}/sections/{id}` | yes | `write` |  | `SectionPatch$Request` | `200` `Done` |  |

## workspace: security

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/security` | yes | - | `before` `kind` |  | `200` `SecurityEvents` | A workspace's own lines, for its owners |
| `GET` | `/api/w/{workspace}/security/export` | yes | - | `format` `kind` |  | `200` not JSON |  |

## workspace: sessions

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/sessions` | yes | - |  |  | `200` `SessionPolicyView` |  |
| `PUT` | `/api/w/{workspace}/sessions` | yes | - |  | `SessionPolicy$Request` | `200` `SessionPolicy` |  |

## workspace: statistics

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/statistics` | yes | - | `by` `from` `to` |  | `200` `Statistics` |  |
| `GET` | `/api/w/{workspace}/statistics/export` | yes | - | `by` `from` `table` `to` |  | `200` not JSON |  |

## workspace: threads

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/threads` | yes | `read` |  |  | `200` `ThreadList` | The threads one person follows across a workspace, in the rooms they are in, those with something unread first, each with its last answers. |
| `POST` | `/api/w/{workspace}/threads/read` | yes | `write` |  |  | `200` `Done` | Every thread this person follows here is read to its end, and so is every answer that names them in one. |

## workspace: tokens

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/tokens` | yes | - | `all` |  | `200` `PersonalTokens` | Mine, or with ?all=1 and as an owner, everybody's. |
| `POST` | `/api/w/{workspace}/tokens` | yes | - |  | `NewPersonalToken$Request` | `201` `PersonalTokenMade` |  |
| `DELETE` | `/api/w/{workspace}/tokens/{id}` | yes | - |  |  | `200` `Done` | Withdrawn |

## workspace: usage

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/w/{workspace}/usage` | yes | - |  |  | `200` `Usage` |  |

## workspace: webhooks

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/w/{workspace}/webhooks` | yes | - |  | `NewWebhook$Request` | `201` `Secret` |  |
| `DELETE` | `/api/w/{workspace}/webhooks/{id}` | yes | - |  |  | `200` `Done` |  |

## workspaces

| | Route | Signed in | Token | Query | Takes | Answers | |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/workspaces` | yes | - |  |  | `200` `WorkspaceList` |  |
| `POST` | `/api/workspaces` | yes | - |  | `NewWorkspace$Request` | `201` `Workspace` |  |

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
- `AdminConfirm$Request`: `password?` string | null, `code?` string | null
- `AdminConfirmed`: `until` string
- `AdminGrant$Request`: `admin?` boolean | null
- `AdminOverview`: `version` string, `people` number, `suspended` number, `workspaces` number, `messages` number, `files` number, `storageBytes` number, `signups` string, `mail` boolean, `rateLimits` boolean, `filesAtRest` RestReport, `requireTwoStep` string, `ssoSecondStep` string, `sso` string, `withoutTwoStep` number, `passkeys` string, `securityLogDays` number, `signin` string, `breakGlass` number, `sessionLifetimeMinutes` number, `sessionIdleMinutes` number, `stricterWorkspaces` number, `passwordMin` number, `commonRefused` number, `confirmedUntil` string | null, `confirmPassword` boolean, `confirmCode` boolean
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
- `Bot`: `id` number, `name` string, `username` string, `lastUsed` string | null, `rekey` boolean
- `Can`: `openPublicRoom` boolean, `openPrivateRoom` boolean, `invite` boolean, `callRoom` boolean, `pin` boolean, `addEmoji` boolean, `manageIntegrations` boolean, `manageGroups` boolean, `handleReports` boolean, `moderateRooms` boolean, `seeStatistics` boolean, `readRecord` boolean
- `Changed`: `workspace` string
- `Channel`: `id` number, `workspaceId` number, `slug` string, `name` string, `kind` string, `topic` string, `archived` boolean, `unread` number, `mentions` number, `muted` boolean, `peerId` number, `peerName` string, `peerAvatar` string, `group` boolean, `posting` string, `calling` string, `default` boolean, `left` boolean, `starred` boolean, `notify` string
- `ChannelDetail`: `channel` Channel, `members` Person[] | null, `canManage` boolean, `canCall` boolean, `canPin` boolean, `links` RoomLink[] | null, `canModerate` boolean, `canNameModerators` boolean, `moderators` number[] | null
- `ChannelInvite$Request`: `userId?` number | null
- `ChannelList`: `channels` Channel[] | null
- `ChannelPatch$Request`: `name?` string | null, `topic?` string | null, `archived?` boolean | null, `posting?` string | null, `kind?` string | null, `calling?` string | null, `default?` boolean | null
- `ClaimInvite$Request`: `email?` string | null
- `Comeback$Request`: `until?` string | null
- `CustomEmoji`: `name` string, `url` string, `by` number
- `CustomRole`: `id` number, `name` string, `capabilities` string[] | null, `holders` number[] | null, `byDirectory` number[] | null
- `DeadJob`: `id` number, `kind` string, `key` string, `attempts` number, `lastError` string, `createdAt` string, `diedAt` string
- `DemoEntered`: `workspace` string, `userId` number, `displayName` string
- `DemoEntry$Request`: `language?` string | null, `chosen?` string | null
- `DigestChoice`: `on` boolean
- `DigestChoice$Request`: `on?` boolean | null
- `DirectoryDecides$Request`: `decides?` boolean | null
- `DirectoryPreview`: `leaving` string[] | null, `count` number
- `DirectoryRoom`: `id` number, `name` string, `kind` string, `opens` boolean
- `DirectoryRule`: `id` number, `group` string, `role` string, `rooms` DirectoryRoom[] | null, `roles` number[] | null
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
- `Instance`: `version` string, `publicUrl` string, `signups` string, `workspaceCreation` string, `empty` boolean, `mail` boolean, `hosted` boolean, `operatorName` string, `operatorEmail` string, `operatorCountry` string, `maxUploadMb` number, `maxStorageMb` number, `maxWorkspaces` number, `maxMembers` number, `gifs` boolean, `sso` string, `saml` string, `ldap` string, `ssoGroups` boolean, `scim` boolean, `signupDomains` string[] | null, `requireTwoStep` string, `ssoSecondStep` string, `signin` string, `passwordMin` number, `passkeys` boolean, `passkeySignIn` boolean, `voice` boolean, `voiceMax` number, `voiceRelay` boolean, `voiceStun` boolean, `voiceMessages` boolean, `voiceMessageSeconds` number, `draftDays` number, `statsMinCount` number, `reports` boolean, `reportContact` string, `personalTokens` boolean, `retentionDefaultDays` number, `accessibilityStatus` string, `accessibilityNotes` string, `filesSealed` boolean, `demo` boolean
- `Integrations`: `bots` Bot[] | null, `webhooks` Webhook[] | null, `outgoing` Outgoing[] | null, `outgoingTo` string
- `Invite`: `id` number, `token` string, `role` "owner" | "admin" | "member" | "guest", `expiresAt` string, `createdBy` string, `email` string, `sent` boolean, `maxUses` number, `uses` number, `until` string | null, `rooms` string[] | null, `usedBy` InviteUse[] | null
- `InviteInfo`: `workspace` string, `slug` string, `role` "owner" | "admin" | "member" | "guest", `invitedBy` string, `until` string | null
- `InviteList`: `invites` Invite[] | null
- `InviteUse`: `name` string, `at` string
- `InvitesWritten`: `invites` Invite[] | null
- `Keywords`: `words` string[] | null
- `Keywords$Request`: `words?` string[] | null
- `LDAPSignIn$Request`: `username?` string | null, `password?` string | null, `next?` string | null
- `LDAPSignedIn`: `next` string, `held` boolean
- `LanguageChoice`: `language` string, `browser` string
- `LanguageChoice$Request`: `language?` string | null, `browser?` string | null
- `LegalHold`: `id` number, `kind` string, `channelId` number, `userId` number, `name` string, `reason` string, `setBy` string, `setAt` string, `releasedAt` string | null, `releasedBy` string, `kept` number
- `LegalHolds`: `holds` LegalHold[] | null
- `Look`: `theme` "hour" | "light" | "dark" | "system", `density` "comfortable" | "compact", `contrast` "system" | "more"
- `Look$Request`: `theme?` "hour" | "light" | "dark" | "system" | null, `density?` "comfortable" | "compact" | null, `contrast?` "system" | "more" | null
- `Me`: `userId` number, `username` string, `displayName` string, `sid?` string, `lang?` string, `script?` boolean, `personal?` boolean, `sso?` boolean, `demo?` boolean
- `MemberRoles$Request`: `roleIds?` number[] | null
- `Membership`: `workspaceId` number, `userId` number, `role` "owner" | "admin" | "member" | "guest"
- `Message`: `id` number, `channelId` number, `userId` number, `username` string, `displayName` string, `avatar` string, `body` string, `createdAt` string, `editedAt` string | null, `pinned` boolean, `replyTo` Quote | null, `threadRoot` number, `alsoInRoom` boolean, `deleted` boolean, `answers` number, `lastAnswerAt` string | null, `faces` Face[] | null, `attachments` Attachment[] | null, `reactions` Reaction[] | null, `forward` Forwarded | null, `poll` Poll | null, `previews` Preview[] | null, `callRefused` boolean, `voice` VoiceNote | null
- `MessageEdit$Request`: `body?` string | null
- `MessageList`: `messages` Message[] | null, `hasMore` boolean, `hasNewer` boolean, `saved` number[] | null, `unread` ThreadUnread[] | null
- `MessageRef`: `id` number
- `ModeratorForm$Request`: `userId?` number | null
- `MuteToggle$Request`: `muted?` boolean | null
- `NewBot$Request`: `name?` string | null
- `NewChannel$Request`: `slug?` string | null, `name?` string | null, `kind?` string | null, `topic?` string | null
- `NewDM$Request`: `userId?` number | null, `userIds?` number[] | null
- `NewDirectoryRule$Request`: `group?` string | null, `role?` string | null, `rooms?` number[] | null, `roles?` number[] | null
- `NewImport$Request`: `source?` string | null, `team?` string | null, `address?` string | null, `name?` string | null, `size?` number | null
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
- `Outgoing`: `id` number, `name` string, `channelId` number, `channelName` string, `url` string, `trigger` string, `lastStatus` number, `lastAt` string | null, `stopped` boolean, `stoppedBecause` string, `maker` string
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
- `Profile`: `userId` number, `username` string, `email` string, `displayName` string, `avatar` string, `statusEmoji` string, `statusText` string, `bio` string, `emailVerified` boolean, `instanceAdmin` boolean, `notifyEmail` boolean, `statusUntil` string | null, `quiet` Quiet, `twoStep` boolean, `passkeys` number, `mustTwoStep` boolean, `digest` boolean, `language` string, `draftsLocal` boolean, `notifyDetail` string, `notifyDetailMax` string, `look` Look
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
- `ResetInfo`: `username` string, `displayName` string, `rescue` boolean
- `ResetLink`: `path` string, `expiresAt` string
- `RestReport`: `sealing` boolean, `keyId` string, `done` string[] | null, `pending` string[] | null, `sealed` number, `resealed` number, `unreadable` number
- `Retention`: `days` number, `dmDays` number | null, `fileDays` number | null, `voiceDays` number | null, `rooms` RoomRetention[] | null
- `Retention$Request`: `days?` number | null, `dmDays?` number | null, `fileDays?` number | null, `voiceDays?` number | null, `rooms?` RoomRetention$Request[] | null
- `RetentionPreview`: `roomMessages` number, `dmMessages` number, `files` number, `voiceMessages` number, `pinned` number, `held` number, `oldest` string | null
- `RetentionTrial$Request`: `days?` number | null, `dmDays?` number | null, `fileDays?` number | null, `voiceDays?` number | null, `rooms?` RoomRetention$Request[] | null, `channelId?` number | null, `roomDays?` number | null
- `RoleChange$Request`: `username?` string | null, `role?` "owner" | "admin" | "member" | "guest" | null
- `RoleForm$Request`: `name?` string | null, `capabilities?` string[] | null
- `RoleList`: `roles` CustomRole[] | null, `capabilities` string[] | null
- `RoomCommand`: `command` string, `bot` string
- `RoomCommands`: `commands` RoomCommand[] | null
- `RoomLink`: `id` number, `title` string, `url` string, `host` string, `messageId` number
- `RoomLinkInput$Request`: `title?` string | null, `url?` string | null, `messageId?` number | null
- `RoomLinkList`: `links` RoomLink[] | null
- `RoomLinksChange$Request`: `links?` RoomLinkInput$Request[] | null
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
- `TransferProgress`: `rooms` number, `roomsDone` number, `messages` number, `files` number, `unreadable?` number
- `TransferReport`: `workspace` string, `rooms` number, `messages` number, `files` number, `people` number, `matched` number, `placeholders` number, `skipped` Skip[] | null
- `TwoStepBegin`: `secret` string, `uri` string
- `TwoStepCode$Request`: `code?` string | null
- `TwoStepOff$Request`: `password?` string | null
- `TwoStepStart$Request`: `password?` string | null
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
- `Webhook`: `id` number, `name` string, `channelId` number, `channelName` string, `lastUsed` string | null, `maker` string, `stopped` boolean
- `WorkCount`: `kind` string, `state` string, `n` number
- `Workspace`: `id` number, `slug` string, `name` string, `role` "owner" | "admin" | "member" | "guest"
- `WorkspaceDeletion$Request`: `confirm?` string | null
- `WorkspaceList`: `workspaces` Workspace[] | null, `canCreate` boolean, `why` string
- `WorkspacePatch$Request`: `name?` string | null
- `WorkspaceView`: `workspace` Workspace, `channels` Channel[] | null, `members` Person[] | null, `online` number[] | null, `away` number[] | null, `notifyDetail` string, `groups` UserGroup[] | null, `maxUploadMb` number, `emoji` CustomEmoji[] | null, `can` Can, `roles` CustomRole[] | null, `moderates` number[] | null, `namedElsewhere` number, `voice` boolean, `voiceMax` number, `voiceRelay` boolean, `voiceMessages` boolean, `voiceMessageSeconds` number, `fileSearch` boolean, `threads` ThreadCounts, `deactivated` number[] | null, `sections` SidebarSection[] | null, `draftsLocal` boolean, `reports` boolean, `reportsOpen` number, `reportContact` string, `personalTokens` boolean
- `ErrorBody`: `error` string, `field?` string
- `StreamEvent`: `topic` string, `data` anything
