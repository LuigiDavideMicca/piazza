# The identity provider decides who is in

From 0.8 the organisation's identity provider can say, for each workspace, who is in it, with which role and in which rooms, and take somebody out when they leave the organisation. It says so in two ways, which add up:

- **At each sign-in**, the provider's token says which groups the person is in. Whoever runs piazza names the claim it is read from (`OIDC_GROUPS_CLAIM`). Through SAML, the attribute (`SAML_GROUPS_ATTRIBUTE`); through an LDAP directory, `memberOf`, a group search or Active Directory's nested groups (`LDAP_GROUP_*`). Each provider's groups count only while it is read; where somebody comes in more than one way, the groups of the latest to vouch for them count. [ldap-and-saml.md](ldap-and-saml.md)
- **Over SCIM 2.0** (RFC 7643 and 7644), the provider tells a workspace as things change: it makes people, changes them, deactivates and deletes them, and keeps its groups. An owner of the workspace connects it, where whoever runs piazza allows it (`SCIM=on`).

A workspace's admins write **rules** that turn the provider's groups into a role and rooms, on *Workspace settings* → *Identity provider*. An owner may say the provider **decides who is in** at all. Nothing of this changes anything until somebody sets it: an upgrade to 0.8 reads no groups, takes no SCIM and has no rules.

## Rules

A rule names a group as the provider writes it - a name for Okta, Authentik and Keycloak, an object id for Microsoft Entra - and says what its people are here:

- **admins**, **members** or **guests**: whoever is in the group, and of the workspace (below), is let in with that role the first time the provider says so, and holds it from then on. Somebody in several groups holds the highest of their roles. A rule that makes admins is an owner's to write, change and remove.
- **nothing**: the rule only opens rooms, to whoever is already in.

A rule may also name rooms its people are let into: public rooms, and private rooms the admin who writes it is in, as an invite may. A room the directory let somebody into is taken back when no rule names it for them any more; a room they joined by themselves is never taken back. Groups are compared without case.

The rooms are checked when the rule is saved and again each time it is applied (from 0.9): a room deleted or archived since, or a private one - made private since, or private all along - whose writer has left it or is no longer an admin here, lets nobody new in. Nobody the rule let in before is taken out of it for that, the server's log says it once a day, and the page lists the rule's rooms it *no longer opens*. Saving the rule again checks its rooms by the hand that saves it.

What else a rule never does:

- bring back somebody an admin deactivated, or a guest whose last day came: the admin's decision stands until an admin changes it;
- make a member of a guest: an admin a rule made becomes a member again when they leave the group, a guest a rule made stays a guest;

A rule saved or removed is applied at once to everybody it may concern, after the page has answered.

### Whom a rule lets in

From 0.9 a rule lets into the workspace only somebody the workspace already holds or asked for:

- somebody inside it, or put away by the directory;
- somebody the workspace's own SCIM holds;
- somebody with an invite to the workspace waiting for their address, an address they have confirmed (an account the provider made has: the provider verified it).

Anybody else in the group is not let in, and the security log says nothing of them. A server where anybody may open a workspace (`WORKSPACE_CREATION=anyone`) is a server of several organisations, and the provider's groups are one organisation's: before 0.9 a stranger who opened a workspace and wrote a rule for `Engineering` was handed every engineer who signed in through the provider (attack round A8). To let the provider's people in by their groups, invite their addresses (*People* → *Invite many people by email*, a hundred at a time; an invite lives a week, and a rule lets its person in for as long as it waits), or connect SCIM, which says who is in.

### Rules and the roles an owner gave

What a rule never does:

- change an owner's role, or put the last owner away. An owner the directory put away - inactive in SCIM, or in no group of a rule where the provider decides - comes back an owner;
- lower an admin an owner named by hand. Only an admin a rule made is lowered by a rule, or made a member again when they leave the group: a member or guest rule an admin writes does not reach the admins an owner chose (attack round A5). An admin named by hand, put away by the directory and brought back, comes back an admin.

- give a role of the workspace's own unless an owner wrote it (0.9): a rule may name roles of the workspace's own beside its level, and only an owner writes, replaces or removes such a rule. It gives them only while its writer is an owner still, to a member or an admin of the group, and takes back only what a rule gave: a role an owner gave by hand stays when its holder leaves the group.

A group the provider keeps over SCIM is the provider's: it is changed and removed at the provider, and *Groups* refuses to change it by hand. Otherwise an admin who added somebody to it would name an admin through an owner's rule (attack round A4).

## The provider decides who is in

Switched on by an owner, it puts away whoever the provider knows - somebody who signed in through it with their groups, or whom it holds over SCIM - and no rule lets in. Put away is what an admin's *Deactivate* does: what they wrote stays under their name, the rooms they were in wait for them, every socket of theirs is asked again and refused, and their tokens of their own are withdrawn. The provider brings back whom it put away, when a rule lets them in again.

Somebody of whom the provider has said nothing - who never signed in through it, on a server that reads no groups, and is not held over SCIM - is not touched. Neither is a provider whose token carries no groups claim: what it said last is kept, and the server's log says the claim was missing.

Before switching it on, *See whom it would put away* lists them, as the rules stand.

## The provider vouches for a while

`OIDC_RECHECK=7d` makes a sign-in through the provider vouch for an account for seven days. Past them the account is signed out of every browser, its sockets are closed within a quarter of a minute, and its tokens of its own open nothing, until it signs in through the provider again. Somebody the provider no longer knows cannot, and so is out of every workspace without anybody touching piazza. The line `directory.lapsed` in the security log says when.

It is meant for `SIGNIN=provider`. With passwords open, an account that came through the provider and lets the time run out can still sign in with a password, and is signed out again within the minute.

piazza does not ask the provider in the background whether somebody still exists (below). A provider that speaks back-channel logout says it the moment it happens, and so does SCIM.

## Signed out at the provider: back-channel logout

From 0.9, a provider that speaks [OpenID Connect Back-Channel Logout 1.0](https://openid.net/specs/openid-connect-backchannel-1_0.html) - Keycloak, Auth0, Okta, Authentik among others; Entra ID does not - signs people out of piazza the moment they sign out there, or are disabled there. At the provider, set the client's *back-channel logout URL* to `PUBLIC_URL/api/sso/backchannel`, and, where it asks, say that it sends the session (`backchannel_logout_session_required`). Nothing is set on piazza's side.

- The provider's server posts a logout token there. borgo's `oidc` package believes it as the specification says: signed by the provider's key (never `none`), its issuer, its audience (piazza's client id), its times, the logout event, no nonce - an id token is never taken for one - and an id (`jti`) piazza has not seen. A token seen before is refused: the ids taken are kept in the database (`oidc_logouts_seen`) until each token runs out, so every piazza on it, and a restart, refuse a replay. A token not believed is answered `400` and the reason is in the server's log, not in the answer.
- **A token that names a session** (`sid`) signs out the browsers signed in with that session of the provider's, and no other browser of the person's: each browser's row keeps the session it came from (`sessions.provider_session`). Their sockets close at once.
- **A token that names only the person** (`sub`) signs them out of every browser, the ones they signed in to with a password included, as *Sign out everywhere* does.
- A person the provider names and piazza does not know is nothing to do, and the provider is answered `200`.
- Somebody between the provider and piazza's own second step (`SSO_SECOND_STEP=piazza`) when the token comes is sent back to the beginning.
- Each sign-out is a line `directory.signed-out` in the security log, with nobody as who did it.
- The address takes a burst - a provider disabling a group sends one token for each - up to 600 a minute from one address.

Browsers signed in through the provider before 0.9 have no provider session in their row: a token naming a session does not reach them, one naming the person does.

## SCIM

### Connecting a provider

1. Whoever runs piazza sets `SCIM=on`, and `PUBLIC_URL`.
2. An owner of the workspace opens *Workspace settings* → *Identity provider* → *Rules and SCIM*, and makes a SCIM token. It is shown once; only its SHA-256 is kept. A workspace holds three at most, so that one can be turned without a moment in which the provider has none.
3. At the provider, the SCIM base address is the one the page shows, `PUBLIC_URL/api/scim/v2`, and the token is sent as a bearer token. The token says which workspace: one provider application per workspace.

**Okta.** In the app integration, *Provisioning* → *SCIM connection*: SCIM 2.0 base URL as above, unique identifier field `userName` (or `email`), supported actions *Push New Users*, *Push Profile Updates*, *Push Groups*; authentication *HTTP Header*, with the token. Then *To App*: *Create Users*, *Update User Attributes*, *Deactivate Users*. Okta deactivates and never deletes.

**Microsoft Entra.** In the enterprise application, *Provisioning* → *Automatic*: *Tenant URL* as above, *Secret Token* the token, *Test Connection*. Entra matches people by `userName` and groups by `displayName`, and asks for a group's members one at a time. Rules name Entra's groups by their object id, which is also what its tokens carry in `groups`. piazza keeps the attributes it uses - `userName`, `externalId`, the work address, the name, `displayName`, `active` - and takes the rest Entra's default mappings send (title, department, phone numbers, addresses, manager, roles, the enterprise extension) without keeping them: remove those mappings from the application's *Attribute Mapping*, or Entra, which finds them missing when it reads a person back, sends them again on later cycles.

**Authentik.** A *SCIM provider* with the base address and the token, attached to the application, with the users and groups it should sync. Authentik reads `/ServiceProviderConfig` first.

### What the provider may do

- **Make somebody.** Where nobody here has the address, a new account: no password, the address not yet confirmed. Its person signs in through the provider (which finds the account by its verified address), or sets a password from *Forgot your password?*, which proves the address. Not while `SIGNUPS` is `closed`, and only at the domains `SIGNUP_DOMAINS` names. From 0.9 everybody the directory holds outside the workspace - inactive, or not yet let in - counts against `MAX_MEMBERS`, as the people inside do, and against ten thousand where `MAX_MEMBERS` is not set: a directory does not make accounts for a server's addresses without end (attack round A9).
- **Find somebody already in the workspace,** inside or away, by the address it knows them by: the account they have, once its address is confirmed. An address typed into a form here and never confirmed may not be its owner's: from 0.9 the directory does not speak for it until it is (attack round A1).
- **Not pull in somebody of this server who is not in the workspace.** Their account is theirs, and any workspace's owner may connect a directory: the provider is answered `409` (`uniqueness`), and an admin invites them. Once they are in, the provider finds them. The answer is the one for an address the workspace already holds, so that a directory does not learn who has an account on the server; whether an address can be given to somebody new still shows, by being taken.
- **Deactivate** (`active: false`) or **delete** somebody: they are put away from the workspace as above. A deleted person is no SCIM person here any more; the account stays, with what it wrote.
- **Keep groups.** A group of the provider's is a group of the workspace's, called with its `@handle` (made from its name), and a rule may name it.

What the provider never does: change an account's address, password or second step. The address, names and `userName` it sends are kept as it sent them and read back to it; the shown name of an account is changed only where the provider made the account, and from 0.9 only until its person has used it - signed in, or confirmed the address. From then on the name is theirs, as it shows in every workspace they are in.

### What is spoken

`GET /ServiceProviderConfig`, `/ResourceTypes`, `/Schemas`; `GET`, `POST` `/Users` and `/Groups`; `GET`, `PUT`, `PATCH`, `DELETE` `/Users/{id}` and `/Groups/{id}`. Filters are `attribute op "value"` joined by `and`, with `eq`, `ne`, `co`, `sw`, `ew` and `pr`, as the providers send them: `userName eq "..."`, `externalId eq "..."`, `emails[type eq "work"].value eq "..."`, `displayName eq "..."`, `id eq "..." and members eq "..."`. Patches with and without a path, Entra's capitals and its booleans written as strings. From 0.9 the tests hold the shapes Entra's and Okta's documentation show, as they send them: the enterprise extension with a manager in it, every attribute replaced by its path, members added and taken away by value and by a path filter (`members[value eq "..."]`), a group renamed by a value that carries its id, people and groups a page at a time, operators and attributes in capitals. `excludedAttributes=members` is honoured; pages are `startIndex` and `count`, 100 by default and 200 at most.

Not spoken: bulk, sorting, ETags, `or` and parentheses in filters, changing a password. `/Me` is not served.

### Limits

Twelve hundred requests a minute per token; thirty a minute per address with a token that opens nothing. A body of a megabyte. A thousand groups per workspace, ten thousand people per group, a hundred rules per workspace.

## Who sees what

- The rules, the owner's word and the counts of people and groups held over SCIM: the workspace's admins and owners. The SCIM tokens: its owners alone, and never the tokens themselves.
- The groups the provider said somebody is in at their last sign-in are kept with their account (`user_identities.groups`), to apply the rules of a workspace when they change; the next sign-in replaces them. What SCIM sends of a person is kept for that workspace alone, and goes when the provider deletes them or the workspace closes. The privacy page says both, where they apply.
- Every change the provider's word makes is a line of the security log with nobody as who did it (`directory.*`, [security-log.md](security-log.md)), and of the workspace's record.
- No token, a bot's or a person's, reaches any of it; a SCIM token reaches SCIM and nothing else.
- The workspace's export (from 0.9) carries the rules, the owner's word, the roles and rooms the directory gave, and the people and groups SCIM holds, under the ids the provider knows; an import brings them back, each checked as piazza would have made it. It carries no SCIM token, nor a token's hash, only how many there were: an owner makes a new one where the workspace lands and gives it to the provider with the new address, and the provider goes on where it was.

## Not yet

- **Asking the provider whether somebody still exists**, between sign-ins. borgo's `oidc` can now renew the provider's tokens (`Provider.Refresh`), which is the way to ask; piazza does not, yet: it would keep a refresh token for every person - a long-lived credential to the provider, at rest - asked with `offline_access`, which many providers make an admin allow, and it would answer for OIDC alone where `OIDC_RECHECK` holds SAML and LDAP too. `OIDC_RECHECK`, back-channel logout and SCIM stand for it.
- **Entra's group overage**: somebody in more than 200 groups gets a note instead of the groups in their token; piazza keeps what it knew. Use SCIM, or Entra's *groups assigned to the application* option.
- **Several providers** at once.
