-- outside a transaction
--
-- The two indexes of the fold with its accents are read by nothing from
-- 0.8 on (0130): they go, and every message written stops paying for them.
-- Dropped concurrently, so that nobody writing waits on it.
drop index concurrently if exists messages_body_grams;
drop index concurrently if exists attachment_words_grams;
