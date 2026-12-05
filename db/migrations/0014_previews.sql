-- what a linked page says of itself, read once when the message is said
create table link_previews (
    message_id  bigint not null references messages(id) on delete cascade,
    position    int not null,
    url         text not null,
    title       text not null,
    description text not null default '',
    site        text not null default '',
    primary key (message_id, position)
);
