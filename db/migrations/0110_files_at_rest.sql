-- 0.8: files are sealed where they are kept, on the disk or in the bucket,
-- each with a key of its own under a key derived from DATA_KEY
-- (sealed/files.go, api/atrest.go). What was kept before, and what a
-- previous DATA_KEY sealed, is sealed again by a pass that runs behind the
-- app, a few files at a time, while everything keeps working: a file is read
-- whichever way it is kept.
--
-- A row is how far the pass is through one kind of file - attachments with
-- their small copies, faces, emoji, files kept for a legal hold, and the
-- words read out of files - and for which key: a pass that was cut short
-- is taken up where it was at the next start, and a new key starts it over.
-- The counts are what the log and the admin page say; nothing here names a
-- file's contents.
create table files_at_rest (
    area        text primary key check (area in ('attachments', 'avatars', 'emoji', 'held', 'words')),
    -- the key the pass seals with: eight hex digits derived from the key,
    -- which say which key and nothing of it; for the words, and the version
    -- of their index after a dot
    key_id      text not null,
    -- the last file done, in the order the pass takes them
    after       text not null default '',
    sealed      bigint not null default 0,
    resealed    bigint not null default 0,
    unreadable  bigint not null default 0,
    started_at  timestamptz not null default now(),
    finished_at timestamptz
);
