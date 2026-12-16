-- 0.8, on borgo 1.4: the attempt limits are counted here, where every piazza
-- on this database reads them, instead of in the memory of each process
-- (api/limit.go). A restart no longer forgives a guesser the attempts they
-- already spent at signing in, at a second step or at a reset, and two
-- instances behind one proxy count one visitor once. A row is one key's
-- window; one whose window is over is swept by the next attempt a minute
-- later. limitpg.Schema as borgo 1.4 writes it.
create table if not exists borgo_limits (
	key text primary key,
	until timestamptz not null,
	count integer not null
);
create index if not exists borgo_limits_until on borgo_limits (until);
