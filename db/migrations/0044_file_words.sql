-- 0.7: search finds a file by the words inside it. A pdf, a Word document
-- and a file of text are read by the work queue after the upload
-- (api/filewords.go, package filetext), and what was read is kept here:
-- the words as they were, for the line a result shows, and folded as
-- search_fold folds a message, for the index. Nothing else of the file is
-- kept, and the row goes with the file: deleted, swept by retention, or
-- with its room.
--
-- At most 100,000 characters of a file are kept; a file is found by them.
create table attachment_words (
    attachment_id text primary key references attachments(id) on delete cascade,
    body          text not null,
    folded        text not null,
    read_at       timestamptz not null default now()
);

-- the characters and the pairs of characters of the folded words, as the
-- messages' own index keeps them (0026, 0027): the table is new and empty,
-- so it is built here, in the transaction
create index attachment_words_grams on attachment_words using gin (search_pairs(folded));

-- words is how far a file's reading is: '' waiting for it, 'none' for a
-- file that is not read (not a kind that is, encrypted, broken, no words),
-- 'done' when its words are in attachment_words. The files already here
-- that are of a kind that is read go to '' for the backfill to take up.
alter table attachments
    add column words text not null default 'none' check (words in ('', 'none', 'done'));

update attachments set words = ''
 where mime = 'application/pdf' or mime like 'text/plain%'
    or (mime = 'application/zip' and lower(filename) like '%.docx');
