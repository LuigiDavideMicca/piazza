package slackhook

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/url"
	"regexp"
	"strings"
	"unicode/utf8"
)

// How much of a payload is read. Slack shows fifty blocks and a hundred
// attachments; a message here is 8000 characters, and what would not fit in
// it anyway is not decoded.
const (
	maxDepth       = 32
	maxAttachments = 20
	maxBlocks      = 50
	maxFields      = 20
	maxElements    = 10
	maxName        = 60
)

// Error is why a payload was refused, in words short enough to answer with
type Error string

func (e Error) Error() string { return string(e) }

// seen is a field that is there, whatever it holds
type seen bool

func (s *seen) UnmarshalJSON([]byte) error {
	*s = true
	return nil
}

// Shaped reports whether a JSON body is Slack's and not piazza's own: it
// carries one of the fields only Slack's format has. A body with nothing
// but "text" is piazza's own, in piazza's own formatting, as it always was.
func Shaped(raw []byte) bool {
	var marks struct {
		Attachments seen `json:"attachments"`
		Blocks      seen `json:"blocks"`
		Username    seen `json:"username"`
		IconEmoji   seen `json:"icon_emoji"`
		IconURL     seen `json:"icon_url"`
		Channel     seen `json:"channel"`
		Mrkdwn      seen `json:"mrkdwn"`
		LinkNames   seen `json:"link_names"`
		ThreadTS    seen `json:"thread_ts"`
		Parse       seen `json:"parse"`
		UnfurlLinks seen `json:"unfurl_links"`
		UnfurlMedia seen `json:"unfurl_media"`
	}
	raw = trim(raw)
	if len(raw) == 0 || raw[0] != '{' || json.Unmarshal(raw, &marks) != nil {
		return false
	}
	return bool(marks.Attachments || marks.Blocks || marks.Username || marks.IconEmoji || marks.IconURL || marks.Channel ||
		marks.Mrkdwn || marks.LinkNames || marks.ThreadTS || marks.Parse || marks.UnfurlLinks || marks.UnfurlMedia)
}

// FromForm is the JSON inside a body sent as a form, in its payload field:
// what older tools send. A JSON object sent under a form's content type,
// which is what curl -d does when nobody names a type, is taken as it is.
func FromForm(raw []byte) ([]byte, error) {
	if body := trim(raw); len(body) > 0 && body[0] == '{' {
		return body, nil
	}
	// pair by pair, and only the one asked for is decoded
	for rest := raw; len(rest) > 0; {
		var pair []byte
		pair, rest, _ = bytes.Cut(rest, []byte("&"))
		key, value, _ := bytes.Cut(pair, []byte("="))
		if string(key) != "payload" {
			continue
		}
		decoded, err := url.QueryUnescape(string(value))
		if err != nil {
			return nil, Error("invalid_payload: the payload field is not form-encoded")
		}
		return []byte(decoded), nil
	}
	return nil, Error("invalid_payload: a form carries its JSON in a payload field")
}

func trim(raw []byte) []byte {
	return bytes.TrimSpace(bytes.TrimPrefix(raw, []byte("\xef\xbb\xbf")))
}

// loose is a text, or a number or a truth somebody sent where a text goes
type loose string

func (l *loose) UnmarshalJSON(raw []byte) error {
	switch raw[0] {
	case '"':
		var s string
		if err := json.Unmarshal(raw, &s); err != nil {
			return err
		}
		*l = loose(s)
	case 'n':
		*l = ""
	case '{', '[':
		return Error("invalid_payload: a text was expected, not an object or a list")
	default:
		*l = loose(raw)
	}
	return nil
}

// a text of a block: {"type": "mrkdwn" or "plain_text", "text": "…"}, or
// only the text. An element of another type - a picture - says nothing here
type textObject struct {
	Type loose `json:"type"`
	Text loose `json:"text"`
}

func (t *textObject) UnmarshalJSON(raw []byte) error {
	switch raw[0] {
	case '{':
		type plain textObject
		return json.Unmarshal(raw, (*plain)(t))
	case '[':
		return Error("invalid_payload: a text was expected, not a list")
	}
	t.Type = ""
	return t.Text.UnmarshalJSON(raw)
}

func (t *textObject) words(cap int) string {
	if t == nil {
		return ""
	}
	switch t.Type {
	case "plain_text":
		return strings.TrimSpace(Plain(within(string(t.Text), cap)))
	case "mrkdwn", "":
		return Mrkdwn(within(string(t.Text), cap))
	}
	return ""
}

type payload struct {
	Text        loose           `json:"text"`
	Username    loose           `json:"username"`
	IconEmoji   loose           `json:"icon_emoji"`
	Attachments json.RawMessage `json:"attachments"`
	Blocks      json.RawMessage `json:"blocks"`
}

type attachment struct {
	Pretext   loose           `json:"pretext"`
	Title     loose           `json:"title"`
	TitleLink loose           `json:"title_link"`
	Text      loose           `json:"text"`
	Fallback  loose           `json:"fallback"`
	Footer    loose           `json:"footer"`
	Fields    json.RawMessage `json:"fields"`
	Blocks    json.RawMessage `json:"blocks"`
}

type field struct {
	Title loose `json:"title"`
	Value loose `json:"value"`
}

type block struct {
	Type     loose           `json:"type"`
	Text     *textObject     `json:"text"`
	Fields   json.RawMessage `json:"fields"`
	Elements json.RawMessage `json:"elements"`
}

// a message being put together, paragraph by paragraph, until it is full
type page struct {
	parts []string
	room  int
	// how many of the parts are words and not a rule
	said int
}

// what stands for a divider until the paragraphs are joined: a rule is
// drawn between two of them, not before the first or after the last
const rule = "\x00"

func (p *page) add(s string) {
	if s = strings.TrimSpace(s); s == "" || p.room < 0 {
		return
	}
	p.parts = append(p.parts, s)
	p.said++
	p.room -= utf8.RuneCountInString(s) + 2
}

func (p *page) full() bool { return p.room < 0 }

func (p *page) String() string {
	var kept []string
	for _, part := range p.parts {
		if part == rule {
			if len(kept) == 0 || kept[len(kept)-1] == rule {
				continue
			}
		}
		kept = append(kept, part)
	}
	for len(kept) > 0 && kept[len(kept)-1] == rule {
		kept = kept[:len(kept)-1]
	}
	for i, part := range kept {
		if part == rule {
			kept[i] = "---"
		}
	}
	return strings.Join(kept, "\n\n")
}

var shortcode = regexp.MustCompile(`^:[a-z0-9_+-]{2,30}:$`)

// Render is the one message a Slack payload says, in piazza's formatting,
// of at most limit characters. own is the name the webhook already speaks
// under: a payload that gives itself the same name is not told twice.
//
// What is read: text; username and icon_emoji, as a first line in bold;
// attachments with pretext, title, title_link, text, fields, footer and
// fallback; blocks of type section, header, context and divider. What is
// not: channel - a webhook writes in the room its admin pointed it at;
// icon_url and every picture, which piazza would have to fetch from an
// address the payload chose; buttons and menus, which nobody could answer;
// colours. No address in a payload is called.
func Render(raw []byte, limit int, own string) (string, error) {
	raw = trim(raw)
	if len(raw) == 0 || raw[0] != '{' {
		return "", Error("invalid_payload: a JSON object is expected")
	}
	if !shallow(raw) {
		return "", Error("invalid_payload: nested too deeply")
	}
	var in payload
	if err := json.Unmarshal(raw, &in); err != nil {
		return "", reason(err)
	}
	// a text longer than this is cut before it is read: four bytes are the
	// most a character takes
	cap := 4 * limit
	pg := &page{room: limit}
	if err := pg.blocks(in.Blocks, cap); err != nil {
		return "", err
	}
	// with blocks, text is what Slack shows in a notification and not in
	// the message
	if pg.said == 0 {
		pg.add(Mrkdwn(within(string(in.Text), cap)))
	}
	err := each(in.Attachments, maxAttachments, "attachments", func(dec *json.Decoder) error {
		var a attachment
		if err := dec.Decode(&a); err != nil {
			return reason(err)
		}
		return pg.attachment(a, cap)
	})
	if err != nil {
		return "", err
	}
	body := pg.String()
	if body == "" {
		return "", Error("no_text: nothing to say in text, attachments or blocks")
	}
	if name := oneLine(entities(within(string(in.Username), 4*maxName)), maxName); Bold(name) != "" && !strings.EqualFold(name, strings.TrimSpace(own)) {
		line := Bold(name)
		if emoji := strings.ToLower(strings.TrimSpace(string(in.IconEmoji))); shortcode.MatchString(emoji) {
			line = emoji + " " + line
		}
		body = line + "\n" + body
	}
	// what was sent may be nothing but bytes that are not text, which the
	// cleaning drops: that is said, not stored as an empty message (I13)
	out := Clip(Quiet(printable(body)), limit)
	if out == "" {
		return "", Error("no_text: the payload holds no valid text")
	}
	return out, nil
}

func (p *page) attachment(a attachment, cap int) error {
	before := p.said
	p.add(Mrkdwn(within(string(a.Pretext), cap)))
	head := Bold(oneLine(Plain(within(string(a.Title), cap)), 300))
	if link := strings.TrimSpace(string(a.TitleLink)); (hasPrefixFold(link, "https://") || hasPrefixFold(link, "http://")) && !strings.ContainsAny(link, " \t\r\n") {
		if head == "" {
			head = Address(link)
		} else {
			head += " (" + Address(link) + ")"
		}
	}
	if text := Mrkdwn(within(string(a.Text), cap)); text != "" {
		if head != "" {
			head += "\n"
		}
		head += text
	}
	p.add(head)
	var rows []string
	err := each(a.Fields, maxFields, "fields", func(dec *json.Decoder) error {
		var f field
		if err := dec.Decode(&f); err != nil {
			return reason(err)
		}
		title, value := Bold(oneLine(Plain(within(string(f.Title), cap)), 300)), Mrkdwn(within(string(f.Value), cap))
		switch {
		case title == "":
			title = value
		case strings.Contains(value, "\n"):
			title += "\n" + value
		case value != "":
			title += ": " + value
		}
		if title != "" {
			rows = append(rows, title)
		}
		return nil
	})
	if err != nil {
		return err
	}
	p.add(strings.Join(rows, "\n"))
	if err := p.blocks(a.Blocks, cap); err != nil {
		return err
	}
	p.add(Italic(oneLine(Plain(within(string(a.Footer), cap)), 300)))
	// fallback is what Slack shows where it cannot show the rest: here,
	// when there was no rest
	if p.said == before {
		p.add(Mrkdwn(within(string(a.Fallback), cap)))
	}
	return nil
}

func (p *page) blocks(raw json.RawMessage, cap int) error {
	return each(raw, maxBlocks, "blocks", func(dec *json.Decoder) error {
		var b block
		if err := dec.Decode(&b); err != nil {
			return reason(err)
		}
		switch b.Type {
		case "section":
			p.add(b.Text.words(cap))
			var rows []string
			err := each(b.Fields, maxFields, "fields", func(dec *json.Decoder) error {
				var t textObject
				if err := dec.Decode(&t); err != nil {
					return reason(err)
				}
				if words := t.words(cap); words != "" {
					rows = append(rows, words)
				}
				return nil
			})
			p.add(strings.Join(rows, "\n"))
			return err
		case "header":
			if b.Text != nil {
				if title := oneLine(Plain(within(string(b.Text.Text), cap)), 300); title != "" {
					p.add("## " + title)
				}
			}
		case "context":
			var said []string
			err := each(b.Elements, maxElements, "elements", func(dec *json.Decoder) error {
				var t textObject
				if err := dec.Decode(&t); err != nil {
					return reason(err)
				}
				if words := t.words(cap); words != "" {
					said = append(said, words)
				}
				return nil
			})
			p.add(strings.Join(said, " · "))
			return err
		case "divider":
			if !p.full() {
				p.parts = append(p.parts, rule)
			}
		}
		// actions, input, image, video, file and what Slack adds next:
		// nothing a room can read
		return nil
	})
}

// each reads the first elements of a list one at a time, so that a list of
// a hundred thousand is not a hundred thousand of anything in memory
func each(raw json.RawMessage, most int, name string, read func(*json.Decoder) error) error {
	raw = bytes.TrimSpace(raw)
	if len(raw) == 0 || raw[0] == 'n' {
		return nil
	}
	if raw[0] != '[' {
		return Error("invalid_payload: " + name + " is a list")
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	if _, err := dec.Token(); err != nil {
		return reason(err)
	}
	for n := 0; n < most && dec.More(); n++ {
		if err := read(dec); err != nil {
			return err
		}
	}
	return nil
}

// shallow reports whether nothing in a JSON text is nested deeper than a
// payload ever is, read byte by byte and keeping nothing
func shallow(raw []byte) bool {
	depth, quoted := 0, false
	for i := 0; i < len(raw); i++ {
		switch c := raw[i]; {
		case quoted:
			if c == '\\' {
				i++
			} else if c == '"' {
				quoted = false
			}
		case c == '"':
			quoted = true
		case c == '{' || c == '[':
			if depth++; depth > maxDepth {
				return false
			}
		case c == '}' || c == ']':
			depth--
		}
	}
	return true
}

func reason(err error) error {
	var mine Error
	if errors.As(err, &mine) {
		return mine
	}
	var kind *json.UnmarshalTypeError
	if errors.As(err, &kind) {
		if kind.Field == "" {
			return Error("invalid_payload: an object was expected in a list")
		}
		return Error("invalid_payload: " + kind.Field + " is not what was expected")
	}
	return Error("invalid_payload: not valid JSON")
}

// within is a text cut to at most cap bytes, at a whole character, and
// marked as cut
func within(s string, cap int) string {
	if len(s) <= cap {
		return s
	}
	for cap > 0 && !utf8.RuneStart(s[cap]) {
		cap--
	}
	return s[:cap] + "…"
}

// oneLine is a text on one line, of at most most characters
func oneLine(s string, most int) string {
	s = strings.Join(strings.Fields(s), " ")
	if utf8.RuneCountInString(s) > most {
		s = string([]rune(s)[:most-1]) + "…"
	}
	return s
}

// printable drops what no message holds: bytes that are no character, and
// control characters other than the new line and the tab
func printable(s string) string {
	return strings.Map(func(r rune) rune {
		if (r < ' ' && r != '\n' && r != '\t') || r == 0x7f || r == utf8.RuneError {
			return -1
		}
		return r
	}, s)
}
