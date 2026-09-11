create table attachments (
    id         text primary key,
    message_id bigint references messages(id) on delete cascade,
    channel_id bigint not null references channels(id) on delete cascade,
    user_id    bigint references users(id) on delete set null,
    filename   text not null,
    mime       text not null,
    bytes      bigint not null,
    created_at timestamptz not null default now()
);

create index attachments_message on attachments (message_id);
