-- 0.8: passkeys. A person keeps one or more, each named, as a second step
-- beside the authenticator app's six digits, and as a sign-in of its own.
--
-- What is kept of a passkey is its public half and nothing that opens
-- anything: the private key never leaves the phone, the computer or the
-- security key that made it. The rows are new tables: nothing that exists
-- is rewritten or locked.

-- The name a person's passkeys know their account by (WebAuthn's user
-- handle): random, made the first time, and the same for every passkey of
-- theirs, so that a device asked to make a second one for the same account
-- replaces its own instead of keeping two. It says nothing of the person.
create table passkey_handles (
    user_id bigint primary key references users(id) on delete cascade,
    handle  bytea not null unique check (length(handle) = 32)
);

create table passkeys (
    id              bigserial primary key,
    user_id         bigint not null references users(id) on delete cascade,
    -- what the authenticator calls it, and what a sign-in names
    credential_id   bytea not null unique check (length(credential_id) between 1 and 1023),
    -- SubjectPublicKeyInfo, and its kind by COSE number: ES256, EdDSA, RS256
    public_key      bytea not null,
    algorithm       integer not null check (algorithm in (-7, -8, -257)),
    -- how many times it said it signed: a count that goes back is a copy
    sign_count      bigint not null default 0 check (sign_count >= 0),
    -- the ways a browser may reach it, handed back as hints
    transports      text[] not null default '{}',
    -- it may be copied to its person's other devices, and it was
    backup_eligible boolean not null default false,
    backed_up       boolean not null default false,
    -- the person's own word for it: "work laptop", "the blue key"
    name            text not null check (char_length(name) between 1 and 60),
    created_at      timestamptz not null default now(),
    last_used_at    timestamptz
);
create index passkeys_user on passkeys (user_id);

-- What a browser was asked to sign, and for what: kept until it is answered
-- or for five minutes, and taken away by the answer, so that one signature
-- is one sign-in. For a passkey being made, the account making it; for a
-- second step, the account whose password (or provider) was right and how
-- it got this far; for a sign-in by passkey alone, nobody yet.
create table passkey_challenges (
    challenge  bytea primary key check (length(challenge) = 32),
    purpose    text not null check (purpose in ('register', 'second-step', 'sign-in')),
    user_id    bigint references users(id) on delete cascade,
    via        text not null default '' check (via in ('', 'password', 'provider')),
    expires_at timestamptz not null
);
create index passkey_challenges_expiry on passkey_challenges (expires_at);
