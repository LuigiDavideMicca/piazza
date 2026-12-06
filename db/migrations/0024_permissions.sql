-- what the owner of a workspace decides about who may do what

-- One row for each permission a workspace has moved from where it ships. No
-- row is the default, which is what the workspace did before this table:
-- an upgrade changes nothing until an owner changes a setting.
create table workspace_permissions (
    workspace_id bigint not null references workspaces(id) on delete cascade,
    permission   text not null,
    -- who holds it: every member who is not a guest, or the admins and owners
    level        text not null check (level in ('members', 'admins')),
    primary key (workspace_id, permission)
);

-- who may call a whole room with @channel and @here: whoever the workspace
-- lets, or in this room its admins only. A room tightens, it never loosens
alter table channels add column calling text not null default 'everyone' check (calling in ('everyone', 'admins'));

-- a message whose @channel or @here was written by somebody who may not
-- call the room: it rang nobody, and is shown as the plain words it is
alter table messages add column call_refused boolean not null default false;
