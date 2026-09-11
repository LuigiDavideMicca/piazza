create table users (
    id          bigserial primary key,
    email       text not null unique,
    username    text not null unique,
    display_name text not null,
    hash        text not null,
    created_at  timestamptz not null default now()
);

create table workspaces (
    id         bigserial primary key,
    slug       text not null unique,
    name       text not null,
    created_at timestamptz not null default now()
);

-- the permission level lives here, not on the user: the same person is an
-- owner of one workspace and a guest in another
create table memberships (
    workspace_id bigint not null references workspaces(id) on delete cascade,
    user_id      bigint not null references users(id) on delete cascade,
    role         text not null check (role in ('owner', 'admin', 'member', 'guest')),
    created_at   timestamptz not null default now(),
    primary key (workspace_id, user_id)
);

create table channels (
    id           bigserial primary key,
    workspace_id bigint not null references workspaces(id) on delete cascade,
    slug         text not null,
    name         text not null,
    kind         text not null check (kind in ('public', 'private', 'dm')),
    created_by   bigint references users(id) on delete set null,
    archived_at  timestamptz,
    created_at   timestamptz not null default now(),
    unique (workspace_id, slug)
);

-- membership of a private channel or a dm; a public channel needs no row to
-- be readable, only to be tracked for unread counts
create table channel_members (
    channel_id   bigint not null references channels(id) on delete cascade,
    user_id      bigint not null references users(id) on delete cascade,
    last_read_at timestamptz not null default 'epoch',
    created_at   timestamptz not null default now(),
    primary key (channel_id, user_id)
);

create table messages (
    id         bigserial primary key,
    channel_id bigint not null references channels(id) on delete cascade,
    user_id    bigint references users(id) on delete set null,
    body       text not null,
    created_at timestamptz not null default now(),
    edited_at  timestamptz,
    deleted_at timestamptz
);

create index messages_channel_created on messages (channel_id, created_at desc);

create table invites (
    token        text primary key,
    workspace_id bigint not null references workspaces(id) on delete cascade,
    role         text not null check (role in ('admin', 'member', 'guest')),
    email        text,
    created_by   bigint references users(id) on delete set null,
    expires_at   timestamptz not null,
    used_at      timestamptz,
    used_by      bigint references users(id) on delete set null
);
