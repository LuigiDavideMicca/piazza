-- the theme of the hour: dark at night and light by day, by the clock of
-- whoever looks, as piazza was until 0.8 - and everybody's again until
-- they choose otherwise. 0191 is left as it ran, since a migration that
-- ran is never changed: here its check learns the fourth word, the column
-- its new default, and the "system" it gave everybody becomes the hour.
-- An instance coming from 0.8 runs both at once, so nobody there had
-- chosen yet; light and dark, chosen on a 0.9 before its release, are kept
alter table users drop constraint users_theme_check;
alter table users
  add constraint users_theme_check check (theme in ('hour', 'light', 'dark', 'system')),
  alter column theme set default 'hour';
update users set theme = 'hour' where theme = 'system';
