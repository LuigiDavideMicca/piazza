-- a public room can be left, and a workspace says which rooms a
-- newcomer starts in

-- Who walked out of a public room. Reading it is still every member's - it
-- is public - so this is not a key: it takes the room off their list and
-- stops its noise. Nobody has a row here until they leave, so every member
-- is in every public room as before. A private room and a conversation keep
-- their people in channel_members, as they always did.
create table channel_left (
    channel_id bigint not null references channels(id) on delete cascade,
    user_id    bigint not null references users(id) on delete cascade,
    left_at    timestamptz not null default now(),
    primary key (channel_id, user_id)
);
create index channel_left_user on channel_left (user_id);

-- a public room a newcomer starts in. While a workspace has marked none,
-- a newcomer starts in every public room, as before
alter table channels add column is_default boolean not null default false;
