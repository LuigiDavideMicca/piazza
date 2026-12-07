package lang

import (
	"testing"
	"time"
)

func TestFillLeavesWhatItCannotFill(t *testing.T) {
	if got := Fill("{name} wrote {n} times to {who}", "name", "Ada", "n", 3); got != "Ada wrote 3 times to {who}" {
		t.Errorf("got %q", got)
	}
	if got := Say("at least {n} characters", "n", 10); got != "at least 10 characters" {
		t.Errorf("got %q", got)
	}
}

func TestAMissingSentenceIsEnglish(t *testing.T) {
	const never = "a sentence no table has, {n} times"
	for _, code := range append([]string{"xx", ""}, codes...) {
		if got := T(code, never, "n", 2); got != "a sentence no table has, 2 times" {
			t.Errorf("%q: got %q", code, got)
		}
	}
}

func TestPick(t *testing.T) {
	cases := []struct {
		choices []string
		want    string
	}{
		{[]string{"it", "ja"}, "it"},
		{[]string{"", "ja"}, "ja"},
		{[]string{"", ""}, "en"},
		{[]string{"fr", "ko"}, "ko"},
		{nil, "en"},
	}
	for _, c := range cases {
		if got := Pick(c.choices...); got != c.want {
			t.Errorf("Pick(%q) = %q, want %q", c.choices, got, c.want)
		}
	}
	for header, want := range map[string]string{
		"it-IT,it;q=0.9,en;q=0.8": "it",
		"fr-FR, pt-BR;q=0.7":      "pt",
		"de":                      "",
		"":                        "",
		"EN-gb":                   "en",
	} {
		if got := FromBrowser(header); got != want {
			t.Errorf("FromBrowser(%q) = %q, want %q", header, got, want)
		}
	}
}

func TestNumbers(t *testing.T) {
	cases := []struct {
		code string
		n    int
		want string
	}{
		{"en", 7, "7"},
		{"en", 1234, "1234"},
		{"en", 12345, "12,345"},
		{"it", 1234567, "1.234.567"},
		{"ru", 12345, "12 345"},
		{"ja", -98765, "-98,765"},
	}
	for _, c := range cases {
		if got := Number(c.code, c.n); got != c.want {
			t.Errorf("Number(%s, %d) = %q, want %q", c.code, c.n, got, c.want)
		}
	}
	if got := Count("en", 1, "1 message is waiting for you", "{n} messages are waiting for you"); got != "1 message is waiting for you" {
		t.Errorf("one: %q", got)
	}
	if got := Count("en", 12345, "1 message is waiting for you", "{n} messages are waiting for you"); got != "12,345 messages are waiting for you" {
		t.Errorf("many: %q", got)
	}
}

func TestDates(t *testing.T) {
	day := time.Date(2026, time.December, 7, 23, 30, 0, 0, time.FixedZone("ahead", -3*3600))
	if got := Date("en", day); got != "8 December 2026" {
		t.Errorf("en: %q", got)
	}
	if !Built() {
		t.Skip("no tables: run bun scripts/locales.ts first")
	}
	for code, want := range map[string]string{"it": "8 dicembre 2026", "zh": "2026年12月8日", "ja": "2026年12月8日"} {
		if got := Date(code, day); got != want {
			t.Errorf("%s: %q, want %q", code, got, want)
		}
	}
}
