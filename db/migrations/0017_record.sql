-- what was done to a workspace, by whom: read by its admins
create table workspace_actions (
    id           bigserial primary key,
    workspace_id bigint not null references workspaces(id) on delete cascade,
    actor_id     bigint,
    -- the name is kept as it was: an account can be deleted, the record of
    -- what it did cannot
    actor_name   text not null,
    action       text not null,
    target       text not null default '',
    at           timestamptz not null default now()
);
create index workspace_actions_recent on workspace_actions (workspace_id, id desc);

-- how many days a workspace keeps what is said; null keeps it
alter table workspaces add column retention_days int check (retention_days between 1 and 3650);
