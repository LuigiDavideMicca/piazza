package slackhook

import (
	"net/url"
	"runtime"
	"strings"
	"testing"
	"unicode/utf8"
)

const limit = 8000

func TestAPayloadIsSaidAsOneMessage(t *testing.T) {
	for _, c := range []struct{ what, in, want string }{
		{"text", `{"text": "build 812 is *green*"}`, "build 812 is **green**"},
		{"text, and a room that is not asked for", `{"channel": "#board", "text": "hello"}`, "hello"},
		{"what Slack's own fields ask for is not done", `{"text": "hello", "thread_ts": "1.2", "link_names": 1, "unfurl_links": true, "parse": "full", "mrkdwn": false, "icon_url": "https://example.com/i.png"}`, "hello"},
		{"fields nobody knows", `{"text": "hello", "x": {"y": [1, 2, {"z": null}]}, "response_type": "in_channel"}`, "hello"},
		{"a number where a text goes", `{"text": 42, "username": null}`, "42"},
		{"a name", `{"username": "Grafana", "text": "disk is full"}`, "**Grafana**\ndisk is full"},
		{"a name and its emoji", `{"username": "Grafana", "icon_emoji": ":Fire:", "text": "disk is full"}`, ":fire: **Grafana**\ndisk is full"},
		{"the webhook's own name is not said twice", `{"username": " ci ", "icon_emoji": ":fire:", "text": "disk is full"}`, "disk is full"},
		{"an emoji that is not one", `{"username": "Grafana", "icon_emoji": "fire **x**", "text": "t"}`, "**Grafana**\nt"},
		{"an emoji and no name", `{"icon_emoji": ":fire:", "text": "t"}`, "t"},
		{"a name that is markup", `{"username": "*a*\n# b &amp; <!channel> @here", "text": "t"}`, "**a # b & <!channel> " + q + "here**\nt"},
		{"the whole room in text", `{"text": "<!channel> red"}`, q + "channel red"},

		{"an attachment as old tools send it", `{"attachments": [{
			"fallback": "not shown", "color": "#36a64f", "pretext": "New *alert*",
			"title": "Disk on db-1", "title_link": "https://grafana.example.com/d/1?a=1&b=2",
			"text": "Usage is at _93%_",
			"fields": [{"title": "Host", "value": "db-1", "short": true}, {"title": "Since", "value": "<!date^1392734382^{date}|14 Feb>", "short": "true"}, {"title": "Log", "value": "line one\nline two"}, {"value": "no title"}, {"title": "No value"}, {}],
			"footer": "Grafana v11", "footer_icon": "https://example.com/f.png", "image_url": "https://example.com/i.png", "thumb_url": "https://example.com/t.png", "ts": 123456789,
			"actions": [{"type": "button", "text": "Silence", "url": "https://example.com/s"}]
		}]}`, "New **alert**\n\n**Disk on db-1** (https://grafana.example.com/d/1?a=1&b=2)\nUsage is at _93%_\n\n**Host**: db-1\n**Since**: 14 Feb\n**Log**\nline one\nline two\nno title\n**No value**\n\n_Grafana v11_"},
		{"the example of docs/integrations.md", `{"username": "Deploys", "icon_emoji": ":rocket:", "text": "Version *1.4.2* is <https://example.com/releases/1.4.2|out>",
			"attachments": [{"title": "Run 812", "title_link": "https://ci.example.com/runs/812", "fields": [{"title": "Took", "value": "3m 12s", "short": true}], "footer": "ci.example.com"}]}`,
			":rocket: **Deploys**\nVersion **1.4.2** is out (https://example.com/releases/1.4.2)\n\n**Run 812** (https://ci.example.com/runs/812)\n\n**Took**: 3m 12s\n\n_ci.example.com_"},
		{"text and two attachments", `{"text": "two things", "attachments": [{"text": "one"}, {"title": "Two"}]}`, "two things\n\none\n\n**Two**"},
		{"a link and no title", `{"attachments": [{"title_link": "https://example.com/x"}]}`, "https://example.com/x"},
		{"a link that is not one", `{"attachments": [{"title": "T", "title_link": "javascript:alert(1)"}]}`, "**T**"},
		{"fallback, when there is nothing else", `{"attachments": [{"fallback": "CI: <https://ci.example.com/1|build 1> passed", "color": "good"}]}`, "CI: build 1 (https://ci.example.com/1) passed"},
		{"blocks inside an attachment", `{"attachments": [{"color": "#f00", "blocks": [{"type": "section", "text": {"type": "mrkdwn", "text": "*Alert* firing"}}]}]}`, "**Alert** firing"},
		{"attachments that are not there", `{"text": "t", "attachments": null, "blocks": []}`, "t"},

		{"blocks", `{"text": "shown in a notification only", "blocks": [
			{"type": "header", "text": {"type": "plain_text", "text": "Deploy *finished*\n&amp; live", "emoji": true}},
			{"type": "section", "text": {"type": "mrkdwn", "text": "Version *1.4.2* is <https://example.com/r/1.4.2|out>"}, "accessory": {"type": "image", "image_url": "https://example.com/i.png", "alt_text": "x"}},
			{"type": "divider"},
			{"type": "section", "fields": [{"type": "mrkdwn", "text": "*Env:*\nproduction"}, {"type": "plain_text", "text": "by *ada*"}]},
			{"type": "actions", "elements": [{"type": "button", "text": {"type": "plain_text", "text": "Roll back"}, "value": "rollback"}]},
			{"type": "image", "image_url": "https://example.com/i.png", "alt_text": "a chart"},
			{"type": "context", "elements": [{"type": "image", "image_url": "https://example.com/i.png", "alt_text": "x"}, {"type": "mrkdwn", "text": "took _3m_"}, {"type": "plain_text", "text": "run 812"}]},
			{"type": "divider"}
		]}`, "## Deploy *finished* & live\n\nVersion **1.4.2** is out (https://example.com/r/1.4.2)\n\n---\n\n**Env:**\nproduction\nby *ada*\n\ntook _3m_ · run 812"},
		{"a text of a block that is only a text", `{"blocks": [{"type": "section", "text": "just *words*"}]}`, "just **words**"},
		{"blocks that say nothing leave text to say it", `{"text": "words", "blocks": [{"type": "divider"}, {"type": "actions", "elements": []}, {"type": "rich_text", "elements": []}, {"type": "section"}]}`, "words"},
		{"blocks and attachments", `{"blocks": [{"type": "section", "text": {"type": "mrkdwn", "text": "above"}}], "attachments": [{"text": "below"}]}`, "above\n\nbelow"},
		{"control characters", "{\"text\": \"a\\u0000b\\u0007c\\td\"}", "abc\td"},
	} {
		got, err := Render([]byte(c.in), limit, "CI")
		if err != nil || got != c.want {
			t.Errorf("%s:\n got %q, %v\nwant %q", c.what, got, err, c.want)
		}
		if found := calls(got); len(found) > 0 {
			t.Errorf("%s: %q calls %q", c.what, got, found)
		}
	}
}

func TestWhatIsNoPayloadIsRefusedInAFewWords(t *testing.T) {
	deep := strings.Repeat(`{"a":`, maxDepth) + `1` + strings.Repeat(`}`, maxDepth)
	for _, c := range []struct{ what, in, why string }{
		{"nothing", ``, "invalid_payload"},
		{"spaces", "  \n", "invalid_payload"},
		{"words", `deploy finished`, "invalid_payload"},
		{"a list", `[{"text": "x"}]`, "invalid_payload"},
		{"a text", `"x"`, "invalid_payload"},
		{"half an object", `{"text": "x"`, "invalid_payload"},
		{"two objects", `{"text": "x"}{"text": "y"}`, "invalid_payload"},
		{"a text that is an object", `{"text": {"a": 1}}`, "invalid_payload"},
		{"a text that is a list", `{"text": ["a"]}`, "invalid_payload"},
		{"attachments that are an object", `{"text": "x", "attachments": {"text": "y"}}`, "invalid_payload: attachments is a list"},
		{"blocks that are a text", `{"text": "x", "blocks": "y"}`, "invalid_payload: blocks is a list"},
		{"an attachment that is a number", `{"attachments": [1]}`, "invalid_payload"},
		{"a block that is a text", `{"blocks": ["x"]}`, "invalid_payload"},
		{"fields that are an object", `{"attachments": [{"fields": {}}]}`, "invalid_payload: fields is a list"},
		{"a field's text that is a list", `{"blocks": [{"type": "section", "fields": [[]]}]}`, "invalid_payload"},
		{"elements that are a number", `{"blocks": [{"type": "context", "elements": 1}]}`, "invalid_payload: elements is a list"},
		{"nested too deeply", `{"text": "x", "x": ` + deep + `}`, "invalid_payload: nested too deeply"},
		{"a list a megabyte deep", strings.Repeat("[", 1<<20), "invalid_payload"},
		{"an object and a megabyte of lists", `{"text": "x", "a": ` + strings.Repeat("[", 1<<20), "invalid_payload: nested too deeply"},
		{"an empty object", `{}`, "no_text"},
		{"empty text", `{"text": "  \n "}`, "no_text"},
		{"only a name", `{"username": "Grafana", "icon_emoji": ":fire:"}`, "no_text"},
		{"only what is not read", `{"channel": "#general", "blocks": [{"type": "actions"}, {"type": "divider"}], "attachments": [{"color": "red", "image_url": "https://example.com/i.png"}]}`, "no_text"},
		{"only an empty fence", "{\"text\": \"``` ```\"}", "no_text"},
	} {
		got, err := Render([]byte(c.in), limit, "CI")
		if err == nil || got != "" || !strings.HasPrefix(err.Error(), c.why) || len(err.Error()) > 80 {
			t.Errorf("%s: %q, %v; want an error that begins %q", c.what, got, err, c.why)
		}
	}
	// as deep as a payload may be is still read
	if got, err := Render([]byte(`{"text": "x", "x": `+strings.Repeat(`{"a":`, maxDepth-1)+`1`+strings.Repeat(`}`, maxDepth-1)+`}`), limit, ""); err != nil || got != "x" {
		t.Errorf("at the depth allowed: %q, %v", got, err)
	}
	// and a bracket inside a text is a character, not a level
	if got, err := Render([]byte(`{"text": "`+strings.Repeat(`[{\"`, 100)+`"}`), limit, ""); err != nil || !strings.HasPrefix(got, `[{"[{"`) {
		t.Errorf("brackets in a text: %q, %v", got, err)
	}
}

func TestAFormCarriesItsPayloadInAField(t *testing.T) {
	const payload = `{"text": "from a <https://example.com|form> & more", "channel": "#general"}`
	for _, body := range []string{
		"payload=" + url.QueryEscape(payload),
		"token=x&payload=" + url.QueryEscape(payload) + "&other=1",
		"payload=" + strings.ReplaceAll(url.QueryEscape(payload), "+", "%20"),
		// what curl -d sends when nobody names a type
		payload,
		"\n  " + payload,
	} {
		raw, err := FromForm([]byte(body))
		if err != nil {
			t.Errorf("%q: %v", body, err)
			continue
		}
		if got, err := Render(raw, limit, ""); err != nil || got != "from a form (https://example.com) & more" {
			t.Errorf("%q: %q, %v", body, got, err)
		}
	}
	for _, body := range []string{"", "text=hello", "payloads=%7B%7D", "x=1&y=2", "payload=%zz", "payload"} {
		if raw, err := FromForm([]byte(body)); err == nil {
			if _, err := Render(raw, limit, ""); err == nil {
				t.Errorf("%q is taken", body)
			}
		}
	}
}

func TestOnlyWhatCarriesSlacksFieldsIsSlacks(t *testing.T) {
	for _, slack := range []string{
		`{"text": "x", "channel": "#general"}`, `{"text": "x", "username": "CI"}`, `{"attachments": []}`, `{"blocks": null}`,
		`{"icon_emoji": ":x:", "text": "x"}`, `{"icon_url": "", "text": "x"}`, `{"text": "x", "mrkdwn": true}`, `{"text": "x", "link_names": 1}`,
		`{"text": "x", "thread_ts": "1"}`, `{"text": "x", "unfurl_links": false}`, ` {"text": "x", "parse": "none"}`,
	} {
		if !Shaped([]byte(slack)) {
			t.Errorf("%s is not read as Slack's", slack)
		}
	}
	for _, own := range []string{
		`{"text": "x"}`, `{"body": "x"}`, `{"text": "<!channel> *x*"}`, `{}`, `{"text": "x", "other": {"channel": "#general"}}`,
		``, `[]`, `"channel"`, `{"channel": `, `nope`, `{"text": "x"} {"channel": "y"}`,
	} {
		if Shaped([]byte(own)) {
			t.Errorf("%s is read as Slack's", own)
		}
	}
}

func TestALongPayloadIsCutAndSaysSo(t *testing.T) {
	for what, in := range map[string]string{
		"a long text":        `{"text": "` + strings.Repeat("word ", 5000) + `"}`,
		"a megabyte of text": `{"text": "` + strings.Repeat("è", 500_000) + `"}`,
		"a long fence":       `{"text": "` + "```" + strings.Repeat(`line\n`, 5000) + "```" + `"}`,
		"many attachments":   `{"attachments": [` + strings.Repeat(`{"title": "t", "text": "`+strings.Repeat("x ", 300)+`"},`, 200) + `{}]}`,
		"many blocks":        `{"blocks": [` + strings.Repeat(`{"type": "section", "text": {"type": "mrkdwn", "text": "`+strings.Repeat("x ", 300)+`"}},`, 200) + `{}]}`,
	} {
		got, err := Render([]byte(in), limit, "")
		if n := utf8.RuneCountInString(got); err != nil || n > limit || n < 300 || !strings.HasSuffix(got, "…") {
			t.Errorf("%s: %d characters, %v, ends %q", what, n, err, got[max(0, len(got)-20):])
		}
		if strings.Count(got, "```")%2 != 0 {
			t.Errorf("%s: a block of code is left open", what)
		}
	}
}

func TestANameATitleAndAFooterAreOneShortLineEach(t *testing.T) {
	in := `{"username": "` + strings.Repeat("n", 9000) + `", "attachments": [{"title": "` + strings.Repeat("t", 9000) + `\nsecond line", "footer": "` + strings.Repeat("f", 9000) + `"}]}`
	got, err := Render([]byte(in), limit, "")
	want := "**" + strings.Repeat("n", maxName-1) + "…**\n**" + strings.Repeat("t", 299) + "…**\n\n_" + strings.Repeat("f", 299) + "…_"
	if err != nil || got != want {
		t.Errorf("%q, %v", got, err)
	}
}

func TestOnlyTheFirstOfAListAreRead(t *testing.T) {
	list := func(item string, n int) string {
		return "[" + strings.TrimSuffix(strings.Repeat(item+",", n), ",") + "]"
	}
	for what, c := range map[string]struct {
		in   string
		most int
	}{
		"attachments":             {`{"attachments": ` + list(`{"text": "one"}`, 500) + `}`, maxAttachments},
		"blocks":                  {`{"blocks": ` + list(`{"type": "section", "text": "one"}`, 500) + `}`, maxBlocks},
		"fields of an attachment": {`{"attachments": [{"fields": ` + list(`{"value": "one"}`, 500) + `}]}`, maxFields},
		"fields of a section":     {`{"blocks": [{"type": "section", "fields": ` + list(`"one"`, 500) + `}]}`, maxFields},
		"elements of a context":   {`{"blocks": [{"type": "context", "elements": ` + list(`"one"`, 500) + `}]}`, maxElements},
	} {
		got, err := Render([]byte(c.in), limit, "")
		if n := strings.Count(got, "one"); err != nil || n != c.most {
			t.Errorf("%s: %d are said, %v; want %d", what, n, err, c.most)
		}
	}
}

// a megabyte of empty attachments, or of anything else, costs what it
// weighs and not a structure for each
func TestAHugeListIsNotHeldInMemory(t *testing.T) {
	for what, in := range map[string]string{
		"attachments": `{"text": "x", "attachments": [` + strings.Repeat(`{},`, 340_000) + `{}]}`,
		"blocks":      `{"text": "x", "blocks": [` + strings.Repeat(`{},`, 340_000) + `{}]}`,
		"fields":      `{"text": "x", "attachments": [{"fields": [` + strings.Repeat(`{},`, 340_000) + `{}]}]}`,
		"unknown":     `{"text": "x", "channel": "c", "x": [` + strings.Repeat(`[],`, 340_000) + `[]]}`,
	} {
		raw := []byte(in)
		var before, after runtime.MemStats
		runtime.GC()
		runtime.ReadMemStats(&before)
		shaped := Shaped(raw)
		got, err := Render(raw, limit, "")
		runtime.ReadMemStats(&after)
		if err != nil || got != "x" || !shaped {
			t.Errorf("%s: %q, %v, %v", what, got, err, shaped)
		}
		if spent := after.TotalAlloc - before.TotalAlloc; spent > 6*uint64(len(raw)) {
			t.Errorf("%s: %d bytes were allocated to read %d", what, spent, len(raw))
		}
	}
}
