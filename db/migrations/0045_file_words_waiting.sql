-- outside a transaction
--
-- The files still waiting to be read, in the order the backfill takes them
-- (api/filewords.go): a few rows on an instance that is up to date, and the
-- pdfs, documents and text files of its past on one that just upgraded.
-- Built concurrently, so uploads go on while it is built.
--
-- A build that was interrupted leaves an index postgres marks as not valid
-- and never uses: the first line takes that one away, so that running this
-- file a second time ends the same as running it once.
drop index concurrently if exists attachments_words_waiting;
create index concurrently attachments_words_waiting on attachments (created_at, id) where words = '';
