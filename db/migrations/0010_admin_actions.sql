-- what an instance admin did to somebody else's account or workspace, and
-- when: the page that suspends and deletes kept no record of having done so.
-- The names are written down as they were, because the account or the
-- workspace may be the thing that was deleted.
create table admin_actions (
    id         bigserial primary key,
    admin_id   bigint references users(id) on delete set null,
    admin_name text not null,
    action     text not null,
    target     text not null,
    created_at timestamptz not null default now()
);
