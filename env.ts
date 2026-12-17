import { defineEnv } from "borgo-framework";

// the app's declared environment: validated before the server binds, typed at
// the call site. server values stay on this machine; client values carry the
// BORGO_PUBLIC_ prefix and ride into the bundle through the build's define -
// explicit and allowlisted, never by osmosis.
//
// everything an operator may want to turn is a server value on purpose: a
// client value is frozen when the image is built, and an image people pull
// must be configurable by whoever runs it. docs/configuration.md is the
// reference for each of these.
export const env = defineEnv({
  server: {
    // mirrors the rule borgo.Serve enforces on the go half: unset boots with
    // a warning there (sessions then fail per request), set but short is
    // refused at boot. try: openssl rand -base64 32
    SESSION_SECRET: {
      optional: true,
      validate: (raw) => {
        if (raw.length < 32) throw new Error("expected at least 32 characters");
        return raw;
      },
    },
    // the key the secrets kept in the database are sealed with (sealed/):
    // 32 bytes or more, in hex or base64. try: openssl rand -base64 32.
    // Unset, the key is derived from SESSION_SECRET. The go half reads both
    // of these itself and refuses a short or malformed one at boot; they are
    // declared here so that every variable is. The second is the keys that
    // sealed before, comma separated: they still open, and never seal
    DATA_KEY: { optional: true },
    DATA_KEY_PREVIOUS: { optional: true },
    // the key in a file instead - a secret mounted into the container, out
    // of the environment: its first line is the key, the lines after it the
    // ones before. With a DATA_KEY, from either, the files are sealed where
    // they are kept too (docs/files-at-rest.md). Both set is refused
    DATA_KEY_FILE: { optional: true },
    // how deploy/backup.sh seals a backup before it is written: public keys
    // (`piazza backup-key` makes one), or a file whose first line is a
    // passphrase. Read by `piazza backup-seal`, never by the server
    BACKUP_RECIPIENTS: { optional: true },
    BACKUP_PASSPHRASE_FILE: { optional: true },
    // read by the go half too, from env/env.gen.go: one contract, refused in
    // the same words on both sides (F4, closed on 0.30)
    DATABASE_URL: { type: "url" },
    // where attachments are stored: a volume in production
    UPLOAD_DIR: { default: "uploads" },
    // where the files go: "disk" (UPLOAD_DIR) or "s3", a bucket of any
    // service that speaks S3. The bucket stays private: piazza streams every
    // file itself, after the same check as on the disk. With "s3" the first
    // four below are needed, and a boot without one of them is refused
    STORAGE: { default: "disk" },
    // the service's address, without the bucket: https://s3.eu-central-1.amazonaws.com
    S3_ENDPOINT: { optional: true },
    S3_BUCKET: { optional: true },
    S3_ACCESS_KEY_ID: { optional: true },
    S3_SECRET_ACCESS_KEY: { optional: true },
    S3_REGION: { default: "us-east-1" },
    // a folder of the bucket for piazza's files, when it holds other things
    S3_PREFIX: { optional: true },
    // the bucket in the path rather than in the host name: MinIO, Garage
    // and most services that are not AWS want true
    S3_PATH_STYLE: { type: "boolean", default: false },
    // gif search is off without a key: https://developers.giphy.com. Only
    // the server talks to giphy; browsers get the pictures from this app
    GIPHY_API_KEY: { optional: true },
    GIPHY_API_URL: { type: "url", default: "https://api.giphy.com" },
    GIPHY_MEDIA_URL: { type: "url", default: "https://media.giphy.com/media" },

    // -- the instance ------------------------------------------------------
    // the address people reach this instance at, with its scheme and no
    // trailing slash: https://chat.example.com. Links in emails are built
    // from it and from nothing a request says, so mail stays off without it
    PUBLIC_URL: { type: "url", optional: true },
    // who may create an account: "open" (anybody), "invite" (only the holder
    // of an invite link) or "closed" (nobody). The first account of an empty
    // instance is always let in, and it is the instance's admin
    SIGNUPS: { default: "open" },
    // who may open a workspace: "anyone" signed in, or instance "admins" only
    WORKSPACE_CREATION: { default: "anyone" },
    // who may bring a workspace in from an archive - piazza's own or Slack's
    // export: instance "admins" only, or whoever may open a workspace
    // ("creators"). An admin's import finds the people it names among the
    // accounts here by their address; anybody else's makes an account to be
    // claimed for each of them but the one importing
    WORKSPACE_IMPORT: { default: "admins" },
    // usernames, comma separated, who are instance admins beside the first
    // account: they reach /admin
    INSTANCE_ADMINS: { optional: true },
    // who runs this instance, for the privacy and terms pages and for the
    // "write to" links: a name, an address people can write to, a country
    OPERATOR_NAME: { optional: true },
    OPERATOR_EMAIL: { optional: true },
    OPERATOR_COUNTRY: { optional: true },
    // true on an instance open to the public: the landing page then says
    // what the free plan holds and whom to write to for more
    HOSTED: { type: "boolean", default: false },
    // sign-in through an identity provider that speaks OpenID Connect: on
    // when the first three are set, with PUBLIC_URL. The provider is told to
    // send people back to PUBLIC_URL/api/sso/callback
    OIDC_ISSUER: { optional: true },
    OIDC_CLIENT_ID: { optional: true },
    OIDC_CLIENT_SECRET: { optional: true },
    // what the button says: "Continue with <this>"
    OIDC_NAME: { default: "single sign-on" },
    // what else is asked of the provider beside "openid email profile",
    // separated by spaces: "groups" for a provider that sends them only
    // when asked (Okta)
    OIDC_SCOPES: { optional: true },
    // the claim of the provider's token that says which groups somebody is
    // in: "groups", "roles", or a path into an object, "realm_access.roles".
    // Unset, piazza reads no groups, and a workspace's rules let nobody in
    // at a sign-in. Set, the provider's groups are trusted to place people
    // in the workspaces whose admins wrote rules for them
    OIDC_GROUPS_CLAIM: { optional: true },
    // how long the provider's word that somebody may come in holds: past
    // it, an account that came through the provider is signed out
    // everywhere, its tokens of its own open nothing, until the provider
    // vouches for it again. "off", or a number and h or d: "12h", "7d"
    OIDC_RECHECK: { default: "off" },
    // a workspace's owner may connect its identity provider over SCIM 2.0:
    // "on" or "off"
    SCIM: { default: "off" },
    // sign-in against an LDAP directory or Active Directory, with the name
    // and password people have there: on when LDAP_URL and LDAP_USER_BASE
    // are set. ldaps://host:636, or ldap://host:389 with LDAP_STARTTLS=true;
    // plain ldap:// is refused unless LDAP_INSECURE=true, for a lab, since
    // the password would cross the network as it was typed.
    // docs/ldap-and-saml.md
    LDAP_URL: { optional: true },
    LDAP_STARTTLS: { type: "boolean", default: false },
    LDAP_INSECURE: { type: "boolean", default: false },
    // a PEM file of the CA that signed the directory's certificate, where
    // the system does not trust it already
    LDAP_CA_FILE: { optional: true },
    // the service account people are searched for with, and its password,
    // or a file holding it. Unset, the search is anonymous
    LDAP_BIND_DN: { optional: true },
    LDAP_BIND_PASSWORD: { optional: true },
    LDAP_BIND_PASSWORD_FILE: { optional: true },
    // where people are, and how one is found by the name typed, written
    // {username}: "(uid={username})", "(sAMAccountName={username})"
    LDAP_USER_BASE: { optional: true },
    LDAP_USER_FILTER: { default: "(uid={username})" },
    // the attributes read: the name, the address, the name shown, and what
    // stays the same when somebody is renamed (unset: entryUUID, objectGUID,
    // ipaUniqueID or nsUniqueId, whichever the directory has)
    LDAP_USERNAME_ATTRIBUTE: { default: "uid" },
    LDAP_EMAIL_ATTRIBUTE: { default: "mail" },
    LDAP_NAME_ATTRIBUTE: { default: "cn" },
    LDAP_ID_ATTRIBUTE: { optional: true },
    // the groups a workspace's rules read: the attribute that lists them on
    // the person ("memberOf"), and/or a search under LDAP_GROUP_BASE by
    // LDAP_GROUP_FILTER, {dn} the person's DN: "(member={dn})". With
    // LDAP_NESTED_GROUPS=true (Active Directory), groups within groups count.
    // A group is named to the rules by its "cn", or by its whole "dn"
    LDAP_GROUP_ATTRIBUTE: { optional: true },
    LDAP_GROUP_BASE: { optional: true },
    LDAP_GROUP_FILTER: { optional: true },
    LDAP_NESTED_GROUPS: { type: "boolean", default: false },
    LDAP_GROUP_NAME: { default: "cn" },
    // what the sign-in page calls the directory's accounts
    LDAP_NAME: { default: "directory account" },
    // sign-in through a SAML 2.0 identity provider: on when its metadata is
    // named, by a URL (https) or a file, with PUBLIC_URL. The provider reads
    // piazza's own metadata at PUBLIC_URL/api/saml/metadata
    SAML_IDP_METADATA_URL: { optional: true },
    SAML_IDP_METADATA_FILE: { optional: true },
    // the metadata URL may be plain http: a lab only
    SAML_METADATA_INSECURE: { type: "boolean", default: false },
    // piazza's key and certificate (PEM files): requests are signed with
    // it, and the provider may encrypt its assertions to it. Optional
    SAML_SP_KEY_FILE: { optional: true },
    SAML_SP_CERT_FILE: { optional: true },
    // what the button says: "Continue with <this>"
    SAML_NAME: { default: "SAML single sign-on" },
    // the attributes read, each a name or a comma separated list of names
    // tried in turn. Unset, the usual names of Entra ID, Okta, Keycloak and
    // ADFS are tried. Groups are read only where SAML_GROUPS_ATTRIBUTE is set
    SAML_EMAIL_ATTRIBUTE: { optional: true },
    SAML_NAME_ATTRIBUTE: { optional: true },
    SAML_GROUPS_ATTRIBUTE: { optional: true },
    // a sign-in the provider begins, from its own portal, with no request of
    // piazza's to answer: off, since such an answer is bound to no browser
    SAML_IDP_INITIATED: { type: "boolean", default: false },
    // comma separated: the domains an email address must be at for a new
    // account, by password or through the provider. Unset, any
    SIGNUP_DOMAINS: { optional: true },
    // who must have a second step at sign-in: "off" (nobody must: each
    // account decides for itself), instance "admins", or "everyone". An
    // account it asks and that has none signs in and is taken to set one
    // up: until it has, nothing else is open to it
    REQUIRE_TWO_STEP: { default: "off" },
    // whose the second step is for somebody who came through the identity
    // provider: the "provider"'s, and piazza asks nothing more, or
    // "piazza"'s, which then asks its own code after the provider and holds
    // those accounts to REQUIRE_TWO_STEP like the others
    SSO_SECOND_STEP: { default: "provider" },
    // what opens the door: "password" (and the identity provider, where one
    // is set) or the "provider" only. With "provider" a password signs
    // nobody in, makes no account and is not reset, except for the accounts
    // named in INSTANCE_ADMINS: the way in when the provider is down
    SIGNIN: { default: "password" },
    // what a passkey may do at the door: "sign-in" (by itself, with the
    // PIN or fingerprint its device asks, or as the second step after a
    // password) or "second-step" (only after the password, never instead)
    PASSKEYS: { default: "sign-in" },
    // how long a browser stays signed in from the moment it signed in, and
    // how long it may sit unused before it is signed out ("off": no limit).
    // A number and m, h or d: "30m", "12h", "14d". A workspace's owner may
    // ask for less, never for more
    SESSION_LIFETIME: { default: "14d" },
    SESSION_IDLE: { default: "off" },
    // the fewest characters a new password may have, 8 to 128. A password
    // set before it was raised goes on working
    PASSWORD_MIN_LENGTH: { type: "number", default: 10 },
    // where an outgoing webhook may post: "public" addresses only, "any"
    // address (for a server that belongs to the organisation whose services
    // it calls), or "off"
    OUTGOING_HOOKS: { default: "public" },
    // the card under a link is read by this server from the page linked.
    // false, and the server makes no request a message asked for
    LINK_PREVIEWS: { type: "boolean", default: true },

    // -- calls -----------------------------------------------------------------
    // voice, video and a shared screen, between the browsers of the people
    // in a room: "on" or "off". The server introduces them and carries
    // nothing of what they say
    VOICE: { default: "on" },
    // how many people one call holds, 2 to 12. Every browser sends to every
    // other; a larger call needs a media server, which piazza does not have
    VOICE_MAX: { type: "number", default: 6 },
    // comma separated, stun:host:port. Empty, and no browser asks anybody
    // outside the call for its address: a STUN server learns the address
    // of everybody who calls, so naming one is the operator's decision
    VOICE_STUN_URLS: { optional: true },
    // a relay of your own, for calls across networks that will not connect
    // directly: comma separated, turn:host:port or turns:host:port, and the
    // secret it shares with piazza (coturn's static-auth-secret). Browsers
    // get a credential made from the secret that lasts six hours, never
    // the secret
    VOICE_TURN_URLS: { optional: true },
    VOICE_TURN_SECRET: { optional: true },

    // -- voice messages ------------------------------------------------------
    // a message said into the microphone and sent as a recording: "on" or
    // "off". Off, nobody sees the microphone in the composer, and the api
    // takes no recording. One already sent stays, and plays
    VOICE_MESSAGES: { default: "on" },
    // the longest a recording may be, in seconds, 10 to 1800. Its bytes
    // are held to MAX_UPLOAD_MB as well, like any file
    VOICE_MESSAGE_SECONDS: { type: "number", default: 300 },

    // -- what is inside files -----------------------------------------------
    // the words of a pdf, a docx and a text file are read by this server,
    // in the background and in pure Go, so that search finds the file by
    // them: "on" or "off". Off, no file is read, and what had been read is
    // forgotten at the next start
    FILE_SEARCH: { default: "on" },

    // -- mail ----------------------------------------------------------------
    // any smtp relay: password resets, address confirmation and invites by
    // email are on when SMTP_HOST, MAIL_FROM and PUBLIC_URL are all set.
    // Port 465 speaks tls from the first byte, any other upgrades with
    // STARTTLS when the relay offers it
    SMTP_HOST: { optional: true },
    SMTP_PORT: { type: "port", default: 587 },
    SMTP_USERNAME: { optional: true },
    SMTP_PASSWORD: { optional: true },
    // "piazza <chat@example.com>" or a bare address
    MAIL_FROM: { optional: true },

    // -- limits: 0 means no limit ---------------------------------------------
    // megabytes one file may weigh. Above 30, raise BORGO_MAX_BODY with it
    MAX_UPLOAD_MB: { type: "number", default: 25 },
    // megabytes of files one workspace may keep
    MAX_STORAGE_MB: { type: "number", default: 0 },
    // megabytes of files one account may upload in a day, across every
    // workspace it is in, sent or not: what one person can put on the disk
    MAX_UPLOAD_DAY_MB: { type: "number", default: 2048 },
    // megabytes the disk under UPLOAD_DIR keeps free: below it no file,
    // face, emoji or archive is taken, so that the database beside it does
    // not run out of room. 0 turns the floor off
    DISK_FREE_MIN_MB: { type: "number", default: 1024 },
    // workspaces one person may own
    MAX_WORKSPACES_PER_USER: { type: "number", default: 0 },
    // people in one workspace
    MAX_MEMBERS: { type: "number", default: 0 },
    // megabytes an archive brought in may weigh, as it is uploaded: what it
    // unpacks to is held to ten times this
    IMPORT_MAX_MB: { type: "number", default: 1024 },
    // the app's own attempt limits on signing up, signing in, resets,
    // messages and uploads. Off only for tests: a proxy does not know a
    // person from an address
    RATE_LIMITS: { type: "boolean", default: true },

    // -- the security log ----------------------------------------------------
    // days a line of the security log is kept: sign-ins, failed ones, keys
    // made and used, what admins did. 0 keeps every line; 1 to 3650 otherwise
    SECURITY_LOG_DAYS: { type: "number", default: 365 },

    // -- what a person writes, and what admins read of it ----------------------
    // days a draft kept on the server for its writer - the words half
    // written in a room, so they follow them to another device - lasts
    // untouched before it is let go of: 1 to 365
    DRAFT_DAYS: { type: "number", default: 30 },
    // the smallest count the statistics of a workspace show: anything below
    // it, in a room or on a day, is shown as "fewer than", so that nobody
    // can be picked out of a number. 3 to 100
    STATS_MIN_COUNT: { type: "number", default: 3 },

    // -- what leaves the server about a message ---------------------------------
    // the most a notification - a note to a closed browser, a letter about a
    // mention - may say on this instance: full (who, where and the first
    // words), sender (who and where, nothing of what was said) or hidden
    // (that something waits). A workspace and a person may choose less, never more
    NOTIFY_DETAIL_MAX: { default: "full" },

    // -- 0.8: tokens of one's own, reports, retention, notices ---------------------
    // a member may cut a token of their own, to run a script as themselves
    // in one workspace: "on" or "off". Off, the ones already made open nothing
    PERSONAL_TOKENS: { default: "on" },
    // a member may report a message to the admins of its workspace: "on" or "off"
    MESSAGE_REPORTS: { default: "on" },
    // days a new workspace keeps what is said in it, until its owner decides
    // otherwise: 0 keeps everything, as before 0.8
    RETENTION_DEFAULT_DAYS: { type: "number", default: 0 },
    // where anybody writes about something on this server that is against
    // the law: an email address or an https:// page. Shown on the terms
    // page and wherever a message is reported. Unset, it is OPERATOR_EMAIL
    REPORT_CONTACT: { optional: true },
    // what the accessibility page says of this server: "unassessed" (nobody
    // has checked it yet), "partial" or "full" conformance to WCAG 2.1 AA,
    // and, in a few sentences, what is known not to work yet
    ACCESSIBILITY_STATUS: { default: "unassessed" },
    ACCESSIBILITY_NOTES: { optional: true },

    // -- 0.9: the demo -----------------------------------------------------------
    // "on": a workspace of a made-up company, and "Try the demo" on the landing,
    // which lets anybody in for a while with no address and no password. It is
    // wiped and made again every night. "off", as shipped, and nothing of it
    // exists: turned off, what was there goes at the next start. docs/demo.md
    DEMO: { default: "off" },
    // how many visitors of the demo may be in it at once: 1 to 1000
    DEMO_VISITORS: { type: "number", default: 100 },
    // the largest file a visitor of the demo may send, in KB: 0 sends none
    DEMO_UPLOAD_KB: { type: "number", default: 512 },
  },
  client: {
    BORGO_PUBLIC_APP_NAME: { default: "piazza" },
  },
});
