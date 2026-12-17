-- how piazza looks to its person, on every device they sign in on:
-- light, dark or what the system says; the messages roomy or close; and
-- more contrast than the four hours give, or only when the system asks
alter table users
  add column theme text not null default 'system' check (theme in ('light', 'dark', 'system')),
  add column density text not null default 'comfortable' check (density in ('comfortable', 'compact')),
  add column contrast text not null default 'system' check (contrast in ('system', 'more'));
