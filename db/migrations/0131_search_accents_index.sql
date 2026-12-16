-- outside a transaction
--
-- The index search reads from 0.8 on: the characters and the pairs of every
-- message that is still there, folded and bare of accents (0130). Built
-- concurrently beside the index of 0027, as that one was: messages go on
-- being written and read while it is built, and the only wait is this
-- boot's - five seconds or so for every 100,000 messages where 0027 was
-- measured. The first line takes away what an interrupted build left.
drop index concurrently if exists messages_body_bare;
create index concurrently messages_body_bare on messages using gin (search_bare_grams(body)) where deleted_at is null;
