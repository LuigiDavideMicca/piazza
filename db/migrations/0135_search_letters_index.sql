-- outside a transaction
--
-- The index search reads from 0.9 on: the characters and the pairs of every
-- message that is still there, folded and stripped as 0134 strips it. Built
-- concurrently beside the index of 0131, as that one was beside 0027's;
-- the first line takes away what an interrupted build left.
drop index concurrently if exists messages_body_plain;
create index concurrently messages_body_plain on messages using gin (search_plain_grams(body)) where deleted_at is null;
