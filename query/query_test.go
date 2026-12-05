package query

import (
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
