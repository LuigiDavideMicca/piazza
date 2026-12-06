-- a call in a room: that it happened, who started it, when, for how long
-- and how many were in it at most. Who else joined is not written anywhere,
-- and nothing that was said or shown ever reaches the server.
--
-- It lives as long as the line that announces it in the room: delete that
-- message, or let the workspace's retention take it, and this row goes too.
create table voice_sessions (
    id         bigserial primary key,
    channel_id bigint not null references channels(id) on delete cascade,
    message_id bigint not null references messages(id) on delete cascade,
    started_by bigint references users(id) on delete set null,
    started_at timestamptz not null default now(),
    -- the last time the server knew the call was on: where a call is closed
    -- that a restart cut off
    seen_at    timestamptz not null default now(),
    ended_at   timestamptz,
    peak       int not null default 1
);

-- one call in a room at a time
create unique index voice_sessions_live on voice_sessions (channel_id) where ended_at is null;
create unique index voice_sessions_message on voice_sessions (message_id);
