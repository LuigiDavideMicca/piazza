-- 0.6: letters and notifications in the reader's language. users.language
-- is what somebody chose in settings, '' to follow their browser; a page
-- has the browser to ask, a letter does not. This is what the browser
-- asked for when it was last heard - at sign-up, and when the choice is
-- saved in settings - and what a letter is written in while the choice is
-- ''. '' when it asked for none piazza speaks: English.
alter table users add column browser_language text not null default '';
