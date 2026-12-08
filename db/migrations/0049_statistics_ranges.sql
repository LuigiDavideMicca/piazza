-- outside a transaction
-- 0.7: the hourly count of the statistics reads the messages and the files
-- of the last day or two (api/statistics.go). Both tables are written in
-- the order of time, so a block range index finds a day among them at the
-- cost of a few pages, and costs a write next to nothing. Built
-- concurrently, so nobody waits for it; a run cut halfway starts over.
drop index concurrently if exists messages_created_brin;
create index concurrently messages_created_brin on messages using brin (created_at);
drop index concurrently if exists attachments_created_brin;
create index concurrently attachments_created_brin on attachments using brin (created_at);
