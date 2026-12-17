-- outside a transaction
--
-- The words read out of files, the same way: the folded words of 0044,
-- stripped as 0134 strips them, indexed concurrently.
drop index concurrently if exists attachment_words_plain;
create index concurrently attachment_words_plain on attachment_words using gin (search_pairs(search_strip(folded)));
