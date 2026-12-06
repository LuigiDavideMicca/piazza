package slackhook

import (
	"regexp"
	"strings"
	"testing"
	"unicode/utf8"
)

// the @ of a name that calls nobody: a space with no width follows it
const q = "@​"

// api/messages.go's mentionRe, which is how the server finds who a message
// names and whether it calls the room; the page reads names the same way
var serverMention = regexp.MustCompile(`(?:^|[^a-z0-9._@-])@([a-z0-9][a-z0-9._-]{1,30})`)

// calls is the names the server would read in a message, as say does:
// trimmed, and in lower case
func calls(body string) []string {
	return serverMention.FindAllString(strings.ToLower(strings.TrimSpace(body)), -1)
}

func TestMrkdwnIsWrittenAsPiazzaRendersIt(t *testing.T) {
	for _, c := range []struct{ what, in, want string }{
		{"words", "build 812 is green", "build 812 is green"},
		{"nothing", "", ""},
		{"only spaces", "  \n ", ""},
		{"lines of a tool on windows", "one\r\ntwo\rthree", "one\ntwo\nthree"},

		{"bold", "*bold*", "**bold**"},
		{"italic", "_italic_", "_italic_"},
		{"struck", "~gone~", "~~gone~~"},
		{"all three in a line", "a *b* c _d_ e ~f~ g", "a **b** c _d_ e ~~f~~ g"},
		{"bold of several words", "*two words*, then", "**two words**, then"},
		{"italic with an underscore of its own", "_snake_case_", "*snake_case*"},
		{"one mark inside another: the outer one stays", "*bold _and italic_*", "**bold and italic**"},
		{"three deep", "~*_all_*~", "~~all~~"},
		{"code inside a mark", "*run `make`*", "**run make**"},
		{"a star inside bold", "*a*b*", "**ab**"},

		{"a star between digits", "2*3*4", "2*3*4"},
		{"stars with spaces", "a * b * c", "a * b * c"},
		{"a mark nobody closed", "*open and _open", "*open and _open"},
		{"a name with underscores", "snake_case_name", "snake_case_name"},
		{"markdown's own bold", "**already**", "**already**"},
		{"markdown's own strike", "~~already~~", "~~already~~"},
		{"a mark alone", "*", "*"},
		{"two marks and nothing between", "_ _", "_ _"},

		{"code", "`a*b*c`", "`a*b*c`"},
		{"code keeps what is in it", "`<b> &amp; _x_`", "`<b> & _x_`"},
		{"a tick nobody closed", "it`s", "it`s"},
		{"two ticks", "``", "``"},
		{"a fence", "```\nx := *p\n```", "```\nx := *p\n```"},
		{"a fence on one line", "before ```x := 1``` after", "before\n```\nx := 1\n```\nafter"},
		{"a fence with the code beside it", "```line one\nline two```", "```\nline one\nline two\n```"},
		{"entities inside a fence", "```a &lt; b```", "```\na < b\n```"},
		{"a fence nobody closed", "```oops", "oops"},
		{"an empty fence", "a ``` ``` b", "a b"},
		{"two fences", "```a``````b```", "```\na\n```\n```\nb\n```"},

		{"a quote", "> quoted *b*", "> quoted **b**"},
		{"a quote as Slack escapes it", "&gt; quoted", "> quoted"},
		{"a quote without its space", ">quoted", "> quoted"},
		{"an empty line of a quote", "> a\n>\n> b", "> a\n>\n> b"},
		{"the rest quoted", "said:\n>>> all\nof it", "said:\n> all\n> of it"},
		{"the rest quoted from the line below", ">>>\nall", "> all"},

		{"bullets", "• one\n• two", "- one\n- two"},
		{"a list as markdown writes it", "- one\n- *two*", "- one\n- **two**"},
		{"an indented item", "  - nested\n    ◦ deeper", "- nested\n- deeper"},
		{"a numbered list", "1. a\n2. b", "1. a\n2. b"},
		{"an indented number", "   1) a", "1) a"},
		{"a bullet that is a word", "•one", "•one"},

		{"a link with a label", "<https://example.com/a|the page>", "the page (https://example.com/a)"},
		{"a link alone", "<https://example.com/a>", "https://example.com/a"},
		{"a link labelled with itself", "<https://example.com|https://example.com>", "https://example.com"},
		{"a link in a sentence", "see <https://example.com|here>.", "see here (https://example.com)."},
		{"a link inside bold", "*see <https://example.com|here> now*", "**see here now** (https://example.com)"},
		{"only a link inside bold", "*<https://example.com>*", "https://example.com"},
		{"an address inside bold", "*docs: https://example.com/a*", "**docs:** (https://example.com/a)"},
		{"an address with a query", "<https://example.com/?a=1&amp;b=2|q>", "q (https://example.com/?a=1&b=2)"},
		{"an address that ends in a bracket", "<https://en.wikipedia.org/wiki/Foo_(bar)>", "https://en.wikipedia.org/wiki/Foo_(bar%29"},
		{"an address with a name in it", "<https://example.com/@ada/post>", "https://example.com/%40ada/post"},
		{"an address written out is left alone", "at https://example.com/*a*/_b_?x=1&amp;y=2 now", "at https://example.com/*a*/_b_?x=1&y=2 now"},
		{"an address written out with a name in it", "https://example.com/@channel", "https://example.com/%40channel"},
		{"a label that is another address", "<https://evil.example|https://bank.example>", "https://bank.example (https://evil.example)"},
		{"a letter box", "<mailto:ops@example.com|write to ops>", "write to ops"},
		{"a letter box alone", "<mailto:ops@example.com>", "ops@example.com"},
		{"not an address", "<javascript:alert(1)|x>", "<javascript:alert(1)|x>"},
		{"an address with a space", "<https://a b|x>", "<https://a b|x>"},

		{"the whole room", "<!channel> the build is red", q + "channel the build is red"},
		{"whoever is around", "<!here>", q + "here"},
		{"everyone", "<!everyone>", q + "everyone"},
		{"the whole room, labelled", "<!channel|@channel>", q + "channel"},
		{"the whole room, written out", "@channel look", q + "channel look"},
		{"whoever is around, written out", "hey @here", "hey " + q + "here"},
		{"the whole room in capitals", "@CHANNEL", q + "CHANNEL"},
		{"the whole room in brackets", "(@channel)", "(" + q + "channel)"},
		{"the whole room in bold", "*@channel*", "**" + q + "channel**"},
		{"the whole room in code", "`@channel`", "`" + q + "channel`"},
		{"the whole room in a fence", "```@here```", "```\n" + q + "here\n```"},
		{"the whole room in a label", "<https://example.com|@channel>", q + "channel (https://example.com)"},
		{"the whole room in a quote", "> @channel", "> " + q + "channel"},
		{"somebody by id", "<@U024BE7LH> broke it", q + "U024BE7LH broke it"},
		{"somebody by id and name", "<@U024BE7LH|ada>", q + "ada"},
		{"somebody written out", "thanks @ada.", "thanks " + q + "ada."},
		{"a group", "<!subteam^S0123|@ops>", q + "ops"},
		{"a group without its name", "<!subteam^S0123>", q + "subteam"},
		{"a room by id and name", "<#C024BE7LR|releases>", "#releases"},
		{"a room by id", "<#C024BE7LR>", "#C024BE7LR"},
		{"a date", "<!date^1392734382^{date} at {time}|14 February>", "14 February"},
		{"a letter box is no name", "write to ops@example.com", "write to ops@example.com"},
		{"an at alone", "5 @ 3", "5 @ 3"},

		{"entities", "a &amp; b &lt;c&gt;", "a & b <c>"},
		{"an entity is read once", "&amp;lt;b&amp;gt;", "&lt;b&gt;"},
		{"an entity piazza does not know", "&quot;x&quot; &nbsp;", "&quot;x&quot; &nbsp;"},
		{"an escaped bracket makes no link", "&lt;https://example.com|x&gt;", "<https://example.com|x>"},
		{"a shortcode", ":tada: shipped :+1:", ":tada: shipped :+1:"},

		{"a bracket somebody wrote", "a < b > c", "a < b > c"},
		{"a word in brackets", "<notalink>", "<notalink>"},
		{"brackets and nothing", "<> <|> <@> <!> <#>", "<> <|> <@> <!> <#>"},
		{"a bracket nobody closed", "<https://example.com", "<https://example.com"},
		{"a bracket inside a bracket", "<<!here>>", "<" + q + "here>"},
		{"an ampersand alone", "R&D &amp", "R&D &amp"},
	} {
		if got := Mrkdwn(c.in); got != c.want {
			t.Errorf("%s: %q\n got %q\nwant %q", c.what, c.in, got, c.want)
		}
	}
}

func TestNothingMrkdwnWritesCallsAnybody(t *testing.T) {
	for _, in := range []string{
		"<!channel>", "<!here>", "<!everyone>", "<!channel|@channel>", "<!here|here>", "@channel", "@here", "@CHANNEL", "@Here.",
		"\n@channel", "\t@here", "x\n@channel", "(@channel)", "*@channel*", "_@here_", "~@channel~", "`@channel`", "```@channel```",
		"> @channel", "&gt; @here", ">>> @channel\n@here", "• @channel", "<https://example.com|@channel>", "<https://example.com/@channel>",
		"https://example.com/@channel", "HTTPS://EXAMPLE.COM/@here", "<mailto:x@example.com|@channel>", "<@channel>", "<@U1|channel>", "<@U1|@here>",
		"<#C1|@channel>", "<!subteam^S1|@channel>", "<!date^1^{date}|@here>", "&lt;!channel&gt;", "@<!channel>", "<<!channel>>", "@@channel @channel",
		"@Kevin", "@İan", "@ada @ada.b @ada-b_c", "a@channel @channel", "é@here", "<!channel", "!channel> @channel<",
		"@​channel", "@ channel", "%40channel @channel",
	} {
		out := Mrkdwn(in)
		if found := calls(out); len(found) > 0 {
			t.Errorf("%q is written %q, which calls %q", in, out, found)
		}
		if again := Quiet(out); again != out {
			t.Errorf("%q: quiet twice is not quiet once: %q, then %q", in, out, again)
		}
	}
	if len(calls("@channel")) != 1 || len(calls("hey @here.")) != 1 || len(calls(" @Kevin")) != 1 {
		t.Fatal("the test no longer reads names as the server does")
	}
}

func TestQuietLeavesAloneWhatIsNoName(t *testing.T) {
	for _, same := range []string{"", "no name here", "ops@example.com", "a@b @ @@ @.", "5 @ 3", "trailing@"} {
		if got := Quiet(same); got != same {
			t.Errorf("%q became %q", same, got)
		}
	}
	for in, want := range map[string]string{
		"@a":                              q + "a",
		"@channel":                        q + "channel",
		"x @here y":                       "x " + q + "here y",
		"see https://example.com/@ada ok": "see https://example.com/%40ada ok",
		"https://a.example/@x and @x":     "https://a.example/%40x and " + q + "x",
		"\"https://a.example/\"@x":        "\"https://a.example/\"" + q + "x",
	} {
		if got := Quiet(in); got != want {
			t.Errorf("%q: got %q, want %q", in, got, want)
		}
	}
}

func TestPlainReadsOnlyTheEntities(t *testing.T) {
	for in, want := range map[string]string{
		"*not bold* &amp; <https://example.com|not a link>": "*not bold* & <https://example.com|not a link>",
		"<!channel> and @channel":                           "<!channel> and " + q + "channel",
	} {
		if got := Plain(in); got != want {
			t.Errorf("%q: got %q, want %q", in, got, want)
		}
	}
}

func TestAnAddressIsLinkedWholeAndNoFurther(t *testing.T) {
	for in, want := range map[string]string{
		"https://example.com/a":             "https://example.com/a",
		"https://example.com/a.":            "https://example.com/a%2E",
		"https://example.com/a_(b)":         "https://example.com/a_(b%29",
		"https://example.com/a?":            "https://example.com/a",
		"https://example.com/a?b=1!":        "https://example.com/a?b=1%21",
		"https://example.com/~ada_":         "https://example.com/~ada%5F",
		"https://example.com/\"a\"<b>`c` d": "https://example.com/%22a%22%3Cb%3E%60c%60%20d",
		"https://user@example.com/":         "https://user%40example.com/",
	} {
		if got := Address(in); got != want {
			t.Errorf("%q: got %q, want %q", in, got, want)
		}
	}
}

func TestClipEndsALongTextWhereItCanBeRead(t *testing.T) {
	if got := Clip("  short  ", 20); got != "short" {
		t.Errorf("a short text: %q", got)
	}
	long := strings.Repeat("word ", 100)
	got := Clip(long, 60)
	if utf8.RuneCountInString(got) > 60 || !strings.HasSuffix(got, "word…") {
		t.Errorf("a long text: %q", got)
	}
	// characters are counted, not bytes
	if got := Clip(strings.Repeat("è", 100), 40); utf8.RuneCountInString(got) > 40 || !strings.HasSuffix(got, "è…") || !utf8.ValidString(got) {
		t.Errorf("accents: %q", got)
	}
	// an address is not cut into another address
	got = Clip(strings.Repeat("a ", 20)+"https://example.com/"+strings.Repeat("x", 100), 80)
	if strings.Contains(got, "https://") || !strings.HasSuffix(got, "a…") {
		t.Errorf("an address at the cut: %q", got)
	}
	// a block of code that was cut is closed
	got = Clip("```\n"+strings.Repeat("line of code\n", 50)+"```", 100)
	if utf8.RuneCountInString(got) > 100 || !strings.HasSuffix(got, "\n```\n…") || strings.Count(got, "```") != 2 {
		t.Errorf("a fence at the cut: %q", got)
	}
	for limit := 0; limit < 12; limit++ {
		if got := Clip(strings.Repeat("x", 50), limit); utf8.RuneCountInString(got) > limit {
			t.Errorf("limit %d: %q", limit, got)
		}
	}
}

// a line of a hundred thousand marks that open and never close is read
// once, not once for each
func TestALongLineOfMarksIsReadOnce(t *testing.T) {
	for _, unit := range []string{"*a ", "_a ", "~a ", "`", "<", "<a ", "&", "*_~`<", "<!here", "*a* ", "https://a "} {
		Mrkdwn(strings.Repeat(unit, 200_000/len(unit)))
	}
}
