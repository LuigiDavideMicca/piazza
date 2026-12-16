-- 0.8: a message reported to the admins of its workspace (api/reports.go).
-- Somebody who may read a message says what is wrong with it; the admins
-- and owners see the reports, look, and resolve or dismiss each, and the
-- reporter is told.
--
-- body is the message as it was when it was reported, and files the names
-- of what hung from it: the author may edit or delete it the minute after,
-- and what was reported is what must be looked at. It is what somebody
-- said, kept here and nowhere in the security log, and it goes with the
-- report - when the workspace closes, or 180 days after the report was
-- handled.
create table message_reports (
    id           bigserial primary key,
    workspace_id bigint not null references workspaces(id) on delete cascade,
    -- the room and the message, while they exist
    channel_id   bigint references channels(id) on delete set null,
    message_id   bigint references messages(id) on delete set null,
    reporter_id   bigint references users(id) on delete set null,
    reporter_name text not null,
    author_id     bigint references users(id) on delete set null,
    author_name   text not null,
    category     text not null check (category in ('spam', 'abuse', 'illegal', 'other')),
    reason       text not null default '' check (length(reason) <= 4000),
    body         text not null default '',
    files        text not null default '',
    said_at      timestamptz not null,
    created_at   timestamptz not null default now(),
    status       text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
    -- resolved by taking the message away
    removed      boolean not null default false,
    handled_by      bigint references users(id) on delete set null,
    handled_by_name text not null default '',
    handled_at      timestamptz,
    -- what the admin tells the reporter, if anything
    note         text not null default '' check (length(note) <= 2000)
);
create index message_reports_queue on message_reports (workspace_id, status, id desc);
create index message_reports_reporter on message_reports (reporter_id, id desc) where reporter_id is not null;
-- one open report of a message per person: a second says nothing new
create unique index message_reports_once on message_reports (message_id, reporter_id) where status = 'open';
