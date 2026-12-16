# Sub-processors - template

> **This is a template, not legal advice.** It is the list a customer asks for with a [data processing agreement](dpa-template.md): who else, besides you, touches their data. Complete it - everything in [SQUARE BRACKETS] is yours to fill or delete - and have your own counsel review it, including the question of who on it is a sub-processor in the law's sense and who is not.

**piazza itself sends nothing to anybody by default.** No telemetry, no analytics, no third-party scripts, no fonts or pictures from somebody else's server. As it ships, the only machines involved are the one it runs on and the browsers of the people who use it. Every row below exists only if you configured the thing it names: **delete the rows you did not configure**, and add whatever you put around piazza that it does not know about - a CDN or a proxy in front, an error tracker, a monitoring service, a support desk.

Last changed: [DATE]. Changes are announced [30] days before at [ADDRESS / BY EMAIL TO ...], as the agreement says.

| Name | Purpose | Data | Location | Transfer mechanism | Since |
| --- | --- | --- | --- | --- | --- |
| [HOSTING PROVIDER] | The machine piazza and its database run on. *Always, unless the machine is your own.* | Everything: the database, the files, the logs | [COUNTRY, DATA CENTRE] | [NONE NEEDED: EEA / ADEQUACY / SCCs] | [DATE] |
| [OBJECT STORAGE PROVIDER] | Where the files are kept. *Only if you configured it: `STORAGE=s3`.* | Files, voice messages, profile pictures and the small copies of pictures; workspace archives while they wait. Not the database | [COUNTRY, REGION OF THE BUCKET] | [...] | [DATE] |
| [SMTP RELAY] | Delivers the letters the server sends. *Only if you configured it: `SMTP_HOST`.* | The recipient's address and the letter: confirmations, password resets, invites, a mention or message missed, the day's letter. A letter about a message [CONTAINS / DOES NOT CONTAIN] its words | [COUNTRY] | [...] | [DATE] |
| [BACKUP TARGET] | Keeps the backups off the machine. *Only if you configured it: `backup.sh remote:...`, or a copy of your own.* | The dump of the database and the tarball of the files, [ENCRYPTED BEFORE THEY LEAVE / AS THEY ARE] | [COUNTRY] | [...] | [DATE] |
| [IDENTITY PROVIDER] | Signs people in. *Only if you configured it: `OIDC_ISSUER`; from 0.8 also SAML and SCIM, if enabled.* | It tells the server who a person is and their email address [AND, WITH PROVISIONING, THEIR ATTRIBUTES AND GROUPS]; it learns that the person signed in here | [COUNTRY] | [...] | [DATE] |
| [STUN SERVER] | Tells a browser joining a call which address it is seen at. *Only if you configured it: `VOICE_STUN_URLS`, and the server is not your own.* | The network address of each person who joins a call. Nothing of the call | [COUNTRY] | [...] | [DATE] |
| [TURN RELAY] | Carries calls between browsers that cannot reach each other. *Only if you configured it: `VOICE_TURN_URLS`, and the relay is not your own (the shipped `voice` profile runs one on your machine).* | The addresses of the browsers and how much passes between them. What passes is encrypted between the browsers: the relay cannot hear or see it | [COUNTRY] | [...] | [DATE] |
| GIPHY ([LEGAL ENTITY]) | Answers gif searches. *Only if you configured it: `GIPHY_API_KEY`.* | The words searched, from the server's address. Only the server talks to GIPHY, never a person's browser: it does not learn who searched. A gif that is picked is fetched by the server and stored as a file of piazza's own | United States | [...] | [DATE] |
| Browser push services: Google (FCM), Mozilla, Apple, Microsoft | Carry a notification to a browser with no tab open. *Reached only for a person who turned notifications on, and only the service of that person's browser.* | That something was sent to that browser, when, and its size. The content is encrypted to the browser and the service cannot read it. The server gives the service `OPERATOR_EMAIL` as its contact | Where each of them operates, the United States included | [...] | [DATE] |

## Who is not on this list, and why

- **The identity provider, when it is the customer's own.** A customer who signs its people in through its own Google Workspace, Entra, Okta or Keycloak chose that provider itself: it is theirs, not your sub-processor. Keep the row only for a provider you supply.
- **The push services.** They are chosen by each person's browser, not by you, and reached only after that person says yes. Whether that makes them your sub-processors is a question for your counsel; they are listed so that the customer sees them either way. [From 0.8 each person chooses what a notification may show.]
- **What a workspace's admins connect to a room.** A bot or an outgoing webhook sends what is said in its room to the address the customer's admin chose. That recipient is the customer's. `OUTGOING_HOOKS=off` if you would rather no workspace could.
- **The pages messages link to.** The server reads a linked page once, to show its title under the link. The site sees a request from the server and nothing about any person. `LINK_PREVIEWS=false` stops it.
- **Other people in a call.** Their browsers receive each other's network addresses, as any direct call needs.
- **GitHub.** The image is pulled from its registry when you install or update. No data of your users goes there.
