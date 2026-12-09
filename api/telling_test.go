package api

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

// Needs no database, only what the package reads when it starts:
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run 'Telling|Presence|Wire' -v

func TestTellingTheMostPrivateChoiceWins(t *testing.T) {
	cases := []struct {
		choices []string
		want    string
	}{
		{[]string{"full", "full", "full"}, "full"},
		{[]string{"full", "sender", "full"}, "sender"},
		{[]string{"hidden", "sender", "full"}, "hidden"},
		{[]string{"sender", "full", "hidden"}, "hidden"},
		// a person cannot ask for more than the workspace or the instance allows
		{[]string{"full", "hidden", "full"}, "hidden"},
		{[]string{"full", "full", "sender"}, "sender"},
		// what is not a choice says the least
		{[]string{"full", "", "full"}, "hidden"},
		{[]string{"everything"}, "hidden"},
		{nil, "full"},
	}
	for _, c := range cases {
		if got := strictest(c.choices...); got != c.want {
			t.Errorf("strictest(%q) = %q, want %q", c.choices, got, c.want)
		}
	}
}

// What was said never leaves in a note or a letter that was told not to
// say it, and neither does who or where when it was told to say nothing.
func TestTellingKeepsOutWhatItWasToldTo(t *testing.T) {
	const said, author, room, workspace = "the offer is 41000 euro", "Grace", "board", "Acme"
	whole := func(detail string) map[string]string {
		out := map[string]string{}
		for _, dm := range []bool{false, true} {
			l := mentionLetter("en", detail, author, room, dm, workspace, said, "https://chat.example/w/acme/c/1#m-1")
			out["letter"] += l.Subject + "\n" + l.Body + "\n"
			title, body := messageNote("en", detail, author, room, dm, said)
			out["note"] += title + "\n" + body + "\n"
		}
		title, body := reminderNote("en", detail, said)
		out["reminder"] = title + "\n" + body
		title, body = callNote("en", detail, author)
		out["call"] = title + "\n" + body
		return out
	}
	full := whole(detailFull)
	for _, what := range []string{"letter", "note", "reminder"} {
		if !strings.Contains(full[what], said) {
			t.Errorf("full, %s: what was said is missing:\n%s", what, full[what])
		}
	}
	sender := whole(detailSender)
	for what, text := range sender {
		if strings.Contains(text, said) || strings.Contains(text, "41000") {
			t.Errorf("sender, %s: what was said is in it:\n%s", what, text)
		}
	}
	for _, what := range []string{"letter", "note", "call"} {
		if !strings.Contains(sender[what], author) {
			t.Errorf("sender, %s: who wrote is missing:\n%s", what, sender[what])
		}
	}
	for what, text := range whole(detailHidden) {
		for _, kept := range []string{said, "41000", author, room, workspace, "/w/acme"} {
			if strings.Contains(text, kept) {
				t.Errorf("hidden, %s: %q is in it:\n%s", what, kept, text)
			}
		}
	}
	// the day's letter counts a room it may not name, and names nothing of it
	l := digestLetter("en", []waiting{{Workspace: workspace, Room: room, URL: "https://chat.example/w/acme/c/3", Count: 2, Hidden: true}})
	if strings.Contains(l.Body, room) || strings.Contains(l.Body, workspace) || strings.Contains(l.Body, "/w/acme") || !strings.Contains(l.Body, ": 2") {
		t.Errorf("the day's letter named a room it was told not to, or lost its count:\n%s", l.Body)
	}
}

// The bytes a push service carries are a declarative web push message: the
// magic number, a title, and a whole address to open - what an iPhone needs
// to show it without the service worker.
func TestWireIsADeclarativePush(t *testing.T) {
	raw := wireOf(pushNote{Title: "Grace in #board", Body: "hello", URL: "/w/acme/c/1#m-9", Tag: "piazza-1", Lang: "it"}, "https://chat.example", 4)
	var got struct {
		WebPush      int `json:"web_push"`
		Notification struct {
			Title, Body, Navigate, Tag, Lang string
			Silent                           *bool
			AppBadge                         *int `json:"app_badge"`
		}
		AppBadge *int  `json:"app_badge"`
		Mutable  *bool `json:"mutable"`
	}
	if err := json.Unmarshal(raw, &got); err != nil {
		t.Fatal(err)
	}
	n := got.Notification
	if got.WebPush != 8030 || n.Title != "Grace in #board" || n.Body != "hello" || n.Navigate != "https://chat.example/w/acme/c/1#m-9" || n.Tag != "piazza-1" || n.Lang != "it" {
		t.Errorf("not the message that was written: %s", raw)
	}
	if n.Silent == nil || *n.Silent {
		t.Errorf("a note must not be silent: %s", raw)
	}
	// beside the notification, where WebKit reads it; and never mutable:
	// a mutable message wakes the service worker, which is what must not be needed
	if got.AppBadge == nil || *got.AppBadge != 4 || n.AppBadge != nil || got.Mutable != nil {
		t.Errorf("the badge is not where it is read, or the message is mutable: %s", raw)
	}
	// nothing waits: the icon is left alone. No title: still something to show.
	// An address that is not a path of ours opens the app, not somewhere else
	raw = wireOf(pushNote{URL: "//evil.example/x"}, "https://chat.example", 0)
	if err := json.Unmarshal(raw, &got); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(raw), "app_badge") || got.Notification.Title != "piazza" || got.Notification.Navigate != "https://chat.example/app" {
		t.Errorf("an empty note: %s", raw)
	}
	// every push service takes 4096 bytes, sealed, and no more
	long := strings.Repeat("語", 400)
	if raw = wireOf(pushNote{Title: "t", Body: long, URL: "/app"}, "https://chat.example", 1); len(raw) > 3000 {
		t.Errorf("a long note weighs %d bytes", len(raw))
	}
}

func TestPresenceIsPerPageAndKnowsAway(t *testing.T) {
	now := time.Date(2026, 12, 9, 10, 0, 0, 0, time.UTC)
	p := &presenceBook{seen: map[int64]map[int64]map[string]seat{}, now: func() time.Time { return now }}
	const ws, other, ada = 1, 2, 7
	if !p.beat(ws, ada, Beat{Tab: "desk"}) {
		t.Error("the first beat brings somebody in")
	}
	if p.beat(ws, ada, Beat{Tab: "desk"}) {
		t.Error("a second beat changes nothing")
	}
	if !p.attentive(ws)[ada] || len(p.online(ws)) != 1 {
		t.Error("looking at a page of the workspace: here")
	}
	// looking at one workspace is not being in another
	if p.attentive(other)[ada] || len(p.online(other)) != 0 {
		t.Error("here in one workspace was taken for here in another")
	}
	// a phone too; it is put in a pocket and says so: the desk still counts
	p.beat(ws, ada, Beat{Tab: "phone"})
	if p.beat(ws, ada, Beat{Tab: "phone", Gone: true}) {
		t.Error("one page of two going changes nothing about the person")
	}
	if !p.attentive(ws)[ada] {
		t.Error("the page on the desk no longer counted when the phone went")
	}
	// nobody touches the desk for a while: in the square, and away - what
	// is for them goes to their closed browsers
	if !p.beat(ws, ada, Beat{Tab: "desk", Idle: true}) {
		t.Error("going quiet is a change")
	}
	if p.attentive(ws)[ada] || len(p.online(ws)) != 1 || len(p.away(ws)) != 1 {
		t.Errorf("idle: online %v away %v attentive %v", p.online(ws), p.away(ws), p.attentive(ws))
	}
	if !p.beat(ws, ada, Beat{Tab: "desk"}) || !p.attentive(ws)[ada] || len(p.away(ws)) != 0 {
		t.Error("touching the page again is being back")
	}
	// the only page says it is going: away at once, not fifty seconds later
	if !p.beat(ws, ada, Beat{Tab: "desk", Gone: true}) || len(p.online(ws)) != 0 {
		t.Error("the last page going is the person going")
	}
	// a page that stops beating without a word runs out, and the sweep says so
	p.beat(ws, ada, Beat{Tab: "desk"})
	now = now.Add(presenceLife + time.Second)
	if len(p.online(ws)) != 0 {
		t.Error("a page not heard from is not here")
	}
	if got := p.sweep(); len(got) != 1 || got[0] != ws {
		t.Errorf("the sweep: %v", got)
	}
	// a script cannot make the book hold a page for every beat
	for i := range 50 {
		p.beat(ws, ada, Beat{Tab: "t" + strings.Repeat("x", i)})
	}
	if n := len(p.seen[ws][ada]); n > presenceTabs {
		t.Errorf("%d pages remembered for one person", n)
	}
}
