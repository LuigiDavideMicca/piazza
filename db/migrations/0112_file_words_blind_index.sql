-- outside a transaction
--
-- The index of the blind numbers of 0111, built concurrently, so that
-- uploads and searches go on while it is built. Only the rows that have
-- them: a row from before is found by 0044's index until it is sealed.
--
-- A build that was interrupted leaves an index postgres marks as not valid
-- and never uses: the first line takes that one away, so that running this
-- file a second time ends the same as running it once.
drop index concurrently if exists attachment_words_blind;
create index concurrently attachment_words_blind on attachment_words using gin (grams) where grams is not null;
