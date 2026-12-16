-- 0.8: with files sealed, the words read out of them are too
-- (api/filewords.go). body is kept sealed as the database's other secrets
-- are, and the index keeps, in grams, a number made with a key for each
-- character and each pair of characters, in place of the folded words:
-- a blind index, which hides the words from a dump and lets the same pairs
-- be counted (docs/files-at-rest.md says what it still shows). grams_key
-- names the key the numbers were made with; null is a row from before, as
-- 0044 made it, which the pass of api/atrest.go seals.
--
-- Two columns that may be null: added without rewriting the table.
alter table attachment_words
    add column grams     int[],
    add column grams_key text;
