-- 0.9: the demo, where DEMO=on (api/demo.go, docs/demo.md).
--
-- An account of the demo is one of two kinds: somebody of the cast, the
-- people of the made-up company whose words fill the demo workspace, or a
-- visitor, made by "Try the demo" with no address and no password. Both go
-- with the demo every night; neither is counted in the statistics of the
-- real instance, listed on its admin pages or written in its security log.
alter table users
  add column demo text not null default '' check (demo in ('', 'cast', 'visitor'));

-- the one workspace the demo is: made and reset by the server, never by a person
alter table workspaces
  add column demo boolean not null default false;

-- the demo's own accounts are few beside the real ones: found by this
create index users_demo on users (demo) where demo <> '';
