-- 0.9: Greek loses its tonos, and Vietnamese keeps its letters.
--
-- 0130 took the accents off the Latin letters a to z and left every other
-- script alone. Two languages were left out of what their speakers expect:
--
-- Greek writes the stress of a word on it, with the tonos ("καλημέρα"), and
-- the dialytika over a vowel said apart ("Ευρωπαϊκή"); capitals carry none,
-- and a hurried hand leaves them off. From here on a Greek letter α to ω,
-- once folded, loses the marks on it as a Latin one does: "καλημέρα" is
-- "καλημερα", "ϊ" and "ΐ" are "ι", and the breathings and accents of
-- polytonic Greek go the same way. The final sigma was already the sigma:
-- casefold makes it one.
--
-- Vietnamese writes its tones as marks on its vowels, and 0130 took them
-- off - and with them the marks that are not tones but make letters of
-- their own: "ơ" and "ư" (the horn), "ă" (the breve), "â", "ê" and "ô" (the
-- circumflex). "phở" became "pho", the soup and every other word spelt
-- with those three letters at once. From here on a Vietnamese word loses its
-- tones - grave, acute, tilde, the hook above and the dot below - and keeps
-- its letters: "phở" is "phơ", "đường" is "đương", "Việt" is "viêt". "đ" was
-- a letter of its own already and stays one.
--
-- A word is Vietnamese when it holds a letter only Vietnamese writes: "ă",
-- "đ", "ơ" or "ư", the horn on its own, or one of the letters of the block
-- Unicode added for Vietnamese (U+1EA0 to U+1EF9: "ạ", "ả", "ấ", "ệ", "ở",
-- "ỹ"...). A word without one - "cà", "phê", "tôi" - is folded as 0130
-- folded it, the way French and Portuguese words with the same letters are,
-- since nothing in it says which of them it is. The fold of a word depends
-- on that word alone, so a word asked is folded as the same word written,
-- whatever surrounds either.
--
-- As in 0130, an index never notices that a function under it changed:
-- these are new functions with new names, 0135 and 0136 build their indexes
-- beside the old ones, concurrently, and 0137 drops the old ones.
--
-- search_strip takes a text already folded. Text that is all ASCII, or holds
-- no Latin or Greek letter with a mark and no loose mark, is returned as it
-- is; text with no Vietnamese in it is stripped in one pass, as 0130 did;
-- only text with a Vietnamese word in it is looked at a word at a time.
create function search_strip(folded text) returns text
language plpgsql immutable strict parallel safe as $$
declare
    word text;
    words text[] := '{}';
begin
    if octet_length(folded) = char_length(folded)
       or folded !~ '[\u00c0-\u024f\u0300-\u036f\u0370-\u03ff\u1e00-\u1fff]' then
        return folded;
    end if;
    if folded !~ '[\u0103\u0111\u01a1\u01b0\u031b\u1ea0-\u1ef9]' then
        return normalize(regexp_replace(normalize(folded, NFD), '([a-z\u03b1-\u03c9])[\u0300-\u036f]+', '\1', 'g'), NFC);
    end if;
    foreach word in array string_to_array(folded, ' ') loop
        if word ~ '[\u0103\u0111\u01a1\u01b0\u031b\u1ea0-\u1ef9]' then
            -- the five tones, wherever they sit among the word's marks
            word := regexp_replace(normalize(word, NFD), '[\u0300\u0301\u0303\u0309\u0323]', '', 'g');
        else
            word := regexp_replace(normalize(word, NFD), '([a-z\u03b1-\u03c9])[\u0300-\u036f]+', '\1', 'g');
        end if;
        words := array_append(words, normalize(word, NFC));
    end loop;
    return array_to_string(words, ' ');
end $$;

-- search_plain is a message as search compares it from 0.9: folded, and
-- stripped as above
create function search_plain(body text) returns text
language sql immutable parallel safe
return search_strip(search_fold(body));

-- what the index keeps of a message
create function search_plain_grams(body text) returns int[]
language sql immutable strict parallel safe
return search_pairs(search_plain(body));

-- what a question asks of the index: search_bare_asks, over the plain text
create function search_plain_asks(terms text[]) returns int[]
language sql immutable strict parallel safe
return (
    select coalesce(array_agg(distinct g.gram), '{}')
      from unnest(terms) as term
     cross join lateral unnest(search_plain_grams(term)) as g(gram)
     where g.gram not between 0 and 1114111
        or not exists (select 1 from unnest(search_plain_grams(term)) as two(gram) where two.gram not between 0 and 1114111));
