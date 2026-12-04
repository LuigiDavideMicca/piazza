-- an instance has somebody who runs it: the first account, and whoever that
-- account names. On a database that already has people, the oldest is it
alter table users add column instance_admin boolean not null default false;
update users set instance_admin = true where id = (select min(id) from users);

-- a suspended account signs in nowhere and its sessions are nobody's
alter table users add column suspended_at timestamptz;
alter table users add column email_verified_at timestamptz;

-- the links that arrive by mail: a reset of the password, a confirmation of
-- the address. Only the hash is kept, so a copy of this table opens nothing
create table email_tokens (
    token_hash text primary key,
    user_id    bigint not null references users(id) on delete cascade,
    kind       text not null check (kind in ('reset', 'verify')),
    email      text not null,
    expires_at timestamptz not null,
    used_at    timestamptz,
    created_at timestamptz not null default now()
);
create index email_tokens_user on email_tokens (user_id, kind);

-- a muted room counts what was said and rings for nothing but a mention
alter table channel_members add column muted boolean not null default false;

-- an invite written to an address is sent to it
-- (invites.email has been there, unused, since 0001)

-- what a workspace weighs is summed per channel, and what a person wrote is
-- gathered for their export
create index attachments_channel on attachments (channel_id);
create index memberships_user on memberships (user_id);
create index messages_user on messages (user_id);
