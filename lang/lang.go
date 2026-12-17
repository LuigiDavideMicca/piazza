// Package lang is piazza's languages on the server's side: what a letter
// and a notification to a closed browser are written in. The words are the
// pages' own - the tables under locales/, which scripts/locales.ts also
// writes here as tables/<code>.json before every build - so a sentence is
// translated once, for the page and the letter alike. As in the pages, the
// English is the key: a sentence a language has not translated yet is
// written in English, never as a code.
package lang

import (
	"embed"
	"encoding/json"
	"log"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// The directory holds a README in git, so that it embeds before the tables
// are first written: go vet and a build from a fresh checkout work, and
// speak English
//
//go:embed tables
var files embed.FS

// the languages piazza is written in: lib/i18n.tsx has the same list
var codes = []string{"en", "de", "fr", "it", "es", "pt", "ru", "zh", "ja", "ko", "af"}

var tables = read()

func read() map[string]map[string]string {
	out := map[string]map[string]string{}
	for _, code := range codes[1:] {
		raw, err := files.ReadFile("tables/" + code + ".json")
		if err != nil {
			continue
		}
		table := map[string]string{}
		if err := json.Unmarshal(raw, &table); err != nil {
			log.Printf("lang: tables/%s.json is not a table: %v", code, err)
			continue
		}
		out[code] = table
	}
	return out
}

// Built says whether the tables were there when the binary was built. A
// binary built without them writes every letter in English: main says so
func Built() bool { return len(tables) > 0 }

// Spoken says whether piazza is written in a language ("en" included)
func Spoken(code string) bool {
	for _, c := range codes {
		if c == code {
			return true
		}
	}
	return false
}

// Pick is the language to write to somebody in: the one they chose, else
// the one their browser asked for when they were last seen, else English
func Pick(choices ...string) string {
	for _, c := range choices {
		if c != "" && Spoken(c) {
			return c
		}
	}
	return "en"
}

// FromBrowser is the first language an Accept-Language header asks for
// that piazza speaks, or "" when it asks for none of them
func FromBrowser(header string) string {
	for _, part := range strings.Split(header, ",") {
		tag := strings.ToLower(strings.TrimSpace(strings.SplitN(part, ";", 2)[0]))
		tag = strings.SplitN(tag, "-", 2)[0]
		if Spoken(tag) {
			return tag
		}
	}
	return ""
}

// Has says whether a language has its own words for a sentence
func Has(code, text string) bool {
	_, ok := tables[code][text]
	return ok
}

// Keys is every sentence a language has words for
func Keys(code string) map[string]string { return tables[code] }

// T is a sentence in a language, with each {name} filled from pairs of
// name and value:
//
//	lang.T("it", "{name} wrote to you", "name", author)
func T(code, text string, pairs ...any) string {
	if words, ok := tables[code][text]; ok {
		text = words
	} else if Unheard != nil && code != "en" {
		Unheard(code, text)
	}
	return Fill(text, pairs...)
}

// Unheard, when set, is told of every sentence a language had no words for.
// The tests of the letters set it, to fail on a letter half in English
var Unheard func(code, text string)

var mark = regexp.MustCompile(`\{(\w+)\}`)

// Fill puts the values in their places; a name with nothing to fill it
// stays as written, as in the pages
func Fill(text string, pairs ...any) string {
	if len(pairs) == 0 {
		return text
	}
	vars := map[string]string{}
	for i := 0; i+1 < len(pairs); i += 2 {
		name, _ := pairs[i].(string)
		vars[name] = str(pairs[i+1])
	}
	return mark.ReplaceAllStringFunc(text, func(whole string) string {
		if value, ok := vars[whole[1:len(whole)-1]]; ok {
			return value
		}
		return whole
	})
}

// Say is a refusal with something in it that changes, in English: what the
// api answers. The sentence with its {marks} is the key the pages translate
// it by (lib/i18n.tsx, refused), and what a test checks every language has.
//
//	fail(w, http.StatusBadRequest, lang.Say("up to {n} addresses at once", "n", maxBulk))
func Say(key string, pairs ...any) string { return Fill(key, pairs...) }

func str(value any) string {
	switch v := value.(type) {
	case string:
		return v
	case int:
		return strconv.Itoa(v)
	case int64:
		return strconv.FormatInt(v, 10)
	default:
		b, _ := json.Marshal(v)
		return string(b)
	}
}

// Count is one of two sentences by a number: the first for one, the second,
// with {n} in it, for any other. Languages whose counted words change by
// more than that are written, in the tables, in a way that does not need to
// ("messages waiting: {n}"), as the pages are.
func Count(code string, n int, one, many string, pairs ...any) string {
	if n == 1 {
		return T(code, one, pairs...)
	}
	return T(code, many, append([]any{"n", Number(code, n)}, pairs...)...)
}

// Number is a whole number written as the language writes it, its
// thousands set apart
func Number(code string, n int) string {
	digits := strconv.Itoa(n)
	sign := ""
	if n < 0 {
		sign, digits = "-", digits[1:]
	}
	if len(digits) <= 4 {
		return sign + digits
	}
	apart := ","
	switch code {
	case "de", "it", "es", "pt":
		apart = "."
	case "ru", "af", "fr":
		// a space that does not break the number across lines
		apart = " "
	}
	var b strings.Builder
	for i, d := range digits {
		if i > 0 && (len(digits)-i)%3 == 0 {
			b.WriteString(apart)
		}
		b.WriteRune(d)
	}
	return sign + b.String()
}

var months = []string{"January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"}

// Date is a day as the language writes it in a sentence: "7 December
// 2026", "7 dicembre 2026", "2026年12月7日" (where a month is "12月").
// Read in UTC, as the letters have always written their days
func Date(code string, at time.Time) string {
	at = at.UTC()
	return T(code, "{d} {month} {y}", "d", at.Day(), "month", T(code, months[at.Month()-1]), "y", at.Year())
}
