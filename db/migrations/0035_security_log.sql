-- 0.6: the security log - who signed in and from where, who failed to, and
-- what was done to accounts, keys and workspaces. Kept apart from
-- workspace_actions and admin_actions: those are what a workspace's admins and
-- an instance's admins did, kept as long as the place is; this is read by
-- other people (the account's own person, a workspace's owners, the
-- instance's admins), outlives the workspace it names, and is kept for
-- SECURITY_LOG_DAYS. docs/security-log.md says what may be written in it.
create table security_events (
    id           bigserial primary key,
    at           timestamptz not null default now(),
    -- what happened, in a word of api/audit.go's: signin.password, token.used
    kind         text not null,
    outcome      text not null default 'ok' check (outcome in ('ok', 'failed')),
    -- why it failed, in a few fixed words; never what was typed
    reason       text not null default '',
    -- who did it, and whose account it was about. No reference: the names
    -- are kept as they were, because the account may be what was deleted
    actor_id     bigint,
    actor_name   text not null default '',
    subject_id   bigint,
    subject_name text not null default '',
    -- the workspace it belongs to, null for an account's or the instance's
    -- own. No reference either: closing a workspace is itself a line here
    workspace_id bigint,
    target       text not null default '',
    -- the address cut to its network (/24, /48), and the browser's family
    network      text not null default '',
    agent        text not null default ''
);
create index security_events_at on security_events (at);
create index security_events_workspace on security_events (workspace_id, id desc) where workspace_id is not null;
create index security_events_subject on security_events (subject_id, id desc) where subject_id is not null;

-- the day a token was first used, so that "used" is written once a day and
-- not on every call a script makes
alter table api_tokens add column used_on date;
