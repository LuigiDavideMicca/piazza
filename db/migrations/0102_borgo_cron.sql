-- 0.8, on borgo 1.4: the sweeps and the clock run on borgo's schedule
-- (borgo.Cron, api/schedule.go), and this table is where the instances on
-- one database agree on who runs each time: a reminder rings once, a digest
-- is written once, an hourly sweep runs in one process, however many share
-- the database. A row is one job: the last time an instance took, and who
-- holds it while it runs. cron.SchemaPostgres as borgo 1.4 writes it.
create table borgo_cron (
    name       text primary key,
    slot       bigint not null default 0,
    holder     text,
    held_until bigint
);
