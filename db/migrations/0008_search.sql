-- search looks for the words as typed, anywhere in a message: "%words%". No
-- ordinary index helps a pattern that starts with a wildcard, so every search
-- read every message of the workspace. A trigram index answers exactly this
-- question, and keeps the behaviour: part of a word still finds it.
--
-- pg_trgm ships with postgres and is a trusted extension: the owner of the
-- database may create it, which is who this runs as.
create extension if not exists pg_trgm;
create index messages_body_trgm on messages using gin (body gin_trgm_ops) where deleted_at is null;
