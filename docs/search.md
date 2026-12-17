# Search: how it is built, and what it costs

[Using piazza](using-piazza.md#finding-things) says what search does for the person typing. This page is for whoever runs an instance or changes the code: what is indexed, how a match is weighed, what was measured, and what an update that brings it does to a database with history in it.

## What is asked

`query.Parse` reads the box. What is not a filter is a **term**: a word, or the words between two quotes. A message is found when it holds every term, anywhere - inside a longer word too, which is the only way to find a word in a script that puts no space before the next one. `東京都の予算` is one term and is found where it stands whole; `预算　会议`, with the wide space of a Chinese keyboard, is two.

Nothing typed is written into the statement: `query.Ask.Hits` writes it, and the terms travel beside it as arguments. `query/ask_test.go` reads the statement for every kind of search and holds it to that, and to the rule below.

## Who may find what

One condition, the last of every statement search writes:

```sql
m.channel_id = any (array(
  select c.id from channels c
   where c.workspace_id = $workspace
     and ((c.kind = 'public' and $role <> 'guest')
       or exists (select 1 from channel_members cm where cm.channel_id = c.id and cm.user_id = $me))))
```

A room of the workspace that is public, for anybody but a guest, or a room the searcher is a member of: the rule a room is opened by (`readableChannel`), asked once of every room and not once for every message. `in:` narrows that list and cannot widen it. `probes/find.ts` asks a running piazza for what a member outside a private room, a guest, a stranger to a conversation and a member of another workspace must not find, with words, single characters, phrases and filters, in both orders.

## The fold

Both sides of every comparison go through one function of the database, `search_plain` (migration `0134`; in 0.8 `search_bare`, of `0130`; before it `search_fold`, of `0026`), and through nothing else:

- compatibility forms are brought to the plain ones (Unicode NFKC): full-width `ＡＢＣ` is `abc`, half-width `ｶﾞｲﾄﾞ` is `ガイド`, the wide space is a space, `ﬁ` is `fi`;
- case is folded with postgres's own Unicode table (`casefold`, collation `pg_unicode_fast`): `Straße` is `strasse`, and the database's locale has no say in it;
- a line break or a tab is a space;
- from 0.8, a Latin letter loses the accents on it (`search_strip`; `search_unmark` in 0.8): the text is decomposed (NFD), every mark of the block U+0300-U+036F that follows a letter `a` to `z` is taken away, and from 0.9 one that follows a Greek letter `α` to `ω`, and what is left is composed again (NFC). `perché` is `perche`, `mañana` is `manana`, `ação` is `acao`, `Müller` is `muller`, and from 0.9 `καλημέρα` is `καλημερα` and `Ευρωπαϊκή` is `ευρωπαικη`. A mark on a letter of another script is the letter's own and stays: `й` is not `и`, `ガ` is not `カ`. A letter that is a letter of its own and not one with a mark - `ø`, `æ`, `ł`, `ß` before the fold made it `ss` - stays as it is.
- from 0.9, a Vietnamese word loses its tones and keeps its letters. Its five tones are marks (grave, acute, tilde, the hook above, the dot below) and go; the horn of `ơ` and `ư`, the breve of `ă` and the circumflex of `â`, `ê`, `ô` make letters of their own and stay, and so does `đ`: `phở` is `phơ`, `đường` is `đương`, `Việt` is `viêt`. A word is taken as Vietnamese when it holds a letter only Vietnamese writes (`ă`, `đ`, `ơ`, `ư`, or one of the block U+1EA0-U+1EF9, `ạ` to `ỹ`). A word without one - `cà`, `phê`, `tôi` - cannot be told from French or Portuguese, and is folded as they are: `phê` is `phe`. The fold of a word depends on that word alone, so a word asked is folded as the same word written.

The fold is the same on both sides, so a word typed with its accents finds it without them too, and `ano` and `año` find each other: the one price of it, and the one every chat that folds accents pays. The page marks what was found by folding the message the same way, a letter at a time (`lib/search.ts`), so a hit written wide, or with its accents, is marked whole for a term typed narrow and bare.

This needs Postgres 18 (`casefold`, `pg_unicode_fast`) and a database in UTF-8, which is what the compose file makes.

## The index

Trigrams, which `0008` indexed, cannot answer a question of one or two characters, and that is most questions in Chinese, Japanese and Korean. From `0027` on the index holds, for every message that is not deleted, **each character and each pair of characters that touch** in the folded text, spaces left out. It is a GIN index over an expression, `search_plain_grams(body)` (`search_bare_grams(body)` in 0.8, `search_grams(body)` before): no column was added to `messages`, and nothing keeps it up to date but postgres.

Each gram is kept as a number and not as a string: postgres sorts strings by the rules of a language, and the same index took five times as long to build that way. A character alone is its code point; a pair is its first character in the high sixteen bits and its second in the low. A character beyond the first 65,536 (an emoji, a rare ideograph) does not fit a half and is given one of the 2,048 values no character has, so a pair with one in it may be taken for another such pair, and never for a pair of ordinary characters.

A question asks the index for the pairs of each term, or for the character itself when the term is one (`search_asks`). The index answers with every message that holds all of them, which is not yet every message that holds the term: `anna` holds the pairs of `nana`. So each term longer than two characters is then looked for in the folded message itself (`strpos`), and only what passes is a hit. A term of one or two ordinary characters is exactly one entry of the index, and is not checked twice.

The statement takes the index's answer first and asks everything else of those messages (`offset 0` holds postgres to that order). Left to choose, it has crossed the index with every room's own list of messages, one room at a time.

`messages_body_trgm` stays: `has:link` reads it.

## The order

Best match first, unless `sort:new` asks for the newest. Every hit holds every term, so what tells two hits apart is how they hold them and when they were said (`query/ask.go`):

```
score = ( 1
          + 1.0   if the words stand in a row, as typed
          + 0.6 x the share of the terms that stand as words of their own
          + 0.4 x the share of the message the terms are, at most 1
        ) x ( 0.6 + 0.4 x 2^(-age / 60 days) )
```

- *In a row*: the whole of what was typed, quotes removed, found as one piece. Only with two terms or more.
- *Words of their own*: `invoice` in "the invoice came", not in "invoices". A term in a script without spaces has no edges to stand between and counts for none.
- *Share of the message*: a message that is little more than the question comes before a page that mentions it.
- *Age*: the second factor goes from 1 to 0.6 and halves its distance to 0.6 every sixty days. Of two messages that match alike the newer is first; age can cost a match one step - words in a row from last year still come before the same words scattered in a message of this morning - and never buries it.

Ties are settled by id, newest first, so the order has none. The page after starts right below the last hit of the page before (`from=`, what the answer gave as `next`): it carries the second the search began, from which every page counts ages, and the score and id of that hit. Messages said between two pages move nothing, and no hit is shown twice or skipped. Newest first pages by id (`before=`), as it did.

A search made of filters alone has nothing to weigh by, and is newest first.

## What was measured

On the development database (Postgres 18.7 in Docker on a laptop, `shared_buffers` 128 MB, `work_mem` 4 MB - the image's defaults), with `scripts/search-bench.sql`: 200,000 messages over two years in one workspace of forty rooms, three in ten English, two Italian, two Chinese, one Japanese, one Korean, and one mixing two scripts; each language has some sixty common words drawn unevenly and a long tail of made-up ones. The table is 27 MB, the index 23 MB; the trigram index beside it is 36 MB.

`api/search_bench_test.go` runs the statement the handler runs, under `explain (analyze, buffers, timing off)`, twenty-five times for each question, and keeps the best: the machine was doing other work, and the best run is the one least disturbed by it. `timing off` because the clock read at every row of every node costs more, in a container, than the work it times; the total is still measured.

```
createdb piazza_bench        # then start piazza once on it, so the migrations run
psql -d piazza_bench -f scripts/search-bench.sql
SEARCH_BENCH=1 DATABASE_URL=.../piazza_bench SESSION_SECRET=... go test ./api -run SearchBench -v
```

Every question with words was answered by a bitmap scan of `messages_body_plain`; none read the table from end to end. Measured again for 0.9, on 17 December 2026, on the same table, the same machine and the same image, with the machine busy with other work; the 0.7 figures were taken on a quieter run, and are about half of these where a question names many messages. The order of things is the same.

| Asked | What it is | Named by the index | Found | Best of 25, ms |
| --- | --- | ---: | ---: | ---: |
| `の` | 1 char, ja | 6,858 | 6,239 | 18.5 |
| `算` | 1 char, zh | 7,498 | 6,764 | 18.9 |
| `의` | 1 char, ko | 2,809 | 2,514 | 36.0 |
| `z` | 1 char, latin | 31,674 | 28,345 | 266.3 |
| `预算` | 2 chars, zh | 4,792 | 4,325 | 8.3 |
| `京海` | 2 chars, zh, rare | 1 | 1 | 0.2 |
| `会議` | 2 chars, ja | 2,759 | 2,510 | 5.1 |
| `to` | 2 chars, latin | 51,179 | 46,133 | 342.5 |
| `회의` | word, ko | 2,809 | 2,514 | 21.0 |
| `リリース` | word, ja | 2,396 | 2,199 | 18.7 |
| `budget` | word, en | 3,306 | 2,987 | 30.5 |
| `fattura` | word, it | 2,818 | 2,487 | 35.3 |
| `kesfengil` | word, rare | 23 | 7 | 1.7 |
| `udge` | part of a word | 3,306 | 2,987 | 22.3 |
| `the` | word, the commonest | 59,532 | 53,502 | 380.5 |
| `budget report` | 2 words | 141 | 123 | 4.3 |
| `deploy server staging` | 3 words | 7 | 7 | 4.2 |
| `预算 会议` | 2 words, zh | 543 | 488 | 4.2 |
| `"budget report"` | phrase | 141 | 12 | 3.4 |
| `"会議です"` | phrase, ja | 445 | 403 | 3.9 |
| `budget 预算` | mixed scripts | 10 | 10 | 1.7 |
| `ＢＵＤＧＥＴ` | wide letters | 3,306 | 2,987 | 26.6 |
| `budget sort:new` | word, newest first | 3,306 | - | 17.8 |
| `の sort:new` | 1 char, newest first | 6,858 | - | 9.4 |
| `budget from:bench3 in:room4` | word and filters | 3,306 | 0 | 4.9 |
| `budget` | second page | 3,306 | - | 31.3 |

*Found* is what was put in order before the page was cut; for the two asked newest first and for the second page it is left out. What the time follows is the third column. The index itself answers in a millisecond or two whatever is asked; each message it names is then fetched and, to be put in order, weighed, at 1 to 6 microseconds each. A question of several words, a phrase, or a word a team seldom says is answered in two to five milliseconds; one or two characters of Chinese or Japanese, said in one message of thirty, in five to twenty; a word said in one message of sixty, in twenty to forty. What everybody says all the time - `the`, `to`, one Latin letter - names a quarter of the table and takes a quarter of a second or more on this one, and grows with it: nothing here cuts that short, and the forty searches a minute each account is allowed are what bound it.

Newest first costs less than best first for the same words: nothing is weighed, and a term of one or two characters is not even read.

## What the update does

### 0.9: Greek and Vietnamese

`0134` makes four functions - `search_strip`, `search_plain`, `search_plain_grams`, `search_plain_asks` - and touches no table. As in 0.8, the old functions are not changed under their indexes: `0135` builds `messages_body_plain` beside `messages_body_bare`, concurrently, `0136` the same for the words of files (`attachment_words_plain`), and `0137` drops the two indexes of 0.8, concurrently. Each runs outside a transaction and begins by dropping what an interrupted run of it left. A piazza of 0.8 still running meanwhile answers from its own index until `0137`, and after it answers right, without an index.

The words of sealed files are indexed by blind numbers made in the app (below); their version moves from `g2` to `g3`, and the pass of `api/atrest.go` makes them again at the first start, as it does for a new key. Until it is through, a sealed file indexed by 0.8 is not found by its words.

Measured on the 200,000 messages of `scripts/search-bench.sql`, on a machine busy with other work: the new index took **14 seconds to build**, as long as the index of 0.8 built beside it for the comparison (15), and is the same 23 MB. Text with no Latin or Greek letter with a mark is returned as it is, and text with no Vietnamese word in it is stripped in one pass as in 0.8; only a message with a Vietnamese word in it is looked at a word at a time. Checking a common word against every message took the same as with 0.8's fold (485 against 456 ms, and 575 against 614 on a second run: the noise is larger than the difference). On these messages, none of them Greek or Vietnamese, the new fold gives every one the same text as 0.8's.

### 0.8: accents

`0130` makes four functions - `search_unmark`, `search_bare`, `search_bare_grams`, `search_bare_asks` - and touches no table; `search_fold` and the others stay as they were. An index never notices that a function under it changed, so the old ones are not changed: `0131` builds `messages_body_bare` beside `messages_body_grams`, concurrently, and `0132` the same for the words of files, `attachment_words_bare`. Only then does `0133` drop the two old indexes, concurrently too. Each runs outside a transaction and begins by dropping what an interrupted run of it left, as `0027` does. A piazza of the version before, still running while a new one starts - or while `piazza migrate up` is run by hand - goes on answering from its own index until `0133`, and after it answers right, without an index; it is not meant to run long that way.

Measured on the 200,000 messages of `scripts/search-bench.sql`, on a laptop shared with other work: the new index took **ten seconds to build, as `0027`'s does** (the old index, built again beside it for the comparison, took between thirteen and twenty), and is the same 23 MB. `search_unmark` is plpgsql and not SQL on purpose: postgres writes a SQL function into the query that calls it, and this one names its text three times, which did the fold three times over. Checking a common word against every message took about twice what it takes with the fold alone (190 against 95 ms on a quiet run); that is the cost a question that names a quarter of the table pays, and a question of a word said seldom does not notice it. Every message written costs a few microseconds more.

`0026` makes four functions and touches no table. `0027` builds the index, and is the first migration that runs outside a transaction (`db.go`, `migrateOutside`): `create index concurrently` takes no lock that stops anybody reading or writing `messages`, at the price of reading the table twice.

Measured on the same machine and table: **about ten seconds for 200,000 messages, five for every 100,000** (six seconds on the quietest run, sixteen on the busiest), with postgres's default `maintenance_work_mem`. As with every migration, the app does not open its port until it is done: a piazza with a million messages starts about a minute later than usual, once. A second container of the previous version, if one is still running, goes on serving meanwhile.

If the build is interrupted - the container stopped, the database restarted - postgres keeps an index it marks as not valid and never uses. The migration is not recorded, runs again at the next start, and begins by dropping that index.

After the update every message written or edited costs the database some 50 microseconds more, which is the fold and the grams of a message of ordinary length.

## Inside files

From 0.7 the words of a pdf, a `.docx` and a file of text are read by the work queue (`api/filewords.go`, package `filetext`) and kept in `attachment_words`: as they were, for the line a result shows, and folded by `search_fold`, for an index - the same grams as the messages' (migrations `0044` and `0045`). From 0.9 that index is over `search_pairs(search_strip(folded))` (`0136`; `search_unmark` in 0.8), and the column keeps the fold as it was. A question asks that index for the pairs of its terms and checks each longer term against the folded words with `strpos`, as it does for messages, under the same rule of who may read what: a file is found when its message is not deleted and its room is one the searcher may read, the condition `readableWhere` puts on every list of files. They are the files of the first page of a search by words, after the ones whose name matches, eight at most, the newest first; they are not weighed.

**With the files sealed** (a `DATA_KEY` set, [files at rest](files-at-rest.md)), so are their words. `body` is kept sealed for its row, as the database's other secrets are, `folded` is left empty, and the index is on `grams` (migrations `0111` and `0112`): the same grams `search_plain_grams` makes (the fold as `0134` strips it; `search_bare_grams` of `0130` in 0.8), each replaced by a number made with a key derived from `DATA_KEY` - HMAC-SHA256 of the gram, cut to 32 bits. A question asks for the numbers of its own grams, under every key the server holds, so that what a previous key indexed is found while it is indexed again. What the index hands back may hold the pairs without the term, as before; the words of each are opened here, folded by the database with `search_bare` as the terms were, and checked, a page of forty at a time, five pages at most. A row from before the files were sealed is found as it was until the pass of `api/atrest.go` seals it. The numbers are a blind index, not encryption: the same pair is the same number in every file, so somebody with the database can count them and tell which files share them, and guess a word from how often its pairs come. They keep the words out of a dump read as it is, and no more. If `search_bare` or `search_pairs` ever change, the sealed rows cannot be indexed again in SQL, where the words are not: the pass must, with `wordsIndex` in `api/filewords.go` changed (`g2` in 0.8, `g3` since 0.9).

What is read is bounded before it is complete: 32 MB of file, 128 MB inflated in all, 300 pages, 100,000 characters, thirty seconds, one file at a time. A pdf is read without its cross-reference table - every object is found where it begins, and the objects of object streams by the stream's own index - and its text through each font's map to Unicode, or Windows' code page for a simple font without one. Where a word ends is guessed from where each run of text is put: a line drawn in pieces, as browsers print Chinese and Japanese, is not cut by spaces that were never there. Not read: an encrypted pdf, the text of a scan, a font that maps its glyphs to nothing, LZW and image filters. `FILE_SEARCH=off` reads nothing and forgets what was read.

## What is not there

- No stemming: `invoice` finds `invoices` because it is part of it, `ran` does not find `run`.
- Accents are taken off Latin and Greek letters, and tones off Vietnamese words; a mark on a letter of another script stays. A Vietnamese word typed with no marks at all - `pho` for `phở` - does not find it: `phơ` does, and `phờ`, and `phở`. A Vietnamese word whose letters are all ones French or Portuguese also write (`phê`, `tôi`) is folded as theirs are: `tôi` is `toi`, while `tối`, whose tone sits on its circumflex, is `tôi`. So `tôi` finds `tôi` and not `tối`, which `tối` and `tồi` find.
- No list of words too common to look for.
- A search across workspaces.
- The weights are constants in `query/ask.go`, chosen by reading results and not fitted to anybody's judgments of them.
