# Signing in with LDAP, Active Directory and SAML

piazza signs people in three ways besides its own passwords, and all three are free, in every
build, with no limit on how many people use them:

- **OpenID Connect**, with any provider that speaks it: [configuration.md](configuration.md#who-may-come-in).
- **SAML 2.0**, with Microsoft Entra ID, Okta, Keycloak, ADFS, Google Workspace, Authentik and any
  other provider that speaks it.
- **LDAP**, against OpenLDAP, Active Directory, FreeIPA, 389 Directory Server: people type the name and
  password they have in the directory, and the directory checks it.

They can be on at the same time. Whichever one somebody comes through, the same rules hold:

- **The account.** The first time, an account is found by the address the provider vouches for, and
  only where that address was *confirmed* here - by the link of a letter, by an invite, by a provider
  before. An address somebody only typed into a form is not enough: whoever typed it is not handed the
  real owner's sign-ins. Where nobody has the address, a new account is made - as `SIGNUPS` and
  `SIGNUP_DOMAINS` allow. From the second time on, the account is found by who the provider says the
  person is (the directory's ID for them, the SAML NameID), whatever address they carry by then.
- **Groups.** What the provider says somebody is in places them in the workspaces whose admins wrote
  rules for those groups: [directory.md](directory.md). A rule acts only on somebody already in the
  workspace, or invited to it.
- **The second step.** `SSO_SECOND_STEP=provider` takes the provider's word that it asked one;
  `SSO_SECOND_STEP=piazza` asks piazza's own code after it.
- **The only door.** `SIGNIN=provider` makes the providers the only way in; a password then signs in only
  the accounts `INSTANCE_ADMINS` names, for the day the providers are down.
- **How long it holds.** `OIDC_RECHECK=12h` (any length from `1h`) signs somebody out everywhere when no
  provider has vouched for them in that time: somebody the directory disabled is out within it.
- **The security log** writes every sign-in through a provider, and every refusal, with the way it came
  (`saml`, `ldap`).

## LDAP and Active Directory

The sign-in page asks for the directory's name and password, with a password of this server folded
under it (or, with `SIGNIN=provider`, only for the instance's admins). piazza finds the person with a
service account, then checks the password by binding as them on a connection of its own. It never
keeps the password, nor a hash of it.

### Active Directory

1. **A service account.** In *Active Directory Users and Computers*, make a user - `svc-piazza` - with a
   long random password that never expires. It needs no rights beyond those of *Domain Users*: reading
   people and groups.
2. **LDAPS.** The domain controllers must offer LDAP over TLS (port 636) with a certificate - from Active
   Directory Certificate Services, or any CA - whose name is the one piazza connects to. Give piazza
   the CA's certificate as a PEM file if the system does not trust it already. `ldap://` with
   StartTLS on port 389 works as well.
3. **`.env`**:

   ```sh
   LDAP_URL=ldaps://dc1.corp.example.com:636
   LDAP_CA_FILE=/run/secrets/corp-ca.pem
   LDAP_BIND_DN=CN=svc-piazza,OU=Service Accounts,DC=corp,DC=example,DC=com
   LDAP_BIND_PASSWORD_FILE=/run/secrets/ldap-password
   LDAP_USER_BASE=OU=Staff,DC=corp,DC=example,DC=com
   # people sign in with their Windows name; disabled accounts are not found at all
   LDAP_USER_FILTER=(&(objectCategory=person)(objectClass=user)(sAMAccountName={username})(!(userAccountControl:1.2.840.113556.1.4.803:=2)))
   LDAP_USERNAME_ATTRIBUTE=sAMAccountName
   LDAP_EMAIL_ATTRIBUTE=mail
   LDAP_NAME_ATTRIBUTE=displayName
   # groups, with groups within groups
   LDAP_GROUP_BASE=OU=Groups,DC=corp,DC=example,DC=com
   LDAP_NESTED_GROUPS=true
   LDAP_NAME=Windows account
   ```

   For the name people type to be their `name@corp.example.com`, use `(userPrincipalName={username})`.
   The ID piazza keeps for each person is their `objectGUID`, which survives a rename or a move.
4. **Restart**, and sign in with a directory account. An account Active Directory has disabled is
   refused even where the filter above is not used: piazza reads `userAccountControl`.

Each name may be tried five times in a quarter of an hour, whatever address the tries come from, and
each address ten times a minute: a guesser here cannot lock people out of the domain by its lockout
policy. Set the domain's lockout threshold above five all the same.

### OpenLDAP

```sh
LDAP_URL=ldaps://ldap.example.com:636
LDAP_CA_FILE=/run/secrets/ldap-ca.pem
LDAP_BIND_DN=cn=piazza,ou=services,dc=example,dc=com
LDAP_BIND_PASSWORD_FILE=/run/secrets/ldap-password
LDAP_USER_BASE=ou=people,dc=example,dc=com
LDAP_USER_FILTER=(&(objectClass=inetOrgPerson)(uid={username}))
# with the memberof overlay
LDAP_GROUP_ATTRIBUTE=memberOf
# or without it: a search of the groups
# LDAP_GROUP_BASE=ou=groups,dc=example,dc=com
# LDAP_GROUP_FILTER=(member={dn})          groupOfNames
# LDAP_GROUP_FILTER=(uniqueMember={dn})    groupOfUniqueNames
# LDAP_GROUP_FILTER=(memberUid={username}) posixGroup
```

The service account needs to read the people under `LDAP_USER_BASE` (their `uid`, `mail`, `cn`,
`entryUUID`, `memberOf`) and the groups. An ACL for it:

```
access to dn.subtree="ou=people,dc=example,dc=com" attrs=uid,mail,cn,entryUUID,memberOf,objectClass
  by dn.exact="cn=piazza,ou=services,dc=example,dc=com" read
```

### Keycloak (LDAP)

Keycloak's own users live in its database, not in LDAP: sign in through Keycloak with SAML or OIDC
(below). Where Keycloak federates an LDAP directory, point piazza at that directory itself, or at
Keycloak - not both, or one person has two ways in that find the same account by its address.

### What it does not do yet

piazza asks the directory at each sign-in, and not between them: somebody removed from the directory
signs in no more, but the browsers they were already signed in with stay so until `OIDC_RECHECK` runs
out, or until an admin suspends the account. Set `OIDC_RECHECK` with LDAP.

## SAML 2.0

piazza is the service provider. Its metadata is at `PUBLIC_URL/api/saml/metadata`; most providers read
it from there. Otherwise:

| What the provider asks | What to give it |
| --- | --- |
| Entity ID / Audience / Identifier | `PUBLIC_URL/api/saml/metadata` |
| Assertion Consumer Service (ACS) / Reply URL / Single sign-on URL | `PUBLIC_URL/api/saml/acs` (HTTP-POST) |
| NameID | persistent, or the address. Not transient |
| Signing | the assertion, or the response, or both; SHA-256 |
| Attributes | the address, the name, and the groups if workspaces are to read them |

And piazza is given the provider's metadata: `SAML_IDP_METADATA_URL` (an `https://` address it reads
when first needed and every day after) or `SAML_IDP_METADATA_FILE`. A key of piazza's own is optional:

```sh
openssl req -x509 -newkey rsa:3072 -nodes -days 1095 -subj "/CN=piazza" -keyout saml-sp.key -out saml-sp.crt
SAML_SP_KEY_FILE=/run/secrets/saml-sp.key
SAML_SP_CERT_FILE=/run/secrets/saml-sp.crt
```

With it, piazza signs its requests and the provider may encrypt its assertions to it. Encrypting them
keeps what they say from the browser that carries them, and from whatever the browser runs.

### Microsoft Entra ID

1. *Entra admin center* → *Enterprise applications* → *New application* → *Create your own
   application* → *Integrate any other application you don't find in the gallery*. Name it piazza.
2. *Single sign-on* → *SAML*. In *Basic SAML Configuration*: *Identifier* `PUBLIC_URL/api/saml/metadata`,
   *Reply URL* `PUBLIC_URL/api/saml/acs`. Or *Upload metadata file* with piazza's metadata.
3. *Attributes & Claims*: the defaults send the address as
   `http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress` and the name as
   `http://schemas.microsoft.com/identity/claims/displayname`, which piazza reads by itself. For groups,
   *Add a group claim*: *Security groups*, or *Groups assigned to the application* (which keeps the
   claim under Entra's limit of 150 groups in a SAML token), sent as *Group ID* or, for groups synced
   from Active Directory, *sAMAccountName*.
4. *SAML Certificates*: copy the *App Federation Metadata Url*.
5. *Users and groups*: assign who may sign in.
6. `.env`:

   ```sh
   SAML_IDP_METADATA_URL=https://login.microsoftonline.com/<tenant>/federationmetadata/2007-06/federationmetadata.xml?appid=<app>
   SAML_NAME=Microsoft
   SAML_GROUPS_ATTRIBUTE=http://schemas.microsoft.com/ws/2008/06/identity/claims/groups
   ```

   With *Token encryption* on, give piazza its key (above) and upload `saml-sp.crt` there.

### Okta

1. *Applications* → *Create App Integration* → *SAML 2.0*. Name it piazza.
2. *Single sign-on URL* `PUBLIC_URL/api/saml/acs`, *Use this for Recipient URL and Destination URL*
   ticked; *Audience URI (SP Entity ID)* `PUBLIC_URL/api/saml/metadata`; *Name ID format*
   `EmailAddress` or `Persistent`; *Application username* `Email`.
3. *Attribute Statements*: `email` → `user.email`, `displayName` → `user.displayName`.
   *Group Attribute Statements*: `groups`, filter *Matches regex* `.*` (or narrower).
4. *Response* and *Assertion Signature*: *Signed*, *RSA-SHA256* (the defaults).
5. Copy the *Metadata URL* from the *Sign On* tab, and assign people or groups.
6. `.env`:

   ```sh
   SAML_IDP_METADATA_URL=https://<org>.okta.com/app/<app-id>/sso/saml/metadata
   SAML_NAME=Okta
   SAML_GROUPS_ATTRIBUTE=groups
   ```

### Keycloak (SAML)

1. In the realm: *Clients* → *Create client* → *SAML*. *Client ID* `PUBLIC_URL/api/saml/metadata`.
   Or *Import client* with piazza's metadata.
2. *Valid redirect URIs* `PUBLIC_URL/api/saml/acs`; *Name ID format* `email` (or `persistent`), *Force
   name ID format* on.
3. *Keys*: *Client signature required* off unless piazza has a key (then import `saml-sp.crt`), and
   *Encrypt assertions* likewise. *Signature and Encryption*: *Sign documents* on **and** *Sign
   assertions* on, *Signature algorithm* RSA_SHA256.
4. *Client scopes* → the client's dedicated scope → *Add mapper*: *User Property* `email` → SAML
   attribute `email`; *User Property* `firstName`/*Javascript* or *User Attribute* for `displayName`;
   *Group list* → attribute `groups`, *Full group path* off.
5. `.env`:

   ```sh
   SAML_IDP_METADATA_URL=https://keycloak.example.com/realms/<realm>/protocol/saml/descriptor
   SAML_NAME=Keycloak
   SAML_GROUPS_ATTRIBUTE=groups
   ```

Keycloak speaks OIDC as well: either is fine, one is enough.

### ADFS and others

ADFS: a *Relying Party Trust* from piazza's metadata URL; claim rules sending *E-Mail-Addresses* as
`E-Mail Address`, *Display-Name* as `Name`, *Token-Groups - Unqualified Names* as `Group`
(`SAML_GROUPS_ATTRIBUTE=http://schemas.xmlsoap.org/claims/Group`), and *Name ID* transformed from the
address. Any provider: the table at the top of this section.

## Security notes

What piazza holds to, so that an operator can check it, and an attacker knows what to expect.

**LDAP**

- The connection is TLS: `ldaps://`, or StartTLS. Plain `ldap://` is refused at boot unless
  `LDAP_INSECURE=true`, which the log names at every start. The directory's certificate is checked, and
  its name against the host of `LDAP_URL`.
- The name typed is escaped as RFC 4515 says before it goes into the filter: `*`, `(`, `)`, `\` and NUL
  find nobody else. A filter that finds two people signs in neither.
- An empty password is refused before the directory is asked. LDAP reads a bind with a name and no
  password as anonymous, and says yes (RFC 4513 §5.1.2): a server that passed it on would let anybody in
  as anybody.
- The password is checked on a connection of its own, closed after; the connections kept for the next
  search are the service account's alone. Every exchange has a time limit, and at most four
  connections are open at once.
- Five tries per name in fifteen minutes, ten per address a minute and sixty an hour. A wrong name and
  a wrong password are one answer.

**SAML**

- An answer is believed only where a signature by one of the provider's certificates covers its one
  assertion - the Response's signature, or the assertion's own - and only what the signature covered is
  read: the signed element is taken out of the document and read alone, so an assertion moved, copied or
  wrapped around the signed one is never what piazza reads (signature wrapping). An answer with more than
  one assertion is refused. This is [gosaml2](https://github.com/russellhaering/gosaml2) and
  [goxmldsig](https://github.com/russellhaering/goxmldsig), maintained, and checked by `govulncheck` in
  every build; piazza's tests and probes try eight ways of wrapping a signature, unsigned answers, other
  keys, SHA-1, other audiences, recipients and issuers, answers out of time, and replays.
- SHA-1 signatures, RSA PKCS#1 v1.5 key transport and triple DES are refused, whatever key made them.
- Audience, recipient, issuer and status are checked; NotBefore and NotOnOrAfter with 90 seconds for
  clocks that disagree.
- Every answer must answer a request piazza made - for this browser. The provider's page posts the answer
  to piazza, where it is checked and kept for five minutes; the browser is then sent on to piazza's own
  address, where its cookie must name the request the answer is for. An answer posted into somebody
  else's browser signs nobody in.
- An assertion is used once: its ID is kept in the database until it runs out, so a restart forgets none.
- A sign-in the provider begins from its portal is refused: it answers no request, and is bound to no
  browser. `SAML_IDP_INITIATED=true` takes it, at that cost.
- The metadata is read over `https://`, or from a file. Plain `http://` is refused unless
  `SAML_METADATA_INSECURE=true`, for a lab.

**Both**

- A provider vouches for an address. piazza links that address to an account that already exists here
  only where the account's address was confirmed; restrict new accounts to the organisation's domains
  with `SIGNUP_DOMAINS`. A provider is trusted with the address it sends: one that lets people choose
  their own address (some directories let people edit `mail`) should not be connected without
  `SIGNUP_DOMAINS`, and not to a server whose accounts already exist.
- Sign-in through LDAP or SAML is offered to tokens never.
