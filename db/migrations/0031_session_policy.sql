-- 0.6: what a workspace's owner asks of the sessions of the people in it

-- How long a browser of somebody in this workspace stays signed in, and how
-- long it may sit unused, in minutes. Null is the server's own, which is
-- what every workspace had before: an upgrade changes nothing. A browser is
-- signed in to the whole server, so a person is held to the shortest that
-- any workspace they are in asks, and never to more than the server gives
-- (SESSION_LIFETIME, SESSION_IDLE): what is asked here can only take time away.
alter table workspaces add column session_lifetime_minutes int check (session_lifetime_minutes between 60 and 525600);
alter table workspaces add column session_idle_minutes int check (session_idle_minutes between 5 and 525600);
