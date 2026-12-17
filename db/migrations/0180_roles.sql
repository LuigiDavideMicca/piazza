-- 0.9: roles a workspace names for itself, and the moderators of a room.
--
-- A role of the workspace's own ("HR", "Support lead") is a name and a set
-- of capabilities from a fixed list (access/roles.go). It is defined by an
-- owner and given by an owner, by hand or through an owner's rule of the
-- identity provider. A capability only adds to what the person's level
-- already gives: never an owner's action, never a private room they are
-- not in, never anything of the instance's admins.
create table workspace_roles (
    id           bigserial primary key,
    workspace_id bigint not null references workspaces(id) on delete cascade,
    name         text not null check (length(name) between 1 and 40),
    capabilities text[] not null default '{}',
    created_at   timestamptz not null default now()
);
create unique index workspace_roles_name on workspace_roles (workspace_id, lower(name));

-- Who holds which. Kept while the person is put away (deactivated, a
-- guest's day, the directory) and given back with them; deleted when they
-- are removed from the workspace. "directory" is a role a rule gave, which
-- a rule may take back; "hand" is an owner's, which no rule takes.
create table member_roles (
    workspace_id bigint not null references workspaces(id) on delete cascade,
    user_id      bigint not null references users(id) on delete cascade,
    role_id      bigint not null references workspace_roles(id) on delete cascade,
    source       text not null default 'hand' check (source in ('hand', 'directory')),
    granted_at   timestamptz not null default now(),
    primary key (workspace_id, user_id, role_id)
);
create index member_roles_role on member_roles (role_id);

-- The moderators of a room: named by an admin or an owner who reads it.
-- They keep that room in order - somebody else's message, its topic, who is
-- in it, its reports, its pins - and nothing past it.
create table channel_moderators (
    channel_id bigint not null references channels(id) on delete cascade,
    user_id    bigint not null references users(id) on delete cascade,
    named_by   bigint references users(id) on delete set null,
    named_at   timestamptz not null default now(),
    primary key (channel_id, user_id)
);
create index channel_moderators_user on channel_moderators (user_id);

-- Taken out of a room, somebody stops moderating it: let in again later,
-- they are a person of the room, not its moderator, until named again.
create function channel_moderators_out() returns trigger language plpgsql as $$
begin
    delete from channel_moderators where channel_id = old.channel_id and user_id = old.user_id;
    return old;
end $$;
create trigger channel_moderators_out after delete on channel_members
    for each row execute function channel_moderators_out();

-- A rule of the identity provider may give roles of the workspace's own,
-- beside a level. Only a rule an owner wrote, and only while that owner is
-- an owner, gives them (attack round A4).
alter table directory_rules add column custom_roles bigint[] not null default '{}';
