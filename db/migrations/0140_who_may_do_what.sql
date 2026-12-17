-- 0.9: what the attack round on 0.8 found of who may do what.
--
-- An instance admin's action on somebody else's account - their second
-- step off, a reset link, a suspension, a deletion, the admin flag - asks
-- the admin to show again that they are who the browser says: their
-- password and their second step. What they showed is kept on the browser's
-- session row, for ten minutes (api/adminconfirm.go).
alter table sessions add column confirmed_at timestamptz;

-- Wrong second-step codes in a row, and until when no code is taken: after
-- every ten, a wait that doubles, and a letter to the account
-- (api/codes.go). A right code, or a new password set by mail, starts the
-- count again.
alter table users add column code_misses integer not null default 0 check (code_misses >= 0);
alter table users add column code_locked_until timestamptz;

-- A hook acts with the rights of whoever made it: once they can no longer
-- read its room, it is stopped, and stays stopped until an admin who can
-- removes it (api/integrations.go).
alter table outgoing_hooks add column stopped_at timestamptz;
alter table webhooks add column stopped_at timestamptz;

-- A line of a workspace's record that names a private room keeps, beside
-- it, the same line with the room unnamed: what an admin who is not in the
-- room reads (api/record.go).
alter table workspace_actions add column private_room bigint;
alter table workspace_actions add column hidden_target text;

-- Two links more that arrive by mail: "rescue", in the letter that says a
-- second step was turned on, which takes it away with a new password for
-- whoever did not turn it on (api/account.go); and "change", which moves an
-- account to a new address once that address has opened it, and not before
-- (api/account.go).
alter table email_tokens drop constraint email_tokens_kind_check;
alter table email_tokens add constraint email_tokens_kind_check check (kind in ('reset', 'verify', 'rescue', 'change'));
