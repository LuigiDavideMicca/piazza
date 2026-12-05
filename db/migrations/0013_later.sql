-- 0.4: what is said later, what one asks to be told again, and questions with choices

create table scheduled (
    id         bigserial primary key,
    channel_id bigint not null references channels(id) on delete cascade,
    user_id    bigint not null references users(id) on delete cascade,
    body       text not null,
    send_at    timestamptz not null,
    sent_at    timestamptz,
    -- why it was not sent, when it could not be: said to its author
    failed     text not null default '',
    created_at timestamptz not null default now()
);
create index scheduled_due on scheduled (send_at) where sent_at is null;

create table reminders (
    id           bigserial primary key,
    user_id      bigint not null references users(id) on delete cascade,
    workspace_id bigint not null references workspaces(id) on delete cascade,
    message_id   bigint references messages(id) on delete set null,
    note         text not null default '',
    remind_at    timestamptz not null,
    -- when it rang: from then it waits in the list until it is put away
    rang_at      timestamptz,
    created_at   timestamptz not null default now()
);
create index reminders_due on reminders (remind_at) where rang_at is null;
create index reminders_user on reminders (user_id, workspace_id);

create table polls (
    message_id bigint primary key references messages(id) on delete cascade,
    multiple   boolean not null default false,
    closed_at  timestamptz
);
create table poll_options (
    id         bigserial primary key,
    message_id bigint not null references polls(message_id) on delete cascade,
    position   int not null,
    label      text not null
);
create index poll_options_message on poll_options (message_id, position);
create table poll_votes (
    option_id bigint not null references poll_options(id) on delete cascade,
    user_id   bigint not null references users(id) on delete cascade,
    primary key (option_id, user_id)
);
