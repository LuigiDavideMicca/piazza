alter table users add column avatar text;
alter table users add column avatar_type text not null default '';
alter table users add column status_emoji text not null default '';
alter table users add column status_text text not null default '';
alter table users add column bio text not null default '';
-- a session issued before this moment is no session: how a password change
-- signs every other browser out
alter table users add column sessions_valid_from timestamptz not null default 'epoch';

alter table messages add column reply_to bigint references messages(id) on delete set null;
alter table messages add column pinned_at timestamptz;
alter table messages add column pinned_by bigint references users(id) on delete set null;
create index messages_pinned on messages (channel_id) where pinned_at is not null;

-- reactions were eight names; they are the emoji themselves now
update reactions set emoji = case emoji
    when 'thumbsup' then '👍' when 'heart' then '❤️' when 'laugh' then '😂' when 'tada' then '🎉'
    when 'eyes' then '👀' when 'pray' then '🙏' when 'coffee' then '☕' when 'wine' then '🍷'
    else emoji end;
