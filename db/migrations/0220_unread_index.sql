-- outside a transaction
--
-- What a room shows, and so what its unread count counts: messages not
-- deleted, and answers only when said in the room as well. The count of
-- api/channels.go stops at 100 (the pages say 99+); with this index it
-- reads the newest of a room's messages past the reader's last read and
-- stops there, instead of filtering every message of the room by date.
-- Built concurrently: messages go on being written and read meanwhile. The
-- first line takes away what an interrupted build left.
drop index concurrently if exists messages_room_flow;
create index concurrently messages_room_flow on messages (channel_id, created_at) where deleted_at is null and (thread_root is null or also_in_room);
