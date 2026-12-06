// Package query reads what somebody typed into the search box: words to
// find, and among them the few that say where to look and in what order.
//
//	budget "for march" from:ada in:general has:file after:2026-01-01 sort:new
package query

import (
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

type Query struct {
	// what is left once the filters are taken out, in the order it was typed
	// and without its quotes
	Words string
	// what a message must hold to be found, every one of them and in any
	// order: a word, or the words that stood between two quotes, which are
	// looked for in a row. Each is looked for anywhere, also inside a longer
	// word, which is the only way to find one in a script that puts no space
	// between them: "東京都の予算" is one term, and finds what holds it whole.
	Terms []string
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
	// New asks for the newest first, where the best match first is the rule
	New bool
}

// MaxTerms is how many terms a search keeps: the ones after are not looked
// for. Each is a condition of its own in the statement search writes.
const MaxTerms = 12

// Filtered reports whether anything but words was asked
func (q Query) Filtered() bool {
	return q.From != "" || q.In != "" || q.HasFile || q.HasLink || !q.Before.IsZero() || !q.After.IsZero()
}

func day(s string) (time.Time, bool) {
	t, err := time.Parse("2006-01-02", s)
	return t, err == nil
}

// the quotes that open and close a phrase: the straight one, and the pairs a
// phone writes in its place
func opens(r rune) bool  { return r == '"' || r == '“' || r == '„' }
func closes(r rune) bool { return r == '"' || r == '”' || r == '“' }

// a part of what was typed: a word, or a phrase that was between quotes
type field struct {
	text   string
	quoted bool
}

// fields cuts what was typed at its spaces - any space Unicode knows, the
// wide one of a Chinese or Japanese keyboard among them - and keeps as one
// what stands between two quotes. A quote opens a phrase only at the start of
// a word, so 12" is a word; one that is never closed is dropped, and the
// words after it are read as words.
func fields(raw string) []field {
	var out []field
	runes := []rune(raw)
	for i := 0; i < len(runes); {
		if unicode.IsSpace(runes[i]) {
			i++
			continue
		}
		if opens(runes[i]) {
			end := -1
			for j := i + 1; j < len(runes); j++ {
				if closes(runes[j]) {
					end = j
					break
				}
			}
			if end < 0 {
				i++
				continue
			}
			if phrase := strings.Join(strings.Fields(string(runes[i+1:end])), " "); phrase != "" {
				out = append(out, field{phrase, true})
			}
			i = end + 1
			continue
		}
		j := i
		for j < len(runes) && !unicode.IsSpace(runes[j]) {
			j++
		}
		out = append(out, field{string(runes[i:j]), false})
		i = j
	}
	return out
}

// Parse takes the filters out of what was typed. A filter it does not know,
// or one whose value it cannot read, stays among the words: somebody
// searching for "re: budget" or "from:the top" is looking for those words.
// Between quotes nothing is a filter.
func Parse(raw string) Query {
	var q Query
	var words []string
	for _, f := range fields(raw) {
		if f.quoted {
			words = append(words, f.text)
			continue
		}
		key, value, found := strings.Cut(f.text, ":")
		value = strings.TrimSpace(value)
		if !found || value == "" {
			words = append(words, f.text)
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
				words = append(words, f.text)
			}
		case "before":
			if t, ok := day(value); ok {
				q.Before = t
			} else {
				words = append(words, f.text)
			}
		case "after":
			if t, ok := day(value); ok {
				q.After = t
			} else {
				words = append(words, f.text)
			}
		case "sort":
			switch strings.ToLower(value) {
			case "new", "newest":
				q.New = true
			case "relevance":
				q.New = false
			default:
				words = append(words, f.text)
			}
		default:
			words = append(words, f.text)
		}
	}
	q.Words = strings.Join(words, " ")
	seen := map[string]bool{}
	for _, word := range words {
		if !seen[word] && len(q.Terms) < MaxTerms {
			seen[word] = true
			q.Terms = append(q.Terms, word)
		}
	}
	return q
}

// WordPattern is a regular expression, in postgres's dialect, that finds term
// standing as a word of its own: "invoice" not in "invoices". An end of the
// term that is not a letter or a digit is no edge of a word, and is not asked
// to be one: "c++" is found in "is it c++?", as HasWord finds it.
func WordPattern(term string) string {
	wordy := func(r rune) bool { return unicode.IsLetter(r) || unicode.IsDigit(r) }
	var b strings.Builder
	if first, _ := utf8.DecodeRuneInString(term); wordy(first) {
		b.WriteString(`\m`)
	}
	for _, r := range term {
		// a backslash before what is not a letter or a digit makes it itself
		if r < utf8.RuneSelf && !wordy(r) {
			b.WriteByte('\\')
		}
		b.WriteRune(r)
	}
	if last, _ := utf8.DecodeLastRuneInString(term); wordy(last) {
		b.WriteString(`\M`)
	}
	return b.String()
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
