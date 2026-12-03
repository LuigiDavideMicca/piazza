alter table channels add column topic text not null default '';

create table reactions (
    message_id bigint not null references messages(id) on delete cascade,
    user_id    bigint not null references users(id) on delete cascade,
    emoji      text not null,
    created_at timestamptz not null default now(),
    primary key (message_id, user_id, emoji)
);

-- resolved when the message is written, so an unread count never parses a body
create table mentions (
    message_id bigint not null references messages(id) on delete cascade,
    user_id    bigint not null references users(id) on delete cascade,
    primary key (message_id, user_id)
);

create index mentions_user on mentions (user_id);
create index invites_workspace on invites (workspace_id);
create index attachments_unlinked on attachments (created_at) where message_id is null;
