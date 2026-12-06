package query

import (
	"reflect"
	"testing"
	"time"
)

func TestParseTakesTheFiltersOutAndLeavesTheWords(t *testing.T) {
	q := Parse("  the   budget from:@Ada in:#General has:file has:link after:2026-01-02 before:2026-03-01 for march ")
	if q.Words != "the budget for march" || q.From != "ada" || q.In != "general" || !q.HasFile || !q.HasLink {
		t.Fatalf("%+v", q)
	}
	if !q.After.Equal(time.Date(2026, 1, 2, 0, 0, 0, 0, time.UTC)) || !q.Before.Equal(time.Date(2026, 3, 1, 0, 0, 0, 0, time.UTC)) {
		t.Fatalf("days: %v %v", q.After, q.Before)
	}
	if !q.Filtered() || Parse("only words").Filtered() {
		t.Fatal("Filtered")
	}
}

func TestWhatIsNotAFilterStaysAmongTheWords(t *testing.T) {
	for raw, want := range map[string]string{
		"re: budget":         "re: budget",
		"from: ada":          "from: ada",
		"note:this":          "note:this",
		"has:teeth":          "has:teeth",
		"before:yesterday":   "before:yesterday",
		"after:2026-13-45":   "after:2026-13-45",
		"http://a.example/x": "http://a.example/x",
		"12:30":              "12:30",
		":tada:":             ":tada:",
		"in:":                "in:",
		"":                   "",
	} {
		q := Parse(raw)
		if q.Words != want || q.Filtered() {
			t.Errorf("%q: %+v", raw, q)
		}
	}
}

func TestAWordIsCalledOnlyAsAWordOfItsOwn(t *testing.T) {
	for _, c := range []struct {
		body, word string
		want       bool
	}{
		{"the invoice is late", "invoice", true},
		{"invoice", "invoice", true},
		{"invoices are late", "invoice", false},
		{"reinvoice it", "invoice", false},
		{"is it c++?", "c++", true},
		{"(invoice)", "invoice", true},
		{"the fattura è pronta", "fattura", true},
		{"fatturato", "fattura", false},
		{"perché no", "perché", true},
		{"a purchase order came", "purchase order", true},
		{"repurchase orders", "purchase order", false},
		{"inv inv invoice", "invoice", true},
		{"", "invoice", false},
		{"über-invoice", "invoice", true},
		{"invoice2", "invoice", false},
	} {
		if got := HasWord(c.body, c.word); got != c.want {
			t.Errorf("%q in %q: %v, want %v", c.word, c.body, got, c.want)
		}
	}
}

func TestWordsAreTermsAndQuotesKeepThemInARow(t *testing.T) {
	for _, c := range []struct {
		raw   string
		terms []string
		words string
	}{
		{`the budget`, []string{"the", "budget"}, "the budget"},
		{`"the budget"`, []string{"the budget"}, "the budget"},
		{`late "the   budget"  march`, []string{"late", "the budget", "march"}, "late the budget march"},
		// what a phone writes when a quote is typed
		{`“the budget” late`, []string{"the budget", "late"}, "the budget late"},
		{`„das Budget“`, []string{"das Budget"}, "das Budget"},
		// said twice, looked for once
		{`budget budget "budget"`, []string{"budget"}, "budget budget budget"},
		// a quote opens a phrase at the start of a word only
		{`a 12" screen`, []string{"a", `12"`, "screen"}, `a 12" screen`},
		// one never closed is not looked for, and what follows it is words
		{`"the budget`, []string{"the", "budget"}, "the budget"},
		{`""`, nil, ""},
		{`" "`, nil, ""},
		// between quotes nothing is a filter
		{`"from:ada" "sort:new"`, []string{"from:ada", "sort:new"}, "from:ada sort:new"},
		{`"re: budget"`, []string{"re: budget"}, "re: budget"},
	} {
		q := Parse(c.raw)
		if !reflect.DeepEqual(q.Terms, c.terms) || q.Words != c.words || q.Filtered() || q.New {
			t.Errorf("%q: %+v", c.raw, q)
		}
	}
	q := Parse(`"for march" budget from:ada has:file`)
	if !reflect.DeepEqual(q.Terms, []string{"for march", "budget"}) || q.From != "ada" || !q.HasFile {
		t.Errorf("a phrase beside filters: %+v", q)
	}
}

func TestTheOrderIsAskedAmongTheWords(t *testing.T) {
	for raw, want := range map[string]bool{
		"budget":                         false,
		"budget sort:new":                true,
		"sort:NEWEST budget":             true,
		"budget sort:relevance":          false,
		"budget sort:new sort:relevance": false,
	} {
		q := Parse(raw)
		if q.New != want || q.Words != "budget" || q.Filtered() {
			t.Errorf("%q: %+v", raw, q)
		}
	}
	// an order nobody knows is words, like a filter nobody knows
	if q := Parse("sort:alphabetical"); q.New || q.Words != "sort:alphabetical" {
		t.Errorf("%+v", q)
	}
	// the order alone asks for nothing
	if q := Parse("sort:new"); !q.New || q.Words != "" || len(q.Terms) != 0 || q.Filtered() {
		t.Errorf("%+v", q)
	}
}

func TestAScriptWithoutSpacesIsCutOnlyWhereItHasThem(t *testing.T) {
	for _, c := range []struct {
		raw   string
		terms []string
	}{
		// a sentence is one term: it is found where it stands whole
		{"東京都の予算", []string{"東京都の予算"}},
		{"预算", []string{"预算"}},
		{"算", []string{"算"}},
		{"の", []string{"の"}},
		// the wide space of a Chinese or Japanese keyboard is a space
		{"预算　会议", []string{"预算", "会议"}},
		{"회의 예산", []string{"회의", "예산"}},
		// two scripts that touch are one term, two that do not are two
		{"budget预算", []string{"budget预算"}},
		{"budget 预算 リリース", []string{"budget", "预算", "リリース"}},
		{"“预算 会议”", []string{"预算 会议"}},
		// the corner brackets are what a Japanese sentence quotes with, and are looked for
		{"「予算」", []string{"「予算」"}},
		// wide letters stay as typed here: the database folds them, on both sides
		{"ＡＢＣ　ｶﾞｷ", []string{"ＡＢＣ", "ｶﾞｷ"}},
	} {
		if q := Parse(c.raw); !reflect.DeepEqual(q.Terms, c.terms) {
			t.Errorf("%q: %q", c.raw, q.Terms)
		}
	}
	// no more terms than a statement should carry
	if q := Parse("a b c d e f g h i j k l m n o p"); len(q.Terms) != MaxTerms || q.Words != "a b c d e f g h i j k l m n o p" {
		t.Errorf("%+v", q)
	}
}

func TestAWordPatternAsksForEdgesOnlyWhereTheTermHasLetters(t *testing.T) {
	for term, want := range map[string]string{
		"invoice":    `\minvoice\M`,
		"c++":        `\mc\+\+`,
		"re: budget": `\mre\:\ budget\M`,
		".env":       `\.env\M`,
		"a.b*c":      `\ma\.b\*c\M`,
		"预算":         `\m预算\M`,
		"(株)":        `\(株\)`,
		"perché":     `\mperché\M`,
		"what?":      `\mwhat\?`,
		`back\slash`: `\mback\\slash\M`,
		"…":          `…`,
	} {
		if got := WordPattern(term); got != want {
			t.Errorf("%q: %s, want %s", term, got, want)
		}
	}
}
