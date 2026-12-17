-- the links kept at the top of a room: a few named addresses, or a message
-- of the room itself, in the order the room's people put them. Added,
-- edited, put in order and taken away by whoever may pin there
-- (api/roomlinks.go); a message deleted takes its link with it
create table room_links (
  id bigserial primary key,
  channel_id bigint not null references channels(id) on delete cascade,
  position int not null check (position >= 0),
  title text not null check (char_length(title) between 1 and 80),
  -- an http or https address, or empty where the link is a message
  url text not null default '' check (char_length(url) <= 2048),
  message_id bigint references messages(id) on delete cascade,
  created_by bigint references users(id) on delete set null,
  created_at timestamptz not null default now(),
  check ((url = '') <> (message_id is null)),
  unique (channel_id, position) deferrable initially deferred
);
create index room_links_message on room_links (message_id) where message_id is not null;
