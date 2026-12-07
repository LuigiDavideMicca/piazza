-- 0.6: a workspace carried out whole and brought back in, on this server or
-- another, and a workspace brought in from Slack.

-- An account an import made for somebody the archive names and this server
-- does not know: what they wrote stays under their name. Nobody signs in to
-- it - it is made suspended, with an address that reaches nobody - and it is
-- in its workspace as somebody away from it, so it holds no place and is
-- rung for nothing. An invite written for it hands everything it holds to
-- whoever accepts the invite, and it goes. claim_email is the address the
-- archive gave, read by the workspace's admins to know whom to invite.
alter table users add column placeholder boolean not null default false;
alter table users add column claim_email text not null default '';

-- an invite that hands over a placeholder of the workspace
alter table invites add column claims bigint references users(id) on delete cascade;
create index invites_claims on invites (claims) where claims is not null;

alter table memberships_away drop constraint memberships_away_why_check;
alter table memberships_away add constraint memberships_away_why_check check (why in ('deactivated', 'expired', 'unclaimed'));

-- An export being written or waiting to be downloaded, and an import being
-- received or run. The file itself is on disk beside the uploads, named by
-- id; the row says whose it is, how far it got and what it found. Both go a
-- day after they were asked for, an export once it is downloaded.
create table transfers (
    -- random: it names the file and the page, and says nothing of how many
    id           text primary key,
    kind         text not null check (kind in ('export', 'import', 'slack')),
    user_id      bigint not null references users(id) on delete cascade,
    -- an export's workspace; an import's, once it has made it
    workspace_id bigint references workspaces(id) on delete cascade,
    -- an import: the address and the name of the workspace it makes, and
    -- the size of the archive, said before the first byte
    address      text not null default '',
    name         text not null default '',
    size         bigint not null default 0,
    state        text not null default 'waiting' check (state in ('receiving', 'waiting', 'running', 'done', 'failed')),
    -- bytes received, or written
    bytes        bigint not null default 0,
    -- how far it is, and what it brought in and left out
    progress     jsonb not null default '{}',
    report       jsonb,
    error        text not null default '',
    downloaded_at timestamptz,
    expires_at   timestamptz not null,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now()
);
create index transfers_user on transfers (user_id, created_at desc);
create index transfers_expires on transfers (expires_at);
create index transfers_workspace on transfers (workspace_id) where workspace_id is not null;
