-- 0.8: what an instance admin decided from the admin page, in place of a
-- line of .env and a restart (api/settings.go). Only what is not a secret
-- and is safe to turn while the server runs: who may sign up, the limits,
-- the switches of a feature, how long things are kept. A row here stands
-- before the variable of the same name; without a row the variable, or its
-- default, is what holds. Keys, passwords and addresses of other services
-- are never here: they stay in .env.
create table instance_settings (
    key        text primary key check (key ~ '^[A-Z][A-Z0-9_]{1,60}$'),
    value      text not null check (length(value) <= 4000),
    -- who decided, by name as it was then: the account may be deleted since
    changed_by      bigint references users(id) on delete set null,
    changed_by_name text not null default '',
    changed_at      timestamptz not null default now()
);
