-- pictures a workspace uses as emoji, written :name:
create table custom_emoji (
    workspace_id bigint not null references workspaces(id) on delete cascade,
    name         text not null,
    key          text not null unique,
    type         text not null,
    created_by   bigint references users(id) on delete set null,
    created_at   timestamptz not null default now(),
    primary key (workspace_id, name)
);
