-- 0.6: work that survives a restart. A letter, a push to a closed browser,
-- a post to an outgoing webhook and the card under a link were done by a
-- goroutine after the request: one that failed was a line in the log, and a
-- restart lost whatever had not gone yet. Each is now a row here, written
-- with the change that causes it where it can be, and done by whichever
-- piazza process claims it first.

create table jobs (
    id           bigint generated always as identity primary key,
    -- what is to be done: mail, push, webhook, preview
    kind         text not null,
    -- what makes it this job and no other, whatever its kind: the same key
    -- twice is one job, so the same event never writes two letters. It
    -- begins with the kind, and names rows by number, never a person
    key          text not null unique,
    -- what the worker needs, sealed: a letter carries the link it is about
    payload      text not null default '',
    state        text not null default 'ready' check (state in ('ready', 'running', 'done', 'dead')),
    -- runs begun, the one going on included
    attempts     integer not null default 0,
    -- not before then: a retry waits longer each time
    run_at       timestamptz not null default now(),
    -- the run that holds it, and until when: a process that died holding
    -- one lets it go when the time is up
    claim        text,
    locked_until timestamptz,
    -- what went wrong the last time, with addresses and tokens cut out
    last_error   text not null default '',
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now(),
    finished_at  timestamptz
);
-- what a worker looks for: ready, and due
create index jobs_due on jobs (kind, run_at) where state = 'ready';
-- what a worker that died left
create index jobs_held on jobs (locked_until) where state = 'running';
-- what is swept, and what the admin page lists
create index jobs_finished on jobs (state, finished_at) where state in ('done', 'dead');
