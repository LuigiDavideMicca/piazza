-- what each account uploaded on a day, across every workspace: the budget of
-- MAX_UPLOAD_DAY_MB (I3 of the attack round). A row lives until the day
-- after next, swept with the uploads
create table upload_days (
  user_id bigint not null references users(id) on delete cascade,
  day date not null,
  bytes bigint not null check (bytes >= 0),
  primary key (user_id, day)
);
