-- 0.7: the sidebar as each person arranges it. Sections of their own -
-- "Clients", "Team" - in the order they put them, open or folded, and the
-- rooms and conversations they moved into each (api/sections.go).
--
-- Nobody else reads any of it: not the workspace's owners, not its export.
-- It is the person's, and goes with their own export. A room they can no
-- longer read is never shown from here, and its row is let go of when they
-- lose it (forgetLost) or by the hourly sweep.
create table sidebar_sections (
    id           bigserial primary key,
    workspace_id bigint not null references workspaces(id) on delete cascade,
    user_id      bigint not null references users(id) on delete cascade,
    name         text not null check (char_length(name) between 1 and 40),
    position     integer not null default 0,
    collapsed    boolean not null default false,
    created_at   timestamptz not null default now(),
    -- what sidebar_rooms points at: a room is placed in a section of the
    -- same person, never in somebody else's
    unique (id, user_id)
);
create index sidebar_sections_owner on sidebar_sections (workspace_id, user_id, position);
create index sidebar_sections_user on sidebar_sections (user_id);
-- two sections of one person do not share a name
create unique index sidebar_sections_name on sidebar_sections (workspace_id, user_id, lower(name));

-- a room is in one section of a person's at most; out of every section, it
-- is where it always was
create table sidebar_rooms (
    user_id    bigint not null references users(id) on delete cascade,
    channel_id bigint not null references channels(id) on delete cascade,
    section_id bigint not null,
    position   integer not null default 0,
    primary key (user_id, channel_id),
    foreign key (section_id, user_id) references sidebar_sections (id, user_id) on delete cascade
);
create index sidebar_rooms_section on sidebar_rooms (section_id, position);
create index sidebar_rooms_channel on sidebar_rooms (channel_id);
