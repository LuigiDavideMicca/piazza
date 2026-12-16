# Record of processing activities - template

> **This is a template, not legal advice.** Article 30 of the GDPR asks whoever processes personal data to keep a record of it, and to show it to the supervisory authority on request. This is that record for somebody who hosts piazza for other organisations, written from what the software does as of 0.8. Complete it - everything in [SQUARE BRACKETS] is yours to fill or delete - and have your own counsel review it. Whether you must keep one at all (Article 30(5)), and whether you are a controller, a processor or both, is for them to say.
>
> Somebody who hosts piazza for others is usually two things at once, so there are two parts: Part A as a **processor**, for what customers' people write in their workspaces (Article 30(2)); Part B as a **controller**, for the accounts and the security of the instance itself (Article 30(1)). Run piazza only for your own organisation and you need Part B alone, with the content of Part A's Annex moved into it.

Kept by: [NAME, ROLE]. Last reviewed: [DATE]. piazza release: [VERSION].

## Part A - as a processor (Article 30(2))

| | |
| --- | --- |
| **Processor** | [OPERATOR NAME, ADDRESS, CONTACT] |
| **Representative in the EU**, if you are outside it | [NAME, CONTACT / NOT APPLICABLE] |
| **Data protection officer**, if you have one | [NAME, CONTACT / NONE APPOINTED] |
| **Controllers on whose behalf you process** | [EACH CUSTOMER: NAME, ADDRESS, CONTACT, THEIR DPO IF ANY - OR WHERE THE LIST OF CUSTOMERS IS KEPT] |
| **Categories of processing carried out for each** | Hosting a workspace chat: storing, transmitting, displaying, indexing for search, backing up and deleting messages, files, calls' records and the administration data of the customer's workspace. [SUPPORT ON REQUEST.] |
| **Transfers to a third country** | [NONE / WHICH COUNTRY, WHICH RECIPIENT, UNDER WHICH SAFEGUARD]. See the [sub-processor list](sub-processors-template.md) |
| **Security measures** (Article 32(1)) | As in Annex 2 of the [data processing agreement](dpa-template.md): [SUMMARY OR REFERENCE] |

## Part B - as a controller (Article 30(1))

| | |
| --- | --- |
| **Controller** | [OPERATOR NAME, ADDRESS, CONTACT] - the same as `OPERATOR_NAME`, `OPERATOR_EMAIL` and `OPERATOR_COUNTRY` on the instance's `/privacy` page |
| **Joint controller, representative, data protection officer** | [NAMES, CONTACTS / NONE] |

### B.1 Accounts and sign-in

| | |
| --- | --- |
| **Purpose** | Giving people an account and letting them in: sign-up, sign-in, password resets, confirming an address, the second step |
| **Legal basis** | [PERFORMANCE OF A CONTRACT, ART. 6(1)(b) / ...] |
| **Data subjects** | Everybody with an account; people invited by email |
| **Data** | Email address, username, name, password hash, language; the secret of a second step (sealed) and recovery codes (hashed); the browsers signed in, with the address each last came from; [PASSKEYS: PUBLIC KEYS AND DEVICE NAMES - 0.8, IF ENABLED]; [WHAT THE IDENTITY PROVIDER SAYS ABOUT A PERSON, AND THEIR GROUPS - IF CONNECTED]; [PERSONAL ACCESS TOKENS: NAME, SCOPES, EXPIRY, LAST USE, A HASH OF THE TOKEN - 0.8] |
| **Recipients** | [MAIL RELAY, IF CONFIGURED]; [IDENTITY PROVIDER, IF CONFIGURED]; [HOSTING PROVIDER] |
| **Transfers to a third country** | [NONE / ...] |
| **Kept for** | Until the account is deleted, by its person or by an admin. Reset and confirmation links: short lived, single use. Sessions: [14 DAYS] from sign-in [OR ... UNUSED] |

### B.2 Security and abuse

| | |
| --- | --- |
| **Purpose** | Keeping the instance secure, finding out what happened to an account, stopping abuse, answering reports |
| **Legal basis** | [LEGITIMATE INTEREST, ART. 6(1)(f): THE SECURITY OF THE SERVICE / LEGAL OBLIGATION ...] |
| **Data subjects** | Everybody with an account; whoever tries to sign in |
| **Data** | The security log: sign-ins and failed ones, changes to accounts, keys and workspaces, what admins did, with the network cut to /24 or /48 and the browser's family. Attempt counters, in memory only. [THE ACCESS LOG, IF TURNED ON.] [MESSAGE REPORTS: WHO REPORTED WHAT, WHY, WHO HANDLED IT AND HOW - 0.8.] [CHANGES TO INSTANCE SETTINGS: WHO, WHAT, WHEN - 0.8] |
| **Recipients** | The instance's admins: [WHO]. A workspace's owners, for their workspace's lines |
| **Transfers to a third country** | [NONE / ...] |
| **Kept for** | Security log: [365] days (`SECURITY_LOG_DAYS`). Access log: [30 DAYS / NOT KEPT]. [REPORTS: ...] |

### B.3 Notifications

| | |
| --- | --- |
| **Purpose** | Telling people about mentions and messages when they are not looking: by email, and to a closed browser |
| **Legal basis** | [PERFORMANCE OF A CONTRACT / CONSENT FOR BROWSER NOTIFICATIONS, GIVEN IN THE BROWSER] |
| **Data subjects** | People with an account who turned them on, or did not turn the letters off |
| **Data** | Email address; the push address and keys of each browser (the keys sealed); [EACH PERSON'S CHOICE OF WHAT A NOTIFICATION MAY SHOW - 0.8] |
| **Recipients** | [MAIL RELAY]; the push service of the person's browser, which cannot read what it carries |
| **Transfers to a third country** | [THE PUSH SERVICES MAY BE OUTSIDE THE EEA: SAFEGUARD, OR COUNSEL'S VIEW] |
| **Kept for** | Until notifications are turned off, or the account is deleted |

### B.4 Backups

| | |
| --- | --- |
| **Purpose** | Being able to restore the instance after a fault |
| **Legal basis** | [LEGITIMATE INTEREST / ART. 32] |
| **Data** | Everything in the database and the files, [ENCRYPTED: HOW] |
| **Recipients** | [OFF-SITE BACKUP TARGET, IF ANY] |
| **Kept for** | [14] nightly copies; a deleted item leaves the last of them after [N] days |

### B.5 Legal holds *(0.8, if used)*

| | |
| --- | --- |
| **Purpose** | Keeping what a person wrote from being deleted while a dispute or an investigation lasts |
| **Legal basis** | [LEGAL OBLIGATION / LEGITIMATE INTEREST: ESTABLISHING OR DEFENDING LEGAL CLAIMS] - [OR THIS IS THE CUSTOMER'S PROCESSING, AND BELONGS IN PART A] |
| **Data** | Who is held, who set the hold, when and why; and the content the hold keeps |
| **Kept for** | Until the hold is lifted; then the ordinary retention applies again |

### B.6 [ANYTHING ELSE YOU DO WITH THE DATA]

[BILLING, SUPPORT TICKETS, A NEWSLETTER: NOT PIAZZA'S, BUT YOURS TO RECORD.]

### Security measures, for all of Part B (Article 32(1))

As in Annex 2 of the [data processing agreement](dpa-template.md): [SUMMARY OR REFERENCE].
