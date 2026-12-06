-- search answered a question of three letters or more through the trigram
-- index of 0008, and read every message for anything shorter. In Chinese,
-- Japanese and Korean a word is often two characters, and nothing separates
-- one from the next: there, search read the whole table every time.
--
-- What is indexed from here on is every character of a message and every
-- pair of characters that touch, after the text is folded. A question of one
-- character asks the index for that character, a longer one for each of its
-- pairs, and what the index hands back is then checked against the folded
-- text itself, since a message may hold all the pairs without holding them
-- in a row. One index answers every script the same way: there is no list of
-- languages here to keep.
--
-- This file only makes the functions; 0027 builds the index, outside a
-- transaction, so that nobody waits on it. docs/search.md has the whole of it.

-- search_fold is the text as search compares it: compatibility forms brought
-- to the plain ones (full-width "ＡＢＣ" is "abc", half-width "ｶ" is "カ", the
-- wide space of a Chinese keyboard is a space), case folded ("Straße" is
-- "strasse"), and a line break or a tab made a space. The stored side and the
-- asked side both go through it, and only through it.
--
-- Text that is all ASCII is its own normal form, and most of the rest is
-- already in it, which is asked before normalize() is; a message of one line
-- has no break to make a space of, which is asked before translate() is.
-- Asking first is what the fold costs on most messages, and it is a third of
-- doing both to every one.
--
-- pg_unicode_fast is postgres's own table of Unicode, the same on every
-- machine: the database's locale, which an operator chose and an upgrade of
-- the operating system may change, has no say in what the index holds.
--
-- Not strict, so that postgres writes it into the query that calls it.
create function search_spaces(body text) returns text
language sql immutable parallel safe
return case when strpos(body, chr(10)) > 0 or strpos(body, chr(13)) > 0 or strpos(body, chr(9)) > 0
            then translate(body, chr(9) || chr(10) || chr(13), '   ') else body end;

create function search_fold(body text) returns text
language sql immutable parallel safe
return casefold(case when octet_length(body) = char_length(body) or body is nfkc normalized
                     then search_spaces(body) else normalize(search_spaces(body), NFKC) end collate "pg_unicode_fast");

-- search_pairs takes a text already folded and gives a number for each
-- character that is not a space, and one for each pair of neighbours neither
-- of which is. A space is the space and whatever sorts below it.
--
-- Numbers, because an index of them is built in a fifth of the time one of
-- strings takes, which postgres would sort by the rules of a language. A
-- character alone is its code point. A pair is its first character in the
-- high sixteen bits and its second in the low: no pair is as small as a code
-- point, so the two are never taken for each other. A character beyond the
-- first 65,536 - an emoji, a rare ideograph - does not fit a half, and is
-- given one of the 2,048 values no character has, the surrogates: a pair
-- with one in it may be taken for another such pair, never for a pair of
-- ordinary characters, and search checks those terms against the text.
--
-- A gram said twice is written twice: the index keeps one of each by itself.
-- A loop, not a query: as a query over the characters it took four times as
-- long, and this runs once for every message written and every one indexed.
create function search_pairs(folded text) returns int[]
language plpgsql immutable strict parallel safe as $$
declare
    c text[] := string_to_array(folded, null);
    n int := coalesce(array_length(c, 1), 0);
    grams int[] := '{}';
    was int := 32;
    code int;
begin
    for i in 1..n loop
        code := ascii(c[i]);
        if code > 32 then
            grams := array_append(grams, code);
            if code > 65535 then
                code := 55296 | (code & 2047);
            end if;
            if was > 32 then
                grams := array_append(grams, (was << 16) | code);
            end if;
        end if;
        was := code;
    end loop;
    return grams;
end $$;

-- search_grams is what the index keeps of a message. Written as a body
-- postgres reads when the function is made, not when it is called: an index
-- is built, analysed and restored from a backup with a search path that holds
-- nothing of ours, and a function found by its name there is not found.
create function search_grams(body text) returns int[]
language sql immutable strict parallel safe
return search_pairs(search_fold(body));

-- search_asks is what a question asks the index for: the pairs of each term,
-- and the character itself of a term that is only one. A pair already says
-- both its characters, and the list of every message holding an "e" is not
-- one to read when the question was "budget". 1114111 is the last code point
-- there is: what is not between zero and it is a pair.
create function search_asks(terms text[]) returns int[]
language sql immutable strict parallel safe
return (
    select coalesce(array_agg(distinct g.gram), '{}')
      from unnest(terms) as term
     cross join lateral unnest(search_grams(term)) as g(gram)
     where g.gram not between 0 and 1114111
        or not exists (select 1 from unnest(search_grams(term)) as two(gram) where two.gram not between 0 and 1114111));
