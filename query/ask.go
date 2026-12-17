package query

import (
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// How a match is weighed, best first. Every hit holds every term, so what
// tells two hits apart is how it holds them, and when it was said:
//
//	( 1
//	  + PhraseWeight    if the words stand in a row as they were typed
//	  + WordWeight    x the share of the terms that stand as words of their own
//	  + BrevityWeight x the share of the message the terms are, at most 1
//	) x ( RecencyFloor + (1 - RecencyFloor) x 2^(-age / RecencyHalfLife) )
//
// The second factor is why a chat's search is not a library's: of two
// messages that match alike, the one from this week is the one looked for.
// It halves its distance to the floor every sixty days and never goes below
// it, so that age can cost a match one step - words in a row from last year
// still come before the same words scattered in a message of this morning -
// and never buries it.
const (
	PhraseWeight    = 1.0
	WordWeight      = 0.6
	BrevityWeight   = 0.4
	RecencyFloor    = 0.6
	RecencyHalfLife = 60 * 24 * time.Hour
)

// Ask is a page of a search, as the database is asked for it: who asks, what
// was typed, and the terms once the database has folded them.
type Ask struct {
	Workspace, User int64
	// the searcher's role in the workspace: a guest reads only the rooms
	// they are a member of
	Role string
	Query
	// the terms as search_plain gives them (folded, the accents of Latin
	// and Greek letters taken off, a Vietnamese word's tones), the words folded as one text,
	// and what the index is asked for: an int[] as postgres writes one
	Folded []string
	Whole  string
	Grams  string
	// newest first: only what is below this id, when it is not zero
	Below int64
	// best first: the instant ages are counted from, the same on every page
	// of one search, and the score and id of the last hit of the page before
	At    time.Time
	Paged bool
	Score float64
	Last  int64
	Limit int
}

// Newest reports whether the hits come newest first: asked for, or nothing
// to weigh them by
func (a Ask) Newest() bool { return a.New || len(a.Folded) == 0 }

// Exact reports whether the index alone says a message holds the term: one
// character, or two that touch, are each a single entry of it. Anything
// longer is checked against the text, and so is a term with a character
// beyond the first 65,536 in it, which the index keeps a part of in a pair.
func Exact(term string) bool {
	n := 0
	for _, r := range term {
		if n++; n > 2 || r <= ' ' || r > 0xffff {
			return false
		}
	}
	return n > 0
}

// Spaced reports whether a term is in a script that puts spaces between its
// words, where standing as a word of its own means something. Chinese and
// Japanese do not, nor do Thai, Lao, Khmer and Burmese; Korean does.
func Spaced(term string) bool {
	for _, r := range term {
		if unicode.In(r, unicode.Han, unicode.Hiragana, unicode.Katakana, unicode.Thai, unicode.Lao, unicode.Khmer, unicode.Myanmar) {
			return false
		}
	}
	return true
}

// Hits writes the query that finds a page of a search: the ids of its
// messages and what each weighs, in order, reading no more of a message than
// it must. What a hit shows is fetched afterwards, for the few that are shown.
//
// Who may read what is one condition, the last, and is in every statement
// this writes: a message is found only in a room of the workspace that is
// public, for anybody but a guest, or that the searcher is a member of. It is
// the rule a room is opened by, asked once of every room of the workspace
// and not once for every message: the rooms the searcher may read are listed
// first, and a message is in one of them or is not found.
//
// Nothing that was typed is written into the statement: it travels beside
// it, as the arguments.
func (a Ask) Hits() (string, []any) {
	var args []any
	arg := func(v any) string {
		args = append(args, v)
		return "$" + strconv.Itoa(len(args))
	}
	// what is asked of a message alone, and what is asked of what it is in
	own := []string{`m.deleted_at is null`}
	var rest []string
	folded := false
	if len(a.Folded) > 0 {
		own = append(own, `search_plain_grams(m.body) @> `+arg(a.Grams)+`::int[]`)
		for _, term := range a.Folded {
			if !Exact(term) {
				folded = true
				rest = append(rest, `strpos(f.folded, `+arg(term)+`) > 0`)
			}
		}
	}
	if a.HasLink {
		own = append(own, `m.body ~* 'https?://'`)
	}
	if !a.After.IsZero() {
		own = append(own, `m.created_at >= `+arg(a.After)+`::timestamptz`)
	}
	if !a.Before.IsZero() {
		own = append(own, `m.created_at < `+arg(a.Before)+`::timestamptz`)
	}
	if a.Newest() && a.Below > 0 {
		own = append(own, `m.id < `+arg(a.Below))
	}
	if a.From != "" {
		rest = append(rest, `m.user_id = (select u.id from users u where u.username = `+arg(a.From)+`)`)
	}
	if a.HasFile {
		rest = append(rest, `exists (select 1 from attachments a where a.message_id = m.id)`)
	}
	room := ""
	if a.In != "" {
		named := arg(a.In)
		room = ` and (c.slug = ` + named + ` or lower(c.name) = ` + named + `)`
	}
	rest = append(rest, `m.channel_id = any (array(
       select c.id from channels c
        where c.workspace_id = `+arg(a.Workspace)+room+`
          and ((c.kind = 'public' and `+arg(a.Role)+` <> 'guest')
            or exists (select 1 from channel_members cm where cm.channel_id = c.id and cm.user_id = `+arg(a.User)+`))))`)

	// With terms, the messages the index names are taken first and
	// everything else is asked of those: `offset 0` holds postgres to that.
	// Left to choose, it has gone through the rooms one at a time and
	// crossed the index with each room's own list of messages: forty lists
	// read for a word said once. Without terms there is no index to start
	// from, and the way is postgres's to choose.
	from := `
  from messages m`
	if len(a.Folded) > 0 {
		from = `
  from (select m.id, m.channel_id, m.user_id, m.body, m.created_at
          from messages m
         where ` + strings.Join(own, `
           and `) + `
        offset 0) m`
	} else {
		rest = append(own, rest...)
	}
	// the message folded once for every condition that reads it: `offset 0`
	// again, which keeps postgres from writing the fold out in each of them
	const fold = `
 cross join lateral (select search_plain(m.body) as folded offset 0) f`
	where := `
 where ` + strings.Join(rest, `
   and `)

	if a.Newest() {
		if folded {
			from += fold
		}
		return `select m.id, 0::float8 as score` + from + where + `
 order by m.id desc limit ` + arg(a.Limit), args
	}
	score := `1`
	if len(a.Folded) > 1 {
		folded = true
		score += fmt.Sprintf(` + %g * (strpos(f.folded, %s) > 0)::int`, PhraseWeight, arg(a.Whole))
	}
	// a term in a script that puts no space between its words has no edges
	// to stand between: it is not asked, and counts for none
	var words []string
	length := 0
	for _, term := range a.Folded {
		if Spaced(term) {
			folded = true
			words = append(words, `(f.folded ~ `+arg(WordPattern(term))+`)::int`)
		}
		length += utf8.RuneCountInString(term)
	}
	if len(words) > 0 {
		score += fmt.Sprintf(` + %g * (%s) / %d`, WordWeight, strings.Join(words, " + "), len(a.Folded))
	}
	score += fmt.Sprintf(` + %g * least(1, %d / greatest(char_length(m.body), 1)::float8)`, BrevityWeight, length)
	// 2^(-age / half life), the age in seconds and never below zero. Counted
	// from the second the search began, which is as much of that instant as
	// Next carries to the page after: a later page that counted from anywhere
	// else would weigh every message a little differently, and lose its place
	decay := -math.Ln2 / RecencyHalfLife.Seconds()
	score = fmt.Sprintf(`(%s) * (%g + %g * exp(%g * greatest(date_part('epoch', %s::timestamptz - m.created_at), 0)))`,
		score, RecencyFloor, 1-RecencyFloor, decay, arg(a.At.Truncate(time.Second)))
	if folded {
		from += fold
	}
	hits := `select s.id, s.score from (
select m.id, ` + score + ` as score` + from + where + `
) s`
	// two hits never weigh the same and say the same id: the pair is an order
	// with no ties, and the page after starts right below the last
	if a.Paged {
		hits += `
 where (s.score, s.id) < (` + arg(a.Score) + `::float8, ` + arg(a.Last) + `::bigint)`
	}
	return hits + `
 order by s.score desc, s.id desc limit ` + arg(a.Limit), args
}

// Next is where the page after starts, best first: the instant the search
// began, and the id and the score of the last hit. The score travels as its
// bits, so that the one compared on the next page is the one that was computed.
func (a Ask) Next(score float64, id int64) string {
	return fmt.Sprintf("%d-%d-%x", a.At.Unix(), id, math.Float64bits(score))
}

// Resume reads what Next wrote, and reports whether it could.
func (a *Ask) Resume(next string) bool {
	parts := strings.Split(next, "-")
	if len(parts) != 3 {
		return false
	}
	at, err1 := strconv.ParseInt(parts[0], 10, 64)
	id, err2 := strconv.ParseInt(parts[1], 10, 64)
	bits, err3 := strconv.ParseUint(parts[2], 16, 64)
	score := math.Float64frombits(bits)
	if err1 != nil || err2 != nil || err3 != nil || at <= 0 || id <= 0 || math.IsNaN(score) || math.IsInf(score, 0) {
		return false
	}
	a.At, a.Last, a.Score, a.Paged = time.Unix(at, 0), id, score, true
	return true
}
