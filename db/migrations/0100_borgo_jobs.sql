-- 0.8, on borgo 1.4: the queue of work done after a request is borgo's
-- package jobs, which began as piazza's own (0037) and keeps its rows in
-- borgo_jobs. The table is jobs.Schema as borgo 1.4 writes it; the one
-- difference from 0037 is that a key is unique within its kind, where it was
-- unique across all of them - piazza's keys begin with their kind, so no two
-- rows that could stand together before stand apart now.
--
-- What the old table holds comes across as it is, its ids with it: a letter
-- waiting for a relay that was down when the server stopped, a webhook given
-- up on and kept for an admin to read. What a job carries is sealed with its
-- key (api/work.go), and the keys are copied unchanged, so every payload
-- opens as it did. A job a stopped process was holding keeps its claim, and
-- is taken back when its hold runs out, as it would have been.
create table borgo_jobs (
    id           bigint generated always as identity primary key,
    kind         text not null,
    key          text not null,
    payload      text not null default '',
    state        text not null default 'ready' check (state in ('ready', 'running', 'done', 'dead')),
    attempts     integer not null default 0,
    run_at       timestamptz not null default now(),
    claim        text,
    locked_until timestamptz,
    last_error   text not null default '',
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now(),
    finished_at  timestamptz,
    unique (kind, key)
);
create index borgo_jobs_due on borgo_jobs (kind, run_at) where state = 'ready';
create index borgo_jobs_held on borgo_jobs (locked_until) where state = 'running';
create index borgo_jobs_finished on borgo_jobs (state, finished_at) where state in ('done', 'dead');

insert into borgo_jobs (id, kind, key, payload, state, attempts, run_at, claim, locked_until,
                        last_error, created_at, updated_at, finished_at)
overriding system value
select id, kind, key, payload, state, attempts, run_at, claim, locked_until,
       last_error, created_at, updated_at, finished_at
  from jobs;
-- the next job is numbered after the last one copied
select setval(pg_get_serial_sequence('borgo_jobs', 'id'), coalesce((select max(id) from borgo_jobs), 0) + 1, false);

drop table jobs;
