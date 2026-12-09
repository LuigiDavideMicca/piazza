-- 0.8: how long things are kept, by room and by kind, and what suspends it.
--
-- Until now a workspace had one number, retention_days. It stays, as the
-- rule for the rooms; beside it:
--
--   channels.retention_days       a room's own rule: null follows the
--                                 workspace, 0 keeps everything said in it
--   workspaces.retention_dm_days  conversations between people: null follows
--                                 the rooms' rule, 0 keeps everything
--   workspaces.retention_file_days   a file leaves its message after this
--   workspaces.retention_voice_days  and a voice message after this; null,
--                                    each goes when its message goes
--
-- Every column is nullable with no default: nothing is rewritten, and a
-- workspace that set nothing keeps exactly what it kept.
alter table workspaces
    add column retention_dm_days    integer check (retention_dm_days between 0 and 3650),
    add column retention_file_days  integer check (retention_file_days between 1 and 3650),
    add column retention_voice_days integer check (retention_voice_days between 1 and 3650);
alter table channels
    add column retention_days integer check (retention_days between 0 and 3650);

-- A legal hold: while it stands, nothing of a room, or nothing a person
-- wrote, is taken away by retention, and what somebody deletes by hand is
-- hidden from the room and kept aside (held_messages) until the hold is
-- released. Set and released by an owner, read by the owners, and each a
-- line of the security log. A released hold stays in the list, as what was.
create table legal_holds (
    id           bigserial primary key,
    workspace_id bigint not null references workspaces(id) on delete cascade,
    kind         text not null check (kind in ('room', 'person')),
    -- the room, or the person: named too, as they were when it was set
    channel_id   bigint references channels(id) on delete cascade,
    user_id      bigint references users(id) on delete set null,
    name         text not null,
    -- why, in the owner's words: a matter's name or number, not its story
    reason       text not null default '' check (length(reason) <= 300),
    set_by       bigint references users(id) on delete set null,
    set_by_name  text not null,
    set_at       timestamptz not null default now(),
    released_at      timestamptz,
    released_by_name text not null default ''
);
create index legal_holds_workspace on legal_holds (workspace_id) where released_at is null;
create unique index legal_holds_room on legal_holds (channel_id) where released_at is null and kind = 'room';
create unique index legal_holds_person on legal_holds (workspace_id, user_id) where released_at is null and kind = 'person';

-- What was deleted by hand while under a hold: the words, and the files'
-- names (their bytes stay where the files are, under the same key). Nobody
-- reads these in the app; an owner's export carries them. Purged when the
-- last hold that covers them is released.
create table held_messages (
    message_id   bigint primary key references messages(id) on delete cascade,
    workspace_id bigint not null references workspaces(id) on delete cascade,
    channel_id   bigint not null references channels(id) on delete cascade,
    user_id      bigint references users(id) on delete set null,
    body         text not null,
    said_at      timestamptz not null,
    deleted_at   timestamptz not null default now(),
    deleted_by_name text not null default ''
);
create index held_messages_workspace on held_messages (workspace_id);
create table held_files (
    id         text primary key,
    message_id bigint not null references held_messages(message_id) on delete cascade,
    filename   text not null,
    mime       text not null,
    bytes      bigint not null,
    voice_ms   integer
);
create index held_files_message on held_files (message_id);
