// Package query reads what somebody typed into the search box: words to
// find, and among them the few that say where to look.
//
//	budget from:ada in:general has:file after:2026-01-01
package query

import (
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

type Query struct {
	// what is left once the filters are taken out, as one phrase
	Words string
	// a username, without its @
	From string
	// a room, by its name or address, without its #
	In string
	// only messages that carry a file, or a link
	HasFile bool
	HasLink bool
	// said before the start of that day, or from it on: zero when not asked
	Before time.Time
	After  time.Time
}

// Filtered reports whether anything but words was asked
func (q Query) Filtered() bool {
	return q.From != "" || q.In != "" || q.HasFile || q.HasLink || !q.Before.IsZero() || !q.After.IsZero()
}

func day(s string) (time.Time, bool) {
	t, err := time.Parse("2006-01-02", s)
	return t, err == nil
}

// Parse takes the filters out of what was typed. A filter it does not know,
// or one whose value it cannot read, stays among the words: somebody
// searching for "re: budget" or "from:the top" is looking for those words.
func Parse(raw string) Query {
	var q Query
	var words []string
	for _, field := range strings.Fields(raw) {
		key, value, found := strings.Cut(field, ":")
		value = strings.TrimSpace(value)
		if !found || value == "" {
			words = append(words, field)
			continue
		}
		switch strings.ToLower(key) {
		case "from":
			q.From = strings.ToLower(strings.TrimPrefix(value, "@"))
		case "in":
			q.In = strings.ToLower(strings.TrimPrefix(value, "#"))
		case "has":
			switch strings.ToLower(value) {
			case "file", "files", "attachment":
				q.HasFile = true
			case "link", "links", "url":
				q.HasLink = true
			default:
				words = append(words, field)
			}
		case "before":
			if t, ok := day(value); ok {
				q.Before = t
			} else {
				words = append(words, field)
			}
		case "after":
			if t, ok := day(value); ok {
				q.After = t
			} else {
				words = append(words, field)
			}
		default:
			words = append(words, field)
		}
	}
	q.Words = strings.Join(words, " ")
	return q
}

// HasWord reports whether body says word as a word of its own: "invoice"
// is not in "invoices", "c++" is in "is it c++?"
func HasWord(body, word string) bool {
	edge := func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) }
	for at := 0; ; {
		i := strings.Index(body[at:], word)
		if i < 0 {
			return false
		}
		start, end := at+i, at+i+len(word)
		before, _ := utf8.DecodeLastRuneInString(body[:start])
		after, _ := utf8.DecodeRuneInString(body[end:])
		if (start == 0 || edge(before)) && (end == len(body) || edge(after)) {
			return true
		}
		at = start + 1
	}
}
