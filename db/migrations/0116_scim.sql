-- 0.8: SCIM, an identity provider telling a workspace who is in it
-- (api/scim.go, RFC 7643 and 7644).

-- The key the provider speaks with, cut by an owner for one workspace. As a
-- bot's, only its SHA-256 is kept.
create table scim_tokens (
    id           bigserial primary key,
    workspace_id bigint not null references workspaces(id) on delete cascade,
    token_hash   text not null unique,
    created_by   bigint references users(id) on delete set null,
    created_at   timestamptz not null default now(),
    last_used_at timestamptz
);
create index scim_tokens_workspace on scim_tokens (workspace_id);

-- A person as the provider knows them in one workspace. id is the name the
-- provider calls them by here, random. What the provider sends of them is
-- kept as it sent it, to be read back: user_name, the address, the name in
-- parts. The account itself is changed only where the directory made it
-- (made): the address of an account somebody already had is never the
-- directory's to change, nor its name.
create table scim_users (
    workspace_id bigint not null references workspaces(id) on delete cascade,
    id           text not null,
    user_id      bigint not null references users(id) on delete cascade,
    external_id  text not null default '' check (length(external_id) <= 256),
    user_name    text not null check (length(user_name) between 1 and 256),
    email        text not null default '' check (length(email) <= 256),
    given_name   text not null default '' check (length(given_name) <= 256),
    family_name  text not null default '' check (length(family_name) <= 256),
    display_name text not null default '' check (length(display_name) <= 256),
    active       boolean not null default true,
    made         boolean not null default false,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now(),
    primary key (workspace_id, id),
    unique (workspace_id, user_id)
);
create unique index scim_users_name on scim_users (workspace_id, lower(user_name));
create index scim_users_external on scim_users (workspace_id, external_id) where external_id <> '';
create index scim_users_user on scim_users (user_id);

-- A group as the provider knows it, kept as a group of the workspace's
-- (user_groups): its people are called with its @handle, and a rule may
-- name it.
create table scim_groups (
    workspace_id bigint not null references workspaces(id) on delete cascade,
    id           text not null,
    group_id     bigint not null unique references user_groups(id) on delete cascade,
    external_id  text not null default '' check (length(external_id) <= 256),
    display_name text not null check (length(display_name) between 1 and 256),
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now(),
    primary key (workspace_id, id)
);
create unique index scim_groups_name on scim_groups (workspace_id, lower(display_name));
