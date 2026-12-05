-- 0.4: how a room behaves for one person, who may speak in it, and who is
-- called by one name

alter table channel_members add column starred boolean not null default false;
-- 'all' rings for everything, 'mentions' only where one is named (what
-- "muted" was), 'nothing' not even then
alter table channel_members add column notify text not null default 'all' check (notify in ('all', 'mentions', 'nothing'));
update channel_members set notify = 'mentions' where muted;

-- a room where only its keepers speak: announcements
alter table channels add column posting text not null default 'everyone' check (posting in ('everyone', 'admins'));

-- a status that ends by itself, and the hours a person is not to be rung
alter table users add column status_until timestamptz;
alter table users add column timezone text not null default '';
alter table users add column dnd_from smallint check (dnd_from between 0 and 1439);
alter table users add column dnd_to smallint check (dnd_to between 0 and 1439);
alter table users add column dnd_until timestamptz;

create table user_groups (
    id           bigserial primary key,
    workspace_id bigint not null references workspaces(id) on delete cascade,
    handle       text not null,
    name         text not null,
    created_by   bigint references users(id) on delete set null,
    created_at   timestamptz not null default now(),
    unique (workspace_id, handle)
);
create table user_group_members (
    group_id bigint not null references user_groups(id) on delete cascade,
    user_id  bigint not null references users(id) on delete cascade,
    primary key (group_id, user_id)
);
create index user_group_members_user on user_group_members (user_id);
