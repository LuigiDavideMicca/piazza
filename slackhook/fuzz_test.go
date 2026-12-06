package slackhook

import (
	"strings"
	"testing"
	"unicode/utf8"
)

// Whatever is posted, nothing breaks, the message is never longer than a
// message may be, and it calls nobody.
//
//	go test ./slackhook -fuzz FuzzRender -fuzztime 10s
func FuzzRender(f *testing.F) {
	for _, seed := range []string{
		`{"text": "build 812 is *green*"}`,
		`{"text": "<!channel> <!here> <@U1|ada> @channel @here", "channel": "#general", "username": "@channel", "icon_emoji": ":fire:"}`,
		`{"attachments": [{"fallback": "f", "pretext": "p", "title": "t", "title_link": "https://example.com/@here", "text": "x", "fields": [{"title": "@here", "value": "<!channel>", "short": true}], "footer": "@channel"}]}`,
		`{"blocks": [{"type": "header", "text": {"type": "plain_text", "text": "@channel"}}, {"type": "section", "text": {"type": "mrkdwn", "text": "*a* <https://example.com|@here>"}, "fields": [{"type": "plain_text", "text": "@here"}]}, {"type": "divider"}, {"type": "context", "elements": [{"type": "mrkdwn", "text": "_c_"}]}, {"type": "actions"}]}`,
		"{\"text\": \"```@channel\\ncode```\\n> quote\\n• item\\n&gt;&gt;&gt; rest &amp; @here\"}",
		`payload=%7B%22text%22%3A%22%3C%21channel%3E+hi%22%7D`,
		`{"text": "` + strings.Repeat("@here ", 200) + `"}`,
		`{"text": "` + strings.Repeat("```a", 100) + `"}`,
		`{"text": "@Kevin @İan \u0000@channel \ud800@here"}`,
		`{"text": [[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[`,
		`{"text": {"type": "mrkdwn"}, "attachments": {}, "blocks": 1}`,
		``, `[]`, `{`, `{}`, `null`,
	} {
		f.Add([]byte(seed), "CI")
	}
	// short enough that the cut is reached often
	const short = 120
	f.Fuzz(func(t *testing.T, raw []byte, own string) {
		Shaped(raw)
		if form, err := FromForm(raw); err == nil {
			said(t, form, short, own)
		}
		said(t, raw, short, own)
		said(t, raw, limit, own)
	})
}

func said(t *testing.T, raw []byte, limit int, own string) {
	out, err := Render(raw, limit, own)
	if err != nil {
		if out != "" || len(err.Error()) > 80 {
			t.Fatalf("refused with %q and %q", out, err)
		}
		return
	}
	if n := utf8.RuneCountInString(out); n == 0 || n > limit {
		t.Fatalf("%d characters where 1 to %d are a message: %q", n, limit, out)
	}
	if !utf8.ValidString(out) || strings.ContainsRune(out, 0) || out != strings.TrimSpace(out) {
		t.Fatalf("not a text a message holds: %q", out)
	}
	if found := calls(out); len(found) > 0 {
		t.Fatalf("%q calls %q", out, found)
	}
}

func FuzzMrkdwn(f *testing.F) {
	for _, seed := range []string{
		"*bold* _italic_ ~struck~ `code` ```fence```", "<https://example.com|label> <https://example.com> <mailto:a@example.com>",
		"<!channel> <!here> <!everyone> <@U1> <@U1|ada> <#C1|room> <!subteam^S1|@ops> <!date^1^{date}|d>", "@channel @here @CHANNEL (@here) x@here",
		"> quote\n>>> rest\n• item\n  - nested\n1. one", "&amp; &lt; &gt; &amp;lt;!channel&amp;gt; &lt;!channel&gt;", "*_~`<|>&@\n",
		"https://example.com/@channel?a=*b*&amp;c=_d_", "*a <https://example.com/@here|@here> `@channel` b*", "@Kevin @İan",
	} {
		f.Add(seed)
	}
	f.Fuzz(func(t *testing.T, in string) {
		out := Mrkdwn(in)
		if found := calls(out); len(found) > 0 {
			t.Fatalf("%q is written %q, which calls %q", in, out, found)
		}
		if again := Quiet(out); again != out {
			t.Fatalf("quiet twice is not quiet once: %q, then %q", out, again)
		}
		for _, limit := range []int{0, 9, 40} {
			cut := Clip(out, limit)
			if utf8.RuneCountInString(cut) > limit || len(calls(cut)) > 0 {
				t.Fatalf("cut to %d: %q", limit, cut)
			}
		}
		if found := calls(Plain(in)); len(found) > 0 {
			t.Fatalf("%q as plain text calls %q", in, found)
		}
	})
}
