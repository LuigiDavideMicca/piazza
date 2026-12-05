-- 0.4, what people do with messages besides reading them

-- kept for later, by one person, for themselves
create table saved (
    user_id    bigint not null references users(id) on delete cascade,
    message_id bigint not null references messages(id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (user_id, message_id)
);

-- what a message said before each edit
create table message_edits (
    id         bigserial primary key,
    message_id bigint not null references messages(id) on delete cascade,
    body       text not null,
    replaced_at timestamptz not null default now()
);
create index message_edits_message on message_edits (message_id, id);

-- who hears of new answers under a message: whoever started it, whoever
-- answered, whoever asked to - and not whoever asked not to
create table thread_follows (
    root_id   bigint not null references messages(id) on delete cascade,
    user_id   bigint not null references users(id) on delete cascade,
    following boolean not null default true,
    primary key (root_id, user_id)
);

-- a message carried into another room keeps what it said and who said it
-- there, as it was when it was carried: a copy, not a window
alter table messages add column fwd_author text not null default '';
alter table messages add column fwd_body   text not null default '';
alter table messages add column fwd_room   text not null default '';
