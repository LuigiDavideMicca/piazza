-- 0.4: what is not a person and still speaks in a room

-- a bot is an account of one workspace that nobody signs in to: it is who
-- a message written by a token, or by a webhook, is from
alter table users add column bot_of bigint references workspaces(id) on delete cascade;

-- a key a script speaks with, as its bot. Only its hash is kept
create table api_tokens (
    id           bigserial primary key,
    user_id      bigint not null references users(id) on delete cascade,
    workspace_id bigint not null references workspaces(id) on delete cascade,
    token_hash   text not null unique,
    created_by   bigint references users(id) on delete set null,
    created_at   timestamptz not null default now(),
    last_used_at timestamptz
);
create index api_tokens_user on api_tokens (user_id);

-- an address that writes in one room when something is posted to it
create table webhooks (
    id           bigserial primary key,
    workspace_id bigint not null references workspaces(id) on delete cascade,
    channel_id   bigint not null references channels(id) on delete cascade,
    user_id      bigint not null references users(id) on delete cascade,
    token_hash   text not null unique,
    created_by   bigint references users(id) on delete set null,
    created_at   timestamptz not null default now(),
    last_used_at timestamptz
);

-- an address piazza posts to when something is said in a room: every
-- message, or the ones that begin with a word
create table outgoing_hooks (
    id           bigserial primary key,
    workspace_id bigint not null references workspaces(id) on delete cascade,
    channel_id   bigint not null references channels(id) on delete cascade,
    user_id      bigint not null references users(id) on delete cascade,
    url          text not null,
    secret       text not null,
    trigger      text not null default '',
    created_by   bigint references users(id) on delete set null,
    created_at   timestamptz not null default now(),
    last_status  int not null default 0,
    last_at      timestamptz,
    failures     int not null default 0
);
create index outgoing_hooks_channel on outgoing_hooks (channel_id);
