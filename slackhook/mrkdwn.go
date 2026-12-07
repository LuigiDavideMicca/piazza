// Package slackhook reads what a tool posts to a Slack "incoming webhook"
// and says it in piazza's own words: the payload flattened to one message,
// and Slack's mrkdwn turned into the small grammar lib/format.ts renders.
//
// It touches no database and calls no address. A picture a payload names is
// never fetched, a room it names is never written in, and nothing it writes
// calls anybody: see Quiet.
package slackhook

import (
	"strings"
	"unicode"
	"unicode/utf8"
)

// Mrkdwn is a text in Slack's mrkdwn, written the way piazza renders it.
//
//	*bold*              **bold**
//	_italic_            _italic_
//	~struck~            ~~struck~~
//	`code`, ``` code    the same, a fence on lines of its own
//	> quoted, >>> rest  "> " before each line
//	• item              - item
//	<https://a|label>   label (https://a)
//	<@U1> <#C1|room>    @U1 #room, as words: they call nobody
//	<!channel> <!here>  @channel @here, as words: they call nobody
//	&amp; &lt; &gt;     & < >
//
// piazza has no link with a label and no emphasis inside emphasis, so a
// label is followed by its address, and of two marks one inside the other
// the outer one is kept. :shortcodes: are left as they are.
func Mrkdwn(s string) string { return Quiet(Convert(s)) }

// Convert is Mrkdwn without Quiet: the names stay names. For what was said
// in Slack and is carried into piazza as it was, where nothing is rung
// because nothing is sent - not for what a tool posts now.
func Convert(s string) string {
	s = strings.ReplaceAll(strings.ReplaceAll(s, "\r\n", "\n"), "\r", "\n")
	// odd pieces are code; a fence nobody closed is not one
	pieces := strings.Split(s, "```")
	if len(pieces)%2 == 0 {
		last := len(pieces) - 1
		pieces[last-1] += pieces[last]
		pieces = pieces[:last]
	}
	var out []string
	for i, piece := range pieces {
		if i%2 == 1 {
			code := strings.Trim(textOf(piece), "\n")
			if strings.TrimSpace(code) == "" {
				continue
			}
			// a fence is read at the start of a line, and whatever
			// follows the closing one on its line is lost
			if n := len(out); n > 0 {
				if out[n-1] = strings.TrimRight(out[n-1], " \t"); out[n-1] != "" && !strings.HasSuffix(out[n-1], "\n") {
					out[n-1] += "\n"
				}
			}
			out = append(out, "```\n"+code+"\n```\n")
			continue
		}
		if i > 0 {
			piece = strings.TrimPrefix(strings.TrimLeft(piece, " \t"), "\n")
		}
		out = append(out, lines(piece))
	}
	return strings.TrimSpace(strings.Join(out, ""))
}

// Plain is a text Slack calls plain_text: only its three entities are read
func Plain(s string) string { return Quiet(entities(s)) }

func entities(s string) string {
	if !strings.Contains(s, "&") {
		return s
	}
	var b strings.Builder
	for i := 0; i < len(s); {
		if r, n := entity(s[i:]); n > 0 {
			b.WriteByte(r)
			i += n
			continue
		}
		b.WriteByte(s[i])
		i++
	}
	return b.String()
}

// lines reads what is said of a whole line - a quote, an item of a list -
// and then the line itself
func lines(s string) string {
	var out []string
	// after >>> everything is quoted
	rest := false
	for _, line := range strings.Split(s, "\n") {
		quoted := rest
		switch {
		case rest:
		case strings.HasPrefix(line, ">>>"), strings.HasPrefix(line, "&gt;&gt;&gt;"):
			line = strings.TrimPrefix(strings.TrimPrefix(line, ">>>"), "&gt;&gt;&gt;")
			rest = true
			// the quote may start on the line below
			if strings.TrimSpace(line) == "" {
				continue
			}
			quoted = true
		case strings.HasPrefix(line, ">"), strings.HasPrefix(line, "&gt;"):
			line = strings.TrimPrefix(strings.TrimPrefix(line, ">"), "&gt;")
			quoted = true
		}
		if quoted {
			out = append(out, strings.TrimRight("> "+inline(strings.TrimPrefix(line, " ")), " "))
			continue
		}
		out = append(out, item(line))
	}
	return strings.Join(out, "\n")
}

// item is a line of a list, if it is one. Slack has no lists: tools draw
// them with a bullet, or indent them, and piazza reads "- " and "1. " only
// at the start of a line
func item(line string) string {
	body := strings.TrimLeft(line, " \t")
	for _, bullet := range []string{"•", "◦", "▪", "‣", "∙"} {
		if after, ok := strings.CutPrefix(body, bullet); ok && (strings.HasPrefix(after, " ") || strings.HasPrefix(after, "\t")) {
			return "- " + inline(strings.TrimLeft(after, " \t"))
		}
	}
	if len(body) < len(line) && listed(body) {
		return inline(body)
	}
	return inline(line)
}

// listed: "- x", "* x", "1. x" or "1) x"
func listed(s string) bool {
	if strings.HasPrefix(s, "- ") || strings.HasPrefix(s, "* ") {
		return true
	}
	digits := 0
	for digits < len(s) && digits < 3 && s[digits] >= '0' && s[digits] <= '9' {
		digits++
	}
	return digits > 0 && digits+1 < len(s) && (s[digits] == '.' || s[digits] == ')') && s[digits+1] == ' '
}

// what was looked for in a line and is not there: a line of nothing but
// opening marks is read once, not once for each of them
type missing struct {
	tick bool
	mark [3]bool
}

func markIndex(c byte) int {
	switch c {
	case '*':
		return 0
	case '_':
		return 1
	}
	return 2
}

// inline is one line, mark by mark
func inline(s string) string {
	var b strings.Builder
	var none missing
	for i := 0; i < len(s); {
		switch c := s[i]; c {
		case '`':
			if end := closeTick(s, i, &none); end > 0 {
				if code := strings.ReplaceAll(textOf(s[i+1:end]), "`", ""); strings.TrimSpace(code) != "" {
					b.WriteString("`" + code + "`")
				}
				i = end + 1
				continue
			}
		case '<':
			if t, n := angle(s[i:]); n > 0 {
				b.WriteString(t.plain())
				i += n
				continue
			}
		case '&':
			if r, n := entity(s[i:]); n > 0 {
				b.WriteByte(r)
				i += n
				continue
			}
		case 'h', 'H':
			// an address is copied as it is: a mark inside it is part of it
			if n := bare(s[i:]); n > 0 {
				b.WriteString(entities(s[i : i+n]))
				i += n
				continue
			}
		case '*', '_', '~':
			// two of them are somebody's markdown, which piazza reads as it is
			if run := runOf(s, i); run > 1 {
				b.WriteString(s[i : i+run])
				i += run
				continue
			}
			if opens(s, i) {
				if end := closeMark(s, i, &none); end > 0 {
					text, links := textIn(s[i+1:end], 0)
					b.WriteString(wrap(c, text, links))
					i = end + 1
					continue
				}
			}
		}
		b.WriteByte(s[i])
		i++
	}
	return b.String()
}

// bare is how long the address written at the start of s is, as piazza
// reads one: to the next space, quote or angle bracket
func bare(s string) int {
	if !hasPrefixFold(s, "https://") && !hasPrefixFold(s, "http://") {
		return 0
	}
	end := strings.IndexFunc(s, func(r rune) bool { return unicode.IsSpace(r) || r == '<' || r == '>' || r == '"' || r == '`' })
	if end < 0 {
		end = len(s)
	}
	return end
}

func runOf(s string, i int) int {
	n := 1
	for i+n < len(s) && s[i+n] == s[i] {
		n++
	}
	return n
}

// a mark opens after the start of the line or something that is not a
// letter or a digit, and before something that is not a space
func opens(s string, i int) bool {
	if i > 0 {
		if prev, _ := utf8.DecodeLastRuneInString(s[:i]); unicode.IsLetter(prev) || unicode.IsDigit(prev) {
			return false
		}
	}
	next, size := utf8.DecodeRuneInString(s[i+1:])
	return size > 0 && !unicode.IsSpace(next)
}

func closeTick(s string, i int, none *missing) int {
	if none.tick {
		return -1
	}
	if at := strings.IndexByte(s[i+1:], '`'); at > 0 {
		return i + 1 + at
	} else if at < 0 {
		none.tick = true
	}
	return -1
}

// closeMark is where the mark opened at i closes: the same mark, alone,
// after something that is not a space and before something that is not a
// letter or a digit. Code and what stands between < and > are stepped over
func closeMark(s string, i int, none *missing) int {
	c := s[i]
	if none.mark[markIndex(c)] {
		return -1
	}
	var inner missing
	for j := i + 1; j < len(s); j++ {
		switch s[j] {
		case '`':
			if end := closeTick(s, j, &inner); end > 0 {
				j = end
			}
		case '<':
			if _, n := angle(s[j:]); n > 0 {
				j += n - 1
			}
		case c:
			if run := runOf(s, j); run > 1 {
				j += run - 1
				continue
			}
			if j == i+1 {
				continue
			}
			if prev, _ := utf8.DecodeLastRuneInString(s[:j]); unicode.IsSpace(prev) {
				continue
			}
			if next, size := utf8.DecodeRuneInString(s[j+1:]); size > 0 && (unicode.IsLetter(next) || unicode.IsDigit(next)) {
				continue
			}
			return j
		}
	}
	none.mark[markIndex(c)] = true
	return -1
}

// textIn is what stands inside a mark, without the marks inside it, and
// the addresses it links to: piazza's emphasis holds words and nothing else
func textIn(s string, depth int) (string, []string) {
	var b strings.Builder
	var links []string
	var none missing
	for i := 0; i < len(s); {
		switch c := s[i]; c {
		case '`':
			if end := closeTick(s, i, &none); end > 0 {
				b.WriteString(strings.ReplaceAll(textOf(s[i+1:end]), "`", ""))
				i = end + 1
				continue
			}
		case '<':
			if t, n := angle(s[i:]); n > 0 {
				b.WriteString(t.text)
				if t.link != "" {
					links = append(links, t.link)
				}
				i += n
				continue
			}
		case '&':
			if r, n := entity(s[i:]); n > 0 {
				b.WriteByte(r)
				i += n
				continue
			}
		case 'h', 'H':
			if n := bare(s[i:]); n > 0 {
				// the full stop after it is the sentence's
				raw := strings.TrimRight(s[i:i+n], ".,;:!?)")
				links = append(links, entities(raw))
				i += len(raw)
				continue
			}
		case '*', '_', '~':
			if depth < 3 && runOf(s, i) == 1 && opens(s, i) {
				if end := closeMark(s, i, &none); end > 0 {
					text, more := textIn(s[i+1:end], depth+1)
					b.WriteString(text)
					links = append(links, more...)
					i = end + 1
					continue
				}
			}
		}
		b.WriteByte(s[i])
		i++
	}
	return b.String(), links
}

// textOf is a text read for its entities and for what stands between < and
// >, with every other mark left as written: what is inside code
func textOf(s string) string {
	var b strings.Builder
	for i := 0; i < len(s); {
		switch s[i] {
		case '<':
			if t, n := angle(s[i:]); n > 0 {
				b.WriteString(t.plain())
				i += n
				continue
			}
		case '&':
			if r, n := entity(s[i:]); n > 0 {
				b.WriteByte(r)
				i += n
				continue
			}
		}
		b.WriteByte(s[i])
		i++
	}
	return b.String()
}

// wrap puts piazza's mark around words, and after it the addresses they
// linked to: an address inside a mark would be shown as words, not as a link
func wrap(mark byte, text string, links []string) string {
	text = strings.TrimSpace(text)
	out := ""
	switch mark {
	case '*':
		if text = strings.ReplaceAll(text, "*", ""); text != "" {
			out = "**" + text + "**"
		}
	case '~':
		if text = strings.ReplaceAll(text, "~", ""); text != "" {
			out = "~~" + text + "~~"
		}
	default:
		out = Italic(text)
	}
	for _, link := range links {
		if out == "" {
			out = link
		} else {
			out += " (" + link + ")"
		}
	}
	return out
}

// Italic is words between the marks piazza reads as italic: underscores,
// or stars when the words have an underscore of their own
func Italic(text string) string {
	text = strings.TrimSpace(text)
	if !strings.Contains(text, "_") {
		if text == "" {
			return ""
		}
		return "_" + text + "_"
	}
	if text = strings.TrimSpace(strings.ReplaceAll(text, "*", "")); text == "" {
		return ""
	}
	return "*" + text + "*"
}

// Bold is words between piazza's marks for bold
func Bold(text string) string {
	if text = strings.TrimSpace(strings.ReplaceAll(text, "*", "")); text == "" {
		return ""
	}
	return "**" + text + "**"
}

func entity(s string) (byte, int) {
	switch {
	case strings.HasPrefix(s, "&amp;"):
		return '&', 5
	case strings.HasPrefix(s, "&lt;"):
		return '<', 4
	case strings.HasPrefix(s, "&gt;"):
		return '>', 4
	}
	return 0, 0
}

// what stood between < and >: the words it is shown as, and the address it
// points to when it is a link
type token struct {
	text string
	link string
}

func (t token) plain() string {
	switch {
	case t.link == "":
		return t.text
	case t.text == "" || t.text == t.link:
		return t.link
	}
	return t.text + " (" + t.link + ")"
}

const longestToken = 4096

// angle reads <target> or <target|label> at the start of s, and says how
// many bytes it took; 0 when what is there is only a < somebody wrote
func angle(s string) (token, int) {
	end := -1
	for i := 1; i < len(s) && i < longestToken; i++ {
		if s[i] == '>' {
			end = i
			break
		}
		if s[i] == '<' || s[i] == '\n' {
			break
		}
	}
	if end < 2 {
		return token{}, 0
	}
	target, label, _ := strings.Cut(s[1:end], "|")
	target, label = entities(target), strings.Join(strings.Fields(entities(label)), " ")
	// a date's format is the one target with spaces in it
	if target == "" || (!strings.HasPrefix(target, "!date^") && strings.IndexFunc(target, func(r rune) bool { return unicode.IsSpace(r) || unicode.IsControl(r) }) >= 0) {
		return token{}, 0
	}
	switch {
	case hasPrefixFold(target, "https://"), hasPrefixFold(target, "http://"):
		if label == target {
			label = ""
		}
		return token{text: label, link: Address(target)}, end + 1
	case hasPrefixFold(target, "mailto:"):
		if label == "" {
			label = target[len("mailto:"):]
		}
		return token{text: label}, end + 1
	case target[0] == '@', target[0] == '#':
		// somebody, or a room, by an id only Slack can read: the label is
		// the name when there is one
		if label = strings.TrimLeft(label, "@#"); label == "" {
			label = target[1:]
		}
		if label == "" {
			return token{}, 0
		}
		return token{text: target[:1] + label}, end + 1
	case target[0] == '!':
		// <!here>, <!channel>, <!everyone>, <!subteam^S1|@team>,
		// <!date^1392734382^{date}|14 February>
		word, _, _ := strings.Cut(target[1:], "^")
		switch {
		case word == "":
			return token{}, 0
		case word == "date":
			return token{text: label}, end + 1
		case label == "":
			label = "@" + word
		}
		return token{text: label}, end + 1
	}
	return token{}, 0
}

func hasPrefixFold(s, prefix string) bool {
	return len(s) >= len(prefix) && strings.EqualFold(s[:len(prefix)], prefix)
}

// Address is an http or https address written so that piazza links all of
// it and nothing more: it stops reading one at a space, a quote or an angle
// bracket, and leaves the punctuation at its end outside the link. An @ in
// it would be read as a name on the server (api/messages.go), so it is
// written as %40.
func Address(raw string) string {
	var b strings.Builder
	for i := 0; i < len(raw); i++ {
		switch c := raw[i]; c {
		case '"', '<', '>', '@', '`', ' ':
			b.WriteString(percent(c))
		default:
			b.WriteByte(c)
		}
	}
	out := b.String()
	end := len(out)
	for end > 0 && strings.IndexByte(".,;:!?)*_~", out[end-1]) >= 0 {
		end--
	}
	tail := out[end:]
	out = out[:end]
	for i := 0; i < len(tail); i++ {
		// a question mark with nothing after it asks nothing
		if tail[i] != '?' || i+1 < len(tail) {
			out += percent(tail[i])
		}
	}
	return out
}

func percent(c byte) string {
	const hex = "0123456789ABCDEF"
	return string([]byte{'%', hex[c>>4], hex[c&15]})
}

// what the server reads as a name after an @, and what may stand before
// the @ of something that is not one: api/messages.go's mentionRe
func nameStart(r rune) bool {
	r = unicode.ToLower(r)
	return (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9')
}

func nameInside(r rune) bool {
	return nameStart(r) || r == '.' || r == '_' || r == '@' || r == '-'
}

// Quiet takes the call out of every @name in a text: @channel, @here, a
// person's name, a group's. The words stay and read the same; a space with
// no width after the @ keeps the server and the page from reading a name
// there, so nobody is rung and nobody is written to. Whoever holds a
// webhook's address in Slack's format speaks in one room and calls nobody
// in it. Inside an address the @ is written %40, which leaves the address
// working.
func Quiet(s string) string {
	if !strings.Contains(s, "@") {
		return s
	}
	var b strings.Builder
	b.Grow(len(s) + 8)
	// where the address being read ends, when one is
	address := 0
	prev := rune(-1)
	for i, r := range s {
		if i >= address && (hasPrefixFold(s[i:], "https://") || hasPrefixFold(s[i:], "http://")) {
			address = i + strings.IndexByte(s[i:], '/') + 2
			for address < len(s) {
				next, size := utf8.DecodeRuneInString(s[address:])
				if unicode.IsSpace(next) || next == '<' || next == '>' || next == '"' {
					break
				}
				address += size
			}
		}
		switch {
		case r != '@':
			b.WriteRune(r)
		case i < address:
			b.WriteString("%40")
			r = '0'
		default:
			b.WriteByte('@')
			next, size := utf8.DecodeRuneInString(s[i+1:])
			if size > 0 && nameStart(next) && (prev < 0 || !nameInside(prev)) {
				b.WriteRune(noWidth)
			}
		}
		prev = r
	}
	return b.String()
}

// a zero-width space: it shows as nothing and is no part of a name
const noWidth = '​'

// Clip is a text of at most limit characters. One that was longer ends in
// an ellipsis, at the end of a word where there is one, and closes the
// block of code it was cut inside of
func Clip(s string, limit int) string {
	s = strings.TrimSpace(s)
	if utf8.RuneCountInString(s) <= limit {
		return s
	}
	if limit < 8 {
		return string([]rune(s)[:max(limit, 0)])
	}
	// room for "\n```\n" and the ellipsis
	keep := limit - 6
	cut := 0
	for n := 0; n < keep; n++ {
		_, size := utf8.DecodeRuneInString(s[cut:])
		cut += size
	}
	if next, _ := utf8.DecodeRuneInString(s[cut:]); !unicode.IsSpace(next) {
		// not in the middle of a word, nor of an address, which would
		// still be a link, to somewhere else
		if at := strings.LastIndexAny(s[:cut], " \n\t"); at > cut/2 {
			cut = at
		}
	}
	s = strings.TrimRightFunc(s[:cut], unicode.IsSpace)
	fences := 0
	for _, line := range strings.Split(s, "\n") {
		if strings.HasPrefix(strings.TrimLeft(line, " \t"), "```") {
			fences++
		}
	}
	if fences%2 == 1 {
		return s + "\n```\n…"
	}
	return s + "…"
}
