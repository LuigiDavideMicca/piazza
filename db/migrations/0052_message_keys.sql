-- 0.8: a message written without a connection waits in the browser and is
-- sent when the connection is back - maybe twice, when the first answer was
-- lost on the way. The browser names each message it sends with a key of
-- its own making, and the same key from the same person is the same
-- message: said once, and answered with what it became (api/outbox.go).
--
-- message_id is null between the moment the key is taken and the moment the
-- message is written. A key is forgotten after thirty days, with its
-- message when that is deleted, and with the account.
create table message_keys (
    user_id    bigint not null references users(id) on delete cascade,
    key        text not null check (char_length(key) between 16 and 64),
    channel_id bigint not null references channels(id) on delete cascade,
    message_id bigint references messages(id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (user_id, key)
);
create index message_keys_created on message_keys (created_at);
create index message_keys_channel on message_keys (channel_id);
create index message_keys_message on message_keys (message_id) where message_id is not null;
