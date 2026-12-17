-- outside a transaction
--
-- The indexes of 0131 and 0132 are read by nothing from 0.9 on (0134): they
-- go, concurrently, so that nobody writing waits on it.
drop index concurrently if exists messages_body_bare;
drop index concurrently if exists attachment_words_bare;
