-- words that call somebody as their name does, and a letter a day about
-- what waits
create table keywords (
    user_id      bigint not null references users(id) on delete cascade,
    workspace_id bigint not null references workspaces(id) on delete cascade,
    word         text not null,
    primary key (user_id, workspace_id, word)
);
create index keywords_workspace on keywords (workspace_id);

alter table users add column digest boolean not null default false;
alter table users add column digest_at timestamptz;
