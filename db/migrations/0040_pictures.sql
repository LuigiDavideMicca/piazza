-- 0.6: a picture in a room is shown from a small copy of itself, made after
-- it is uploaded (api/pictures.go), and with its size known before it is
-- loaded, so the room does not jump when it arrives.
--
-- width and height are the picture's as it is meant to be seen (a photograph
-- taken on its side is as tall as it is shown); null for a file that is not
-- a picture, or one not looked at yet.
--
-- thumb is how far its copies are: '' waiting for them, 'none' for a file
-- that has none (not a picture, too large to decode, broken), or the type
-- they were written in (image/jpeg, image/png). The rows already here start
-- at 'none', and their pictures go back to '' for the backfill to take up:
-- one update of the picture rows only, not of every file.
alter table attachments
    add column width  integer check (width > 0),
    add column height integer check (height > 0),
    add column thumb  text not null default 'none'
        check (thumb in ('', 'none', 'image/jpeg', 'image/png'));

update attachments set thumb = ''
 where mime in ('image/png', 'image/jpeg', 'image/gif', 'image/webp');

alter table attachments alter column thumb set default '';
