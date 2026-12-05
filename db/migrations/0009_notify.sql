-- a letter about a mention or a direct message somebody missed, unless they
-- would rather not: on for everybody, since it goes only to an address its
-- owner confirmed and only when this server sends mail at all
alter table users add column notify_email boolean not null default true;
