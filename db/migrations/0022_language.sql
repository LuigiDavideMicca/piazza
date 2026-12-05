-- the language somebody reads piazza in: '' follows their browser
alter table users add column language text not null default '';
