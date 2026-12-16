-- 0.8: what a notification says. A note to a closed browser is sealed for
-- that browser alone, but a letter crosses a mail relay as it is written,
-- and both end on a lock screen anybody may read over a shoulder.
--
-- full:   who wrote, where, and the first words of it (as before)
-- sender: who wrote and where, and none of what was said
-- hidden: that something waits, and nothing else
--
-- Each person chooses for themselves; a workspace's owner or admin sets the
-- most a notification about that workspace may say, and whoever runs the
-- instance the most any may say (NOTIFY_DETAIL_MAX). The most private of
-- the three is what is written: api/telling.go.
--
-- Both columns are added with a constant default: no row is rewritten, and
-- the tables are the two smallest that grow with people.
alter table users add column notify_detail text not null default 'full'
    check (notify_detail in ('full', 'sender', 'hidden'));
alter table workspaces add column notify_detail text not null default 'full'
    check (notify_detail in ('full', 'sender', 'hidden'));
