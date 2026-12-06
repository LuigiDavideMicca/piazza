-- from here the secrets piazza must read back are kept sealed: the same
-- text columns, holding enc:v1:<key id>:<...> where they held the secret.
-- The key is in the environment (DATA_KEY, or derived from SESSION_SECRET),
-- never here. The rows written before this are sealed by the app as it
-- starts, not by this file: sql has no key.
--
-- Nothing of the schema changes. This is a migration so that a piazza from
-- before it, started on this database, refuses by name instead of reading a
-- sealed value as the secret itself; and so that whoever reads the schema
-- is told what these columns hold.
comment on column users.totp_secret is 'sealed (enc:v1): the secret an authenticator app shares';
comment on column outgoing_hooks.secret is 'sealed (enc:v1): what each post of the hook is signed with';
comment on column instance_secrets.value is 'sealed (enc:v1): what this server keeps for itself';
comment on column push_subscriptions.p256dh is 'sealed (enc:v1): the key a browser gave to be written to with';
comment on column push_subscriptions.auth is 'sealed (enc:v1): the secret a browser gave to be written to with';
