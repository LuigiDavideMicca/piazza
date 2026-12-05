-- 0.4: a second step at the door, and the browsers that are signed in

-- one row for each browser a person is signed in with, kept so that they
-- can see them and close one: the cookie itself stays what proves who it is
create table sessions (
    id           text primary key,
    user_id      bigint not null references users(id) on delete cascade,
    created_at   timestamptz not null default now(),
    last_seen_at timestamptz not null default now(),
    user_agent   text not null default '',
    ip           text not null default '',
    revoked_at   timestamptz
);
create index sessions_user on sessions (user_id, last_seen_at desc);

-- the secret an authenticator app shares, in use once enabled_at is set;
-- totp_last is the thirty seconds a code was last accepted for, so the same
-- six digits are not taken twice
alter table users add column totp_secret text;
alter table users add column totp_enabled_at timestamptz;
alter table users add column totp_last bigint not null default 0;

-- for the day the phone is lost: each works once, and only its hash is kept
create table recovery_codes (
    user_id bigint not null references users(id) on delete cascade,
    hash    text not null,
    primary key (user_id, hash)
);
