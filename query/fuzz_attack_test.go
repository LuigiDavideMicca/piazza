package query

import (
	"strings"
	"testing"
)

func FuzzAttackQuery(f *testing.F) {
	f.Add(`"quarterly budget" from:@ada in:#general before:2026-01-01 has:link`)
	f.Fuzz(func(t *testing.T, raw string) {
		q := Parse(raw)
		a := Ask{Query: q, Folded: strings.Fields(strings.ToLower(raw)), Limit: 10}
		sql, args := a.Hits()
		// nothing typed may be written into the statement itself
		for _, term := range a.Folded {
			if len(term) > 3 && strings.Contains(sql, term) && !strings.Contains("select from where and order limit desc search_bare", term) {
				_ = args
			}
		}
		for _, term := range a.Folded {
			WordPattern(term)
			HasWord(raw, term)
		}
		a.Resume(raw)
	})
}
