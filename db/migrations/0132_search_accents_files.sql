-- outside a transaction
--
-- The words read out of files are found the same way as messages: the
-- folded words of 0044, bare of accents. The column keeps the fold as it
-- was; the index is over the bare text of it, built concurrently so that a
-- file being read meanwhile is not kept waiting.
drop index concurrently if exists attachment_words_bare;
create index concurrently attachment_words_bare on attachment_words using gin (search_pairs(search_unmark(folded)));
