package api

import (
	"strings"
	"testing"
	"time"

	"piazza/lang"
)

// Needs no database, only what the package reads when it starts:
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run Letter -v
//
// and the tables scripts/locales.ts writes, before.

// every letter and every note piazza writes, in one language
func everyLetter(code string) map[string]letter {
	until := time.Date(2027, time.March, 4, 0, 0, 0, 0, time.UTC)
	invite := Invite{Role: RoleGuest, ExpiresAt: time.Date(2026, time.December, 14, 9, 0, 0, 0, time.UTC), Until: &until}
	member := Invite{Role: RoleMember, ExpiresAt: time.Date(2026, time.December, 14, 9, 0, 0, 0, time.UTC)}
	rooms := []waiting{{Workspace: "Acme", Room: "general", URL: "https://chat.example/w/acme/c/1", Count: 12345}, {Workspace: "Acme", DM: true, URL: "https://chat.example/w/acme/c/2", Count: 1}}
	out := map[string]letter{
		"reset":         resetLetter(code, "Ada", "https://chat.example/reset/x"),
		"verify":        verifyLetter(code, "Ada", "https://chat.example/verify/x"),
		"invite":        inviteLetterIn(code, "Grace", "Acme", member, "https://chat.example/invite/x"),
		"invite guest":  inviteLetterIn(code, "Grace", "Acme", invite, "https://chat.example/invite/x"),
		"mention":       mentionLetter(code, detailFull, "Grace", "general", false, "Acme", "look at this", "https://chat.example/w/acme/c/1#m-1"),
		"mention dm":    mentionLetter(code, detailFull, "Grace", "", true, "Acme", "", "https://chat.example/w/acme/c/2#m-2"),
		"digest":        digestLetter(code, rooms),
		"digest of one": digestLetter(code, rooms[1:]),
	}
	for name, how := range map[string]struct {
		status  string
		removed bool
	}{"report removed": {"resolved", true}, "report resolved": {"resolved", false}, "report dismissed": {"dismissed", false}} {
		out[name] = reportLetter(code, detailFull, "Grace", "Acme", how.status, how.removed, "https://chat.example/w/acme/reports")
	}
	title, body := messageNote(code, detailFull, "Grace", "general", false, "")
	out["push message"] = letter{title, body}
	title, body = messageNote(code, detailFull, "Grace", "", true, "hi")
	out["push dm"] = letter{title, body}
	title, body = callNote(code, detailFull, "Grace")
	out["push call"] = letter{title, body}
	title, body = reminderNote(code, detailFull, "")
	out["push reminder"] = letter{title, body}
	// and each of them saying less: who and where, or only that something waits
	hidden := []waiting{rooms[0], {Workspace: "Acme", Room: "board", URL: "https://chat.example/w/acme/c/3", Count: 2, Hidden: true}}
	out["digest, a room unnamed"] = digestLetter(code, hidden)
	for _, detail := range []string{detailSender, detailHidden} {
		out[detail+" mention"] = mentionLetter(code, detail, "Grace", "general", false, "Acme", "look at this", "https://chat.example/w/acme/c/1#m-1")
		out[detail+" mention dm"] = mentionLetter(code, detail, "Grace", "", true, "Acme", "look at this", "https://chat.example/w/acme/c/2#m-2")
		title, body = messageNote(code, detail, "Grace", "general", false, "look at this")
		out[detail+" push message"] = letter{title, body}
		title, body = messageNote(code, detail, "Grace", "", true, "look at this")
		out[detail+" push dm"] = letter{title, body}
		title, body = callNote(code, detail, "Grace")
		out[detail+" push call"] = letter{title, body}
		title, body = reminderNote(code, detail, "call the notary")
		out[detail+" push reminder"] = letter{title, body}
	}
	return out
}

// In each language piazza speaks, every sentence of every letter has its own
// words: none is left in English, and none loses what fills it.
func TestLettersInEveryLanguage(t *testing.T) {
	if !lang.Built() {
		t.Fatal("no tables: run bun scripts/locales.ts first")
	}
	defer func() { lang.Unheard = nil }()
	for _, code := range []string{"de", "fr", "it", "es", "pt", "ru", "zh", "ja", "ko", "af"} {
		lang.Unheard = func(c, text string) { t.Errorf("%s: no words for %q", c, text) }
		for name, l := range everyLetter(code) {
			whole := l.Subject + "\n" + l.Body
			if strings.Contains(whole, "{") {
				t.Errorf("%s, %s: a mark nothing filled:\n%s", code, name, whole)
			}
			for _, kept := range []string{"Grace"} {
				if strings.HasPrefix(name, "invite") || strings.HasPrefix(name, "mention") || name == "push call" {
					if !strings.Contains(whole, kept) {
						t.Errorf("%s, %s: %q is gone:\n%s", code, name, kept, whole)
					}
				}
			}
		}
	}
}

// The reset letter of an Italian account is Italian, from its subject to the
// link, and the invite of a guest names their last day as Italian does.
func TestLetterInItalian(t *testing.T) {
	if !lang.Built() {
		t.Fatal("no tables: run bun scripts/locales.ts first")
	}
	l := everyLetter("it")
	if l["reset"].Subject == "Reset your piazza password" || !strings.Contains(l["reset"].Body, "https://chat.example/reset/x") {
		t.Errorf("the reset letter is not Italian, or lost its link:\n%s\n%s", l["reset"].Subject, l["reset"].Body)
	}
	if !strings.Contains(l["invite guest"].Body, "4 marzo 2027") || !strings.Contains(l["invite guest"].Body, "14 dicembre 2026") {
		t.Errorf("the days of the invite are not Italian:\n%s", l["invite guest"].Body)
	}
	if !strings.Contains(l["digest"].Body, "12.345") || !strings.Contains(l["digest"].Subject, "12.346") {
		t.Errorf("the counts of the digest are not written as Italian writes them:\n%s\n%s", l["digest"].Subject, l["digest"].Body)
	}
}

// A language piazza has no words in, or a sentence a language has not
// translated yet, is written in English: never a key, never empty.
func TestLetterFallsBackToEnglish(t *testing.T) {
	en, unknown := everyLetter("en"), everyLetter("fr")
	for name := range en {
		if en[name] != unknown[name] {
			t.Errorf("%s: a language piazza does not speak is not English:\n%v\n%v", name, en[name], unknown[name])
		}
	}
	reset := en["reset"]
	if reset.Subject != "Reset your piazza password" || !strings.HasPrefix(reset.Body, "Ciao Ada,\n\nsomebody, hopefully you,") {
		t.Errorf("the English reset letter changed:\n%s\n%s", reset.Subject, reset.Body)
	}
	if got := en["invite guest"].Body; !strings.Contains(got, "as guest until 4 March 2027.") || !strings.Contains(got, "until 14 December 2026.") {
		t.Errorf("the English invite lost its days:\n%s", got)
	}
	if got := en["digest of one"].Subject; got != "1 message is waiting for you" {
		t.Errorf("one message: %q", got)
	}
	if got := en["digest"].Subject; got != "12,346 messages are waiting for you" {
		t.Errorf("many: %q", got)
	}
}
