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
