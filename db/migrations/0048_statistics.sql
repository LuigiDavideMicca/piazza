-- 0.7: statistics for whoever runs a workspace, and for whoever runs the
-- instance (api/statistics.go). Counted by the hour from the tables that
-- hold the things themselves, into rows by day and by week, and read from
-- here only: a month of numbers is a few rows, not a scan of the messages.
--
-- Nothing in here names a person. A row says how many messages were
-- written in a workspace, or in one of its public rooms, on a day - never by
-- whom - and how many different people wrote them. Private rooms are
-- counted together as one (room -1), and so are conversations (room -2),
-- so that no private room is named; 0 is the whole workspace. Counts too
-- small to hide anybody are kept here and held back when they are read
-- (STATS_MIN_COUNT).
--
-- What is counted stays counted: a message deleted later, or taken by
-- retention, is still in the day it was written. A day already over is not
-- counted again.
create table workspace_stats (
    workspace_id   bigint not null references workspaces(id) on delete cascade,
    period         text not null check (period in ('day', 'week')),
    -- the day, or the Monday of the week, in UTC
    starts         date not null,
    room           bigint not null,
    messages       integer not null default 0,
    -- different people who wrote, in the room or the workspace, that day or week
    active         integer not null default 0,
    -- files sent, not counting voice messages, and the bytes of both
    files          integer not null default 0,
    file_bytes     bigint not null default 0,
    voice_messages integer not null default 0,
    calls          integer not null default 0,
    -- for the whole workspace only: its members at the end of the period,
    -- how many joined in it, and the bytes of its files kept by then
    members        integer not null default 0,
    joined         integer not null default 0,
    storage_bytes  bigint not null default 0,
    primary key (workspace_id, period, starts, room)
);

-- the cells of every workspace on some days, read for the whole instance
create index workspace_stats_days on workspace_stats (period, starts) where room <> 0;

-- the same for the whole instance: different people who wrote anywhere on
-- it, and its accounts
create table instance_stats (
    period   text not null check (period in ('day', 'week')),
    starts   date not null,
    active   integer not null default 0,
    accounts integer not null default 0,
    signups  integer not null default 0,
    primary key (period, starts)
);
