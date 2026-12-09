-- 0.8: a token of a person's own, beside a bot's. A member cuts one to run
-- a script as themselves in one workspace: it is named, it says what it may
-- do (read, write, or both), and it runs out on a day chosen when it is
-- made. As with a bot's, only its hash is kept.
--
-- personal says whose it is: false, the account is a bot and the token is
-- all it has; true, the account is a person and the token is one of theirs.
-- scopes is what it may do, and from this release a bot's token says so
-- too: every token that exists is a bot's and does both, as it always did.
-- Each of these adds a column with a constant default: no row is rewritten.
alter table api_tokens
    add column personal   boolean not null default false,
    add column name       text not null default '',
    add column scopes     text[] not null default '{read,write}',
    add column expires_at timestamptz,
    add constraint api_tokens_scopes check (scopes <@ array['read','write']::text[] and cardinality(scopes) > 0) not valid,
    add constraint api_tokens_personal_ends check (not personal or expires_at is not null) not valid;
