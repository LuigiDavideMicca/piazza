-- 0.7: what a person has half written, kept for them on the server so that
-- it follows them from one device to another (api/drafts.go). The words
-- only: a file on its way stays in the browser it was picked in.
--
-- thread_root is 0 for the room's own field, or the message a thread hangs
-- under. Read and written by that person alone - never by an owner, never
-- in a workspace's export - and let go of when they send it, when they can
-- no longer read the room, after DRAFT_DAYS untouched, or with the account.
create table drafts (
    user_id     bigint not null references users(id) on delete cascade,
    channel_id  bigint not null references channels(id) on delete cascade,
    thread_root bigint not null default 0 check (thread_root >= 0),
    body        text not null check (char_length(body) between 1 and 8000),
    updated_at  timestamptz not null default now(),
    primary key (user_id, channel_id, thread_root)
);
create index drafts_channel on drafts (channel_id);
create index drafts_updated on drafts (updated_at);

-- a person who wants what they write kept on the device they write it on,
-- and nowhere else
alter table users add column drafts_local boolean not null default false;
