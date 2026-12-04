-- where accounts start from an invite, the invite that let an account in
-- belongs to that account: nobody else signs up or walks in through it. It
-- goes with the account, or deleting one would hand its link to the next person
alter table invites add column claimed_by bigint references users(id) on delete cascade;
