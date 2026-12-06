-- outside a transaction
--
-- The index search reads from 0026 on: the characters and the pairs of every
-- message that is still there, as numbers.
--
-- Built concurrently, which is why this file is not run in a transaction
-- (db.go, migrateOutside): messages go on being written and read while it is
-- built, and the only wait is this boot's. On the machine it was measured on,
-- five seconds for every 100,000 messages; docs/search.md has the method.
--
-- A build that was interrupted leaves an index postgres marks as not valid
-- and never uses: the first line takes that one away, so that running this
-- file a second time ends the same as running it once.
drop index concurrently if exists messages_body_grams;
create index concurrently messages_body_grams on messages using gin (search_grams(body)) where deleted_at is null;
