-- 0.8: the identity provider decides who is in (api/directory.go).
--
-- A workspace's admins write rules: somebody the provider puts in a group
-- is let into the workspace with a role, and into rooms. An owner may say
-- the provider decides who is in at all: then somebody it no longer puts
-- in any group of a rule is put away, as a deactivated member is.

-- When the provider last vouched for somebody, and the groups it said they
-- were in. groups is null until a sign-in carried the claim: a provider that
-- sends none decides nothing, and nobody is put away for a claim never sent.
-- Each adds a column with no default to write or a constant one: no row is
-- rewritten.
alter table user_identities add column vouched_at timestamptz not null default now();
alter table user_identities add column groups text[];

-- A rule: a group's name or id, as the provider writes it; the role its
-- people hold here, or none for a rule that only opens rooms to whoever is
-- already in; and the rooms they are let into. Never an owner: ownership is
-- handed over by hand, as an invite never makes one.
create table directory_rules (
    id           bigserial primary key,
    workspace_id bigint not null references workspaces(id) on delete cascade,
    group_name   text not null check (length(group_name) between 1 and 256),
    role         text check (role in ('admin', 'member', 'guest')),
    rooms        bigint[] not null default '{}',
    created_by   bigint references users(id) on delete set null,
    created_at   timestamptz not null default now()
);
create unique index directory_rules_group on directory_rules (workspace_id, lower(group_name));

-- the owner's word that the provider decides who is in: off, as before 0.8
alter table workspaces add column directory_decides boolean not null default false;

-- The rooms a rule let somebody into, so that what the directory gives it
-- takes back, and nothing a person joined by themselves.
create table directory_rooms (
    channel_id bigint not null references channels(id) on delete cascade,
    user_id    bigint not null references users(id) on delete cascade,
    primary key (channel_id, user_id)
);
create index directory_rooms_user on directory_rooms (user_id);

-- The role a rule last gave somebody: an admin a rule made is a member
-- again once no such rule names a group of theirs, and an admin made by
-- hand is not touched. Gone with the membership's workspace or the account.
create table directory_roles (
    workspace_id bigint not null references workspaces(id) on delete cascade,
    user_id      bigint not null references users(id) on delete cascade,
    role         text not null check (role in ('admin', 'member', 'guest')),
    primary key (workspace_id, user_id)
);

-- Somebody the directory put away: "directory", beside the admins'
-- "deactivated". The directory brings back only whom it put away. The table
-- holds the people away from workspaces, a few rows each: read once, as
-- 0038 did when it added "unclaimed".
alter table memberships_away drop constraint memberships_away_why_check;
alter table memberships_away add constraint memberships_away_why_check
    check (why in ('deactivated', 'expired', 'unclaimed', 'directory'));
