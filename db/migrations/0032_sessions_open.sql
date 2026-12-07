-- outside a transaction
--
-- 0.6: the sessions still open, for the sweep that ends the ones whose time
-- is over every few seconds: it asks only of these, and a table of every
-- browser that ever signed in is not read each time. Built without locking
-- the table people sign in to; a run cut halfway leaves an invalid index,
-- dropped first.
drop index concurrently if exists sessions_open;
create index concurrently sessions_open on sessions (created_at, last_seen_at) where revoked_at is null;
