# Data processing agreement - template

> **This is a template, not legal advice, and not an agreement until you make it one.** It is written for somebody who hosts piazza for other organisations, from what the software does as of 0.8. It has to be completed - everything in [SQUARE BRACKETS] is yours to fill or to delete - and reviewed by your own counsel before anybody signs it. The law of your country, your customer's sector, or a customer's own paper may ask for more or for something else. Nobody who wrote piazza is a party to it or answers for it.
>
> Who is what: for what people write inside a workspace, the customer who opened the workspace is the **controller** and you, who run the server, are the **processor**. This agreement is about that. For the accounts on your instance - sign-in, the security log, keeping the service running - you are usually a controller yourself, and your privacy page (`/privacy`) is where you say so. [Hosting for others](../hosting-for-others.md) has the checklist.
>
> Check every sentence about the software against the release you run and against how you configured it: a feature that is switched off, or that your release does not have, does not belong in your agreement. Lines marked *if enabled* depend on a setting or on a part of 0.8 you may not use.

---

**Data processing agreement** under Article 28 of Regulation (EU) 2016/679 (GDPR)

between

**[CUSTOMER NAME]**, [ADDRESS], [REGISTRATION NUMBER] - the "Controller"

and

**[OPERATOR NAME]**, [ADDRESS], [REGISTRATION NUMBER] - the "Processor"

each a "party". It is part of [THE MAIN AGREEMENT / THE TERMS OF SERVICE DATED ...] (the "Service Agreement"), and where the two disagree about personal data, this one decides.

## 1. Subject matter and duration

1.1 The Processor provides the Controller with a hosted instance of piazza, a workspace chat, or with [ONE OR MORE WORKSPACES] on an instance it runs, at [ADDRESS OF THE INSTANCE] (the "Service"), and in doing so processes personal data on the Controller's behalf.

1.2 This agreement lasts as long as the Service Agreement, and after it until the Processor has deleted or returned the personal data as section 11 says.

## 2. Nature and purpose of the processing

2.1 Nature: storing, transmitting, displaying, indexing for search, backing up and deleting what the Controller's users put into the Service, and the technical operations that needs.

2.2 Purpose: providing the Service to the Controller - messaging in rooms and direct conversations, files, calls, search, notifications, and the administration of the Controller's workspace - keeping it secure and available, and [SUPPORT, AS FAR AS THE SERVICE AGREEMENT INCLUDES IT]. The Processor processes the data for nothing else: not for advertising, not for profiling, not to train anything, not for statistics of its own beyond counts that name nobody.

## 3. Data subjects

- the Controller's employees, contractors and other people it gives an account to: owners, admins, members;
- guests the Controller invites into single rooms: customers, suppliers, partners;
- people who are invited by email and have not answered yet;
- people who have no account and are written about or named in messages and files;
- people whose names and addresses come in with an imported archive (piazza's own or Slack's export) and who have not claimed an account;
- [OTHERS].

## 4. Categories of personal data

Annex 1 lists them as the software keeps them. In short: account and profile data; what people write and upload; when and from where they signed in; what they set for themselves; what admins did; and what an identity provider says about a person, where one is connected.

**Special categories and data about criminal convictions.** The Service asks for none and has no field for any. Messages and files are free text, and the Controller decides what its users put there: [THE CONTROLLER WILL NOT USE THE SERVICE FOR SPECIAL CATEGORIES OF DATA / THE CONTROLLER MAY DO SO, AND THE PARTIES HAVE AGREED THE ADDITIONAL MEASURES IN ANNEX 2].

## 5. What the Controller decides, and answers for

5.1 The Controller decides who gets an account and with which role, which rooms exist and who is in them, how long messages are kept, which services its admins connect to a room (bots, incoming and outgoing webhooks), whether a legal hold is set, and what its users are told. It has a legal basis for all of it and has informed the people concerned.

5.2 What a workspace's admins connect to a room is sent to the address they chose. That recipient is the Controller's, not a sub-processor of the Processor.

5.3 The Controller's instructions are this agreement, the Service Agreement, and what its owners and admins do through the Service's own settings. Other instructions are given in writing to [CONTACT].

## 6. The Processor's obligations

The Processor:

(a) **processes the personal data only on the Controller's documented instructions**, including for transfers to a third country, unless Union or Member State law to which the Processor is subject requires otherwise; in that case it tells the Controller before processing, unless that law forbids it. It tells the Controller without delay if it thinks an instruction breaks the law.

(b) **makes sure that the people it lets process the data are bound to confidentiality**, by contract or by law. Reading what users wrote takes access to the database; the Processor uses that access only where the Service Agreement, a request of the Controller, the law, or the investigation of abuse or of a fault requires it, and [KEEPS A NOTE OF EACH TIME].

(c) **takes the measures Article 32 requires.** Annex 2 describes them.

(d) **engages another processor only as section 7 says.**

(e) **helps the Controller answer the requests of data subjects**, as far as it can, by the means in section 8.

(f) **helps the Controller with Articles 32 to 36** - security, breach notification, impact assessments and prior consultation - given what the Processor does and knows. [HELP BEYOND WHAT THE SERVICE ALREADY OFFERS IS CHARGED AT ...].

(g) **deletes or returns all the personal data at the end**, as section 11 says.

(h) **gives the Controller what it needs to show that Article 28 is kept, and allows audits**, as section 10 says.

## 7. Sub-processors

7.1 The Controller gives a general authorisation to engage sub-processors. Those engaged when this agreement is signed are listed in [ANNEX 3 / AT ADDRESS] ([template](sub-processors-template.md)).

7.2 The Processor tells the Controller of any intended addition or replacement at least [30] days before, at [CONTACT]. The Controller may object in that time, for reasons that concern data protection. If the parties find no way around the objection, [THE CONTROLLER MAY END THE SERVICE AGREEMENT FOR THE PART CONCERNED, WITH A REFUND OF WHAT WAS PAID IN ADVANCE FOR THE TIME AFTER].

7.3 The Processor binds each sub-processor to the same data protection obligations as these, in writing, and answers to the Controller for what a sub-processor fails to do.

7.4 The makers of the browsers that carry notifications (the push services in the sub-processor list) are chosen by each user when they turn notifications on in their browser, not by the Processor. [COUNSEL: SAY HERE WHETHER YOU TREAT THEM AS SUB-PROCESSORS.]

## 8. Requests of data subjects

8.1 The Service lets users and the Controller's owners do most of this without asking anybody:

| Right | In the Service |
| --- | --- |
| Access, portability | Each person: *Settings → Your data → Take a copy* downloads everything they wrote, as one file. An owner: the export of the workspace, a zip with its public rooms and the private rooms the owner is in. |
| Rectification | Each person changes their name, address, picture and password in *Settings*, and edits their own messages. |
| Erasure | Each person deletes their own messages, and their account, from *Settings*. An owner or admin deletes any message of the workspace, removes a person, and closes the workspace. Retention (below) deletes by age. |
| Restriction, objection | An owner deactivates or removes a person. [A legal hold keeps what a person wrote from being deleted - *from 0.8*.] |
| Knowing what happened to an account | Each person reads their own recent sign-ins and changes. A workspace's owners read and export its security log, as CSV or JSON. |
| Storage limitation | An owner sets how long messages are kept; past that they are deleted with their files. [From 0.8: a rule for each room and for each kind of content.] |

8.2 What the Service does not do by itself: conversations face to face and between a few people belong to the people in them and are not in an owner's export; what a deleted account said in rooms other people still read stays there, signed "deleted user", until the messages are deleted or retention takes them; backups keep what was deleted until they age out (Annex 2).

8.3 If a data subject writes to the Processor about data the Controller controls, the Processor forwards the request to the Controller within [5] working days and does not answer it itself, unless told to.

8.4 Where the Controller needs something only the Processor can do - a search in the database, a deletion the settings do not offer, a copy from a backup - the Processor does it within [10] working days of a written request. [CHARGES.]

## 9. Personal data breaches

9.1 The Processor tells the Controller of a personal data breach without undue delay after becoming aware of it, and within [48] hours at the latest, at [SECURITY CONTACT].

9.2 It says what it knows then, and the rest as it learns it: what happened and when, which data and roughly how many people and records, the likely consequences, what was done and what will be, and whom to ask.

9.3 It keeps a record of breaches and of what it did about each. The Service's security log (Annex 2) is part of the evidence it preserves.

9.4 Telling the supervisory authority and the data subjects is the Controller's to do. The Processor helps, and tells nobody else unless the law makes it.

## 10. Information and audits

10.1 On request, the Processor gives the Controller what shows that this agreement is kept: this document's annexes, kept current; [CERTIFICATES OR REPORTS, IF ANY]; answers to reasonable written questions, [ONCE A YEAR] and after a breach.

10.2 piazza is free software: its source is public, each release's image is signed and comes with a list of what it contains, and the [privacy page](../../pages/privacy.tsx) of the instance describes what the release keeps. The Processor tells the Controller which release it runs and [WHETHER IT HAS CHANGED THE CODE, AND WHERE THE CHANGES ARE PUBLISHED, AS THE AGPL ASKS].

10.3 Where that is not enough, the Controller, or an auditor it names who is bound to confidentiality and is not a competitor of the Processor, may audit the processing: with [30] days' notice, [ONCE A YEAR] and after a breach, in working hours, without access to other customers' data. [WHO PAYS.]

## 11. Deletion and return

11.1 Before the Service Agreement ends, and for [30] days after, the Controller's owners can take the export of each workspace and each user their own copy.

11.2 After that the Processor closes the Controller's workspaces [AND DELETES ITS USERS' ACCOUNTS], which deletes their rooms, messages and files from the database and from where the files are kept, within [30] days.

11.3 Copies in backups are not edited: they are overwritten or deleted on the schedule in Annex 2, at the latest [N] days after the deletion, and are not restored for any other purpose in the meantime.

11.4 Lines of the security log name people by username and outlive the workspace they are about; they are deleted when they reach the age in Annex 2. [The Processor keeps them as a controller, to keep the Service secure. / COUNSEL TO CONFIRM.]

11.5 Where Union or Member State law requires the Processor to keep some of the data longer, it says which and keeps only that.

11.6 The Processor confirms the deletion in writing on request.

## 12. Transfers to third countries

12.1 The data is stored in [COUNTRY], with [HOSTING PROVIDER]; backups in [COUNTRY].

12.2 The Processor transfers personal data outside the European Economic Area only [NEVER / TO THE COUNTRIES IN THE SUB-PROCESSOR LIST], and only under [AN ADEQUACY DECISION / THE STANDARD CONTRACTUAL CLAUSES OF DECISION (EU) 2021/914, MODULE THREE / ...], with [A TRANSFER IMPACT ASSESSMENT ON REQUEST].

12.3 Notifications to a closed browser go through the browser maker's push service, which may be outside the EEA. What is sent is encrypted for the browser and the service cannot read it; it learns that something was sent to that browser, and when. Users turn this on themselves, one browser at a time. [The Controller may ask for it to be ... / COUNSEL.]

## 13. Liability, law, order

13.1 [LIABILITY: AS IN THE SERVICE AGREEMENT / ...]

13.2 This agreement is governed by the law of [COUNTRY]; the courts of [PLACE] decide disputes about it. [OR AS THE SERVICE AGREEMENT SAYS.]

13.3 If a provision is void the rest stands. Changes are made in writing.

| For the Controller | For the Processor |
| --- | --- |
| [NAME, ROLE] | [NAME, ROLE] |
| [DATE, SIGNATURE] | [DATE, SIGNATURE] |

---

## Annex 1 - The personal data, as the software keeps it

Delete what your release or your configuration does not keep. The instance's `/privacy` page says the same things to users, in their words.

| What | What it is | Notes |
| --- | --- | --- |
| Account | email address, username, name; the password as a salted hash (PBKDF2-SHA256); whether the address was confirmed; the language chosen | |
| Profile | a picture, a status, a few words, if the person fills them in | seen by the people of the same workspace; the email address is not shown to them |
| Membership | the workspaces a person is in and their role; the rooms they are in; for a guest, until when; groups (`@handle`) | |
| Content | messages, what a message said before each edit, files and voice messages, the words read out of pdf, docx and text files for search, reactions, pins, polls and votes, messages scheduled for later | read by whoever may read the room |
| Reading state | what each person has read in each room, the threads they follow, what they kept for later, reminders | |
| What a person set | how each room rings, quiet hours and the place they said they are in, words that call them, the sections of their sidebar | their own only |
| Drafts | what a person started writing and has not sent, words only | their own only; not at all if they keep drafts on the device |
| Sessions | for each browser signed in: what it says it is, the address it last came from, when it signed in and was last used | |
| Second step | the secret shared with an authenticator app, sealed; recovery codes, as hashes | |
| Security log | sign-ins and failed ones, sign-outs, changes of password, address and second step, tokens and webhooks made and used, exports, what owners and admins did; each with the network it came from cut to its /24 or /48, and the browser's family | never a password, a token or a message; [docs](../security-log.md) |
| The workspace's record | who joined, left and was removed, roles, invites, rooms, emoji and groups changed, with names | read by the workspace's admins |
| Invites | the address an invite was sent to, who wrote it, who used it | the link itself only as a hash |
| Push subscriptions | the address the browser's maker gave the browser, and the browser's keys, which are sealed | only for who turned notifications on; forgotten when they turn them off |
| Calls | who started a call, in which room, when it began and ended, how many were in it at most | *if calls are on.* Sound, picture and shared screens go between browsers and never reach the server |
| Bots and webhooks | their names, who made them; tokens and addresses as hashes; what an outgoing webhook signs with, sealed | |
| Imported people | names and addresses in an imported archive, kept as placeholders until claimed | *if a workspace was imported* |
| Identity provider | what the provider says at sign-in: who the person is, their email address | *if a provider is connected* |
| Statistics | counts by day, week and public room; nothing about one person, and nothing where fewer than [3] people wrote | derived, for owners and admins |
| Access log | time, the address cut to its network, method, path without what follows `?`, status, the browser's name | *only if you turned `PIAZZA_ACCESS_LOG` on, or log in a proxy of your own* |

Arriving with 0.8 - keep the lines for what you have enabled:

| What | What it is | Notes |
| --- | --- | --- |
| Passkeys | WebAuthn public keys and the name the person gave each device | *if enabled.* The private key never leaves the person's device |
| Provisioning from an identity provider | identity attributes and group membership sent by the customer's provider over SCIM, SAML or OIDC | *if enabled* |
| End-to-end encrypted direct conversations | each device's public keys, and key material encrypted so that the server cannot use it; the content of those messages, which the server stores and cannot read | *if enabled.* Search, exports made by the server and the Processor's help under section 8 do not reach that content |
| Message reports | who reported which message, the reason they wrote, who handled it and what they decided | |
| Legal holds | who is held, who set the hold, when and why | |
| Personal access tokens | name, scopes, expiry and last use; the token itself only as a hash | |
| Retention rules | the rule for each room and for each kind of content, and who set it | |
| Instance settings | who changed which setting from the admin page, and when | about the Processor's own admins |
| Notification content | each person's choice of what a notification may show | |
| Encrypted files and backups | the same files and dumps, encrypted where they are kept | *if enabled.* A measure more than a category: see Annex 2 |

## Annex 2 - Technical and organisational measures

What the software does is written as fact; check it against your release. What only you know is in brackets.

**Where it runs.** [HOSTING PROVIDER, DATA CENTRE, COUNTRY]. [DEDICATED / VIRTUAL MACHINE.] [DISK ENCRYPTION: YES/NO, HOW.] One instance [FOR THIS CONTROLLER ALONE / SHARED WITH OTHER CUSTOMERS, EACH IN ITS OWN WORKSPACE].

**Who can reach the server.** [NAMES OR ROLES] have shell and database access, by [SSH KEYS, NO PASSWORDS / ...], [WITH A SECOND FACTOR]. [HOW ACCESS IS GIVEN AND TAKEN AWAY.] The instance's admin page counts messages and never shows one: reading content takes database access.

**In transit.** TLS for every connection to the Service: [THE SHIPPED CADDY PROFILE, WHICH OBTAINS AND RENEWS A CERTIFICATE / YOUR OWN PROXY]. Session cookies are marked Secure and HttpOnly. Calls are encrypted between the browsers (DTLS-SRTP); the server relays no media. [A TURN RELAY, IF ANY, SEES ADDRESSES AND VOLUME, NOT CONTENT.]

**At rest.** Passwords are salted PBKDF2-SHA256 hashes. Bot tokens, webhook addresses, invite links, reset and confirmation links and recovery codes are stored only as hashes. What must be read back - the secret of a second step, what an outgoing webhook signs with, the server's web push key and each browser's push keys - is sealed with AES-256-GCM, each value bound to its own column and row, under a key that is in the server's environment and not in the database: a dump or a backup alone does not yield them. Messages and files are [NOT ENCRYPTED BY THE APPLICATION: THEY ARE PROTECTED BY THE DISK ENCRYPTION ABOVE / ENCRYPTED AS 0.8 ALLOWS - SAY HOW YOU CONFIGURED IT]. [END-TO-END ENCRYPTION OF DIRECT CONVERSATIONS, IF ENABLED: THE SERVER CANNOT READ THEM.]

**Who signs in.** Attempt limits on signing in, signing up and resets. A minimum password length of [10] and a refusal of the most common passwords and of ones that contain the username. A second step with an authenticator app, [REQUIRED OF ADMINS / OF EVERYONE / LEFT TO EACH PERSON]. [PASSKEYS.] [SIGN-IN THROUGH THE CONTROLLER'S IDENTITY PROVIDER, WHICH IS THEN THE ONLY WAY IN.] A session ends [14 DAYS] after sign-in [AND AFTER ... UNUSED]; a workspace's owner can ask for shorter. Each person sees the browsers they are signed in with and signs any of them out; a password change signs out all the others.

**Who reads what.** Four roles in a workspace - owner, admin, member, guest - read from the database on every request, never from the cookie. A guest sees the rooms they were let into and the people in them. A file is served only after the same check as the room it was sent in. One workspace's people, rooms and logs are not visible from another.

**The application.** Protection against forged requests on forms and API calls; a strict content security policy; no third-party scripts and no telemetry; files served so that a page cannot run them. The server fetches linked pages and posts to webhooks only at public addresses, [OR NOT AT ALL]. Each release is built by a public workflow after its tests and two vulnerability scans, and its image is signed: [how to verify](../verifying-a-release.md). The Processor runs release [VERSION] and updates within [N DAYS] of a security release.

**Knowing what happened.** The security log (Annex 1) is kept [365] days, read by each person for their own account, by a workspace's owners for their workspace, by the instance's admins for all of it, and exported as CSV or JSON. No address in it is whole. [THE ACCESS LOG: OFF / ON, 30 DAYS.] [MONITORING AND ALERTS.]

**Backups.** A dump of the database and a copy of the files every [NIGHT], [14] kept, [ON THE SAME MACHINE AND AT (OFF-SITE TARGET, COUNTRY)], [ENCRYPTED HOW]. The key to what is sealed is kept apart from the backups. A restore was last tested on [DATE]. A deleted message leaves the last backup after [N] days.

**Keeping less.** A workspace's owner sets how long messages are kept; past that they and their files are deleted. [RULES PER ROOM AND PER KIND - 0.8.] A file uploaded and never sent is removed after a day; drafts after [30] days untouched. [A LEGAL HOLD SUSPENDS DELETION FOR THE PEOPLE IT NAMES, AND SAYS WHO SET IT, WHEN AND WHY - 0.8.]

**Getting it out, and gone.** The account's own copy, the workspace's export, the deletion of an account and the closing of a workspace, as in section 8.

**People.** [CONFIDENTIALITY UNDERTAKINGS, TRAINING, WHO IS RESPONSIBLE FOR DATA PROTECTION, HOW AN INCIDENT IS HANDLED AND BY WHOM.]

## Annex 3 - Sub-processors

[THE LIST, FROM THE [TEMPLATE](sub-processors-template.md), OR THE ADDRESS WHERE IT IS KEPT CURRENT.]
