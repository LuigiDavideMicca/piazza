-- a room's pages are read by id, newest first, and the index from 0001 was on
-- the time: it would stay for nothing, so it goes
create index messages_channel_id on messages (channel_id, id desc);
drop index messages_channel_created;

-- "the rooms this person is in", asked for every frame of every page, and
-- what a removal or a demotion deletes
create index channel_members_user on channel_members (user_id);

-- deleting a message sets its answers' reply_to to null: without this, a
-- scan of the whole table for each one
create index messages_reply_to on messages (reply_to) where reply_to is not null;
