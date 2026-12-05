-- who somebody is at an identity provider: the pair is what a token names,
-- whatever address it carries that day
create table user_identities (
    issuer   text not null,
    subject  text not null,
    user_id  bigint not null references users(id) on delete cascade,
    linked_at timestamptz not null default now(),
    primary key (issuer, subject)
);
create index user_identities_user on user_identities (user_id);
