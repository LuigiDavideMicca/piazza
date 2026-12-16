-- 0.8: search finds "perché" for "perche", "año" for "ano" and "ação" for
-- "acao" - and the other way round. Italian, Spanish and Portuguese are
-- written with accents that a hurried hand, or a keyboard of another
-- country, leaves out.
--
-- search_fold (0026) stays what it was. What search compares from here on is
-- the folded text with the accents of the Latin letters taken off: each
-- letter a to z, once folded, loses the marks that sit on it ("é" is "e",
-- "ñ" is "n", "ç" is "c", "ü" is "u"). A mark on a letter of any other
-- script is kept: "й" is not "и" to a Russian, and "ガ" is not "カ" to
-- anybody. A letter that is its own letter and not one with a mark - "ø",
-- "æ", "ł" - is kept as it is.
--
-- The old index answers the old fold, and an index never notices that a
-- function under it changed: these are new functions with new names, the
-- index over them is built beside the old one, concurrently, by 0131 and
-- 0132, and only then is the old one taken away (0133). A piazza still
-- running the old code goes on reading the old index until it stops.
--
-- search_unmark takes a text already folded. Text that is all ASCII, or
-- holds no letter of the Latin ranges and no loose mark, is returned as it
-- is without being decomposed: that is most messages, and asking
-- costs a fraction of doing.
--
-- A function of plpgsql and not of SQL, unlike search_fold, on purpose:
-- postgres writes a SQL function into the query that calls it, and this one
-- names its text three times - search_fold would then be done three times
-- over. Measured on the 200,000 messages of scripts/search-bench.sql, the
-- recheck of a common word over every message took 300 ms written in SQL,
-- 190 ms in plpgsql, 95 ms with the fold alone.
create function search_unmark(folded text) returns text
language plpgsql immutable strict parallel safe as $$
begin
    if octet_length(folded) = char_length(folded)
       or folded !~ '[\u00c0-\u024f\u0300-\u036f\u1e00-\u1eff]' then
        return folded;
    end if;
    return normalize(regexp_replace(normalize(folded, NFD), '([a-z])[\u0300-\u036f]+', '\1', 'g'), NFC);
end $$;

-- search_bare is a message as search compares it now: folded, and bare of
-- the accents of its Latin letters
create function search_bare(body text) returns text
language sql immutable parallel safe
return search_unmark(search_fold(body));

-- what the index keeps of a message, as search_grams did of the fold
create function search_bare_grams(body text) returns int[]
language sql immutable strict parallel safe
return search_pairs(search_bare(body));

-- what a question asks of the index: search_asks, over the bare text
create function search_bare_asks(terms text[]) returns int[]
language sql immutable strict parallel safe
return (
    select coalesce(array_agg(distinct g.gram), '{}')
      from unnest(terms) as term
     cross join lateral unnest(search_bare_grams(term)) as g(gram)
     where g.gram not between 0 and 1114111
        or not exists (select 1 from unnest(search_bare_grams(term)) as two(gram) where two.gram not between 0 and 1114111));
