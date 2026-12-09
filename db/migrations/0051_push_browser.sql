-- 0.8: a note to a closed browser carries the whole address it opens
-- (declarative web push: an iPhone opens it itself, without asking the page's
-- service worker, which it does not always wake - api/push.go). The address
-- is PUBLIC_URL where that is set, and otherwise the one the browser
-- subscribed from, kept here beside its subscription.
--
-- session_id is the browser's own sign-in (sessions.id): a browser that was
-- signed out - by its person, from another browser, by a change of password
-- or because its time was over - is written to no more, and its row goes.
-- '' is a subscription made before 0.8: it is written to as it was until
-- its browser is next opened, which names its session.
alter table push_subscriptions add column origin text not null default ''
    check (char_length(origin) <= 300);
alter table push_subscriptions add column session_id text not null default '';
