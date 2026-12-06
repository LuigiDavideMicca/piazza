-- 0.5, threads: an answer belongs to the conversation it answers, and stays
-- in it unless its author says it in the room as well.

-- the message the thread hangs under. An answer to an answer hangs under
-- the same one: a thread is one level deep. An answer does not outlive its
-- thread; what removes a message for good takes the answers first.
alter table messages add column thread_root bigint references messages(id) on delete cascade;
-- said in the room too: shown in the room's flow with a reference to its thread
alter table messages add column also_in_room boolean not null default false;
alter table messages add constraint messages_room_or_thread check (thread_root is not null or not also_in_room);

-- Every answer written until now was written in the room, quoting what it
-- answered, and a chain of them was read as one conversation by walking up
-- reply_to. Each chain becomes one thread under its first message, and each
-- of its answers stays in the room where it has always been shown. The walk
-- is the one the thread was read with: up from an answer for as long as
-- what it answers is still there and in the same room. What answered a
-- deleted message goes on standing alone. reply_to keeps meaning what it
-- meant - the message quoted - and nothing is moved, removed or renumbered.
with recursive walk as (
    select m.id as answer, m.channel_id, m.reply_to as next, m.id as top, 0 as depth
      from messages m
     where m.reply_to is not null and m.deleted_at is null
  union all
    select w.answer, w.channel_id, p.reply_to, p.id, w.depth + 1
      from walk w join messages p on p.id = w.next
     where p.deleted_at is null and p.channel_id = w.channel_id
), roots as (
    select distinct on (answer) answer, top from walk order by answer, depth desc
)
update messages m set thread_root = r.top, also_in_room = true
  from roots r
 where m.id = r.answer and r.top <> m.id;

-- the answers of a thread, in the order they were said
create index messages_thread on messages (thread_root, id) where thread_root is not null;

-- the last answer of a thread its follower has read: what comes after it is
-- unread for them. Everything said until now was said in a room and counted
-- there: nothing of it starts out unread a second time.
alter table thread_follows add column read_upto bigint not null default 0;
update thread_follows set read_upto = (select coalesce(max(id), 0) from messages);

-- "the threads this person follows"
create index thread_follows_user on thread_follows (user_id) where following;
