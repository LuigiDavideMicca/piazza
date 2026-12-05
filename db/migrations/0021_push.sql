-- reaching a browser that is not open

-- what this server keeps for itself and makes once: its key towards push services
create table instance_secrets (
    name  text primary key,
    value text not null
);

create table push_subscriptions (
    endpoint   text primary key,
    user_id    bigint not null references users(id) on delete cascade,
    p256dh     text not null,
    auth       text not null,
    created_at timestamptz not null default now()
);
create index push_subscriptions_user on push_subscriptions (user_id);
