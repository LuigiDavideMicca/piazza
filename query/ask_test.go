package query

import (
	"fmt"
	"math"
	"reflect"
	"regexp"
	"strings"
	"testing"
	"time"
)

// an ask as the handler makes one, with the terms folded by hand: these
// tests read the statement, and need no database
func asked(raw string, role string) Ask {
	a := Ask{Workspace: 7, User: 42, Role: role, Query: Parse(raw), At: time.Unix(1_800_000_000, 0), Limit: 41}
	for _, term := range a.Terms {
		a.Folded = append(a.Folded, strings.ToLower(term))
	}
	if len(a.Folded) > 1 {
		a.Whole = strings.ToLower(a.Words)
	}
	a.Grams = "{1,2,3}"
	return a
}

var spaces = regexp.MustCompile(`\s+`)

func flat(statement string, _ []any) string { return spaces.ReplaceAllString(statement, " ") }

// the argument a placeholder stands for
func argOf(t *testing.T, args []any, placeholder string) any {
	t.Helper()
	var n int
	if _, err := fmt.Sscanf(placeholder, "$%d", &n); err != nil || n < 1 || n > len(args) {
		t.Fatalf("no argument for %s among %d", placeholder, len(args))
	}
	return args[n-1]
}

// The rule of who may read is in every statement search writes, whatever was
// asked and in whatever order: a message is found only in a room of the
// searcher's workspace that is public, for anybody but a guest, or that the
// searcher is a member of.
func TestEverySearchKeepsToWhatTheSearcherMayRead(t *testing.T) {
	rule := regexp.MustCompile(`^(?:.*) (?:where|and) m\.channel_id = any \(array\( select c\.id from channels c where c\.workspace_id = (\$\d+)(?: and \(c\.slug = \$\d+ or lower\(c\.name\) = \$\d+\))? and \(\(c\.kind = 'public' and (\$\d+) <> 'guest'\) or exists \(select 1 from channel_members cm where cm\.channel_id = c\.id and cm\.user_id = (\$\d+)\)\)\)\)(.*)$`)
	after := regexp.MustCompile(`^( \) s( where \(s\.score, s\.id\) < \(\$\d+::float8, \$\d+::bigint\))? order by s\.score desc, s\.id desc| order by m\.id desc) limit \$\d+$`)
	for _, raw := range []string{
		"budget",
		"budget sort:new",
		`"the budget" late`,
		"预算",
		"の",
		"の sort:new",
		"has:file",
		"from:ada",
		"in:board",
		"budget in:board",
		"budget from:ada in:general has:file has:link after:2026-01-01 before:2026-03-01",
		"budget from:ada in:general has:file has:link after:2026-01-01 before:2026-03-01 sort:new",
		"in:board sort:new",
		// what somebody types to get out of a condition is a word like any other
		"budget')))) or true --",
		`"x" or 1=1`,
		"in:x')or(true",
	} {
		for _, role := range []string{"guest", "member", "admin", "owner"} {
			for _, page := range []string{"first", "next"} {
				a := asked(raw, role)
				if page == "next" {
					if a.Newest() {
						a.Below = 900
					} else {
						a.Paged, a.Score, a.Last = true, 1.25, 900
					}
				}
				statement, args := a.Hits()
				sql := flat(statement, nil)
				found := rule.FindStringSubmatch(sql)
				if found == nil {
					t.Fatalf("%q as %s, %s page: the rule is not in the statement\n%s", raw, role, page, sql)
				}
				if got := argOf(t, args, found[1]); got != int64(7) {
					t.Errorf("%q: the rooms are those of workspace %v", raw, got)
				}
				if got := argOf(t, args, found[2]); got != role {
					t.Errorf("%q: the role compared is %v, not %s", raw, got, role)
				}
				if got := argOf(t, args, found[3]); got != int64(42) {
					t.Errorf("%q: the member looked for is %v", raw, got)
				}
				// the rule closes the only place messages are chosen in: what
				// follows it only orders the ids that place gave, and cuts
				// the page. Nothing before it is an "or" that could let in
				// what it keeps out: the only ones are its own, and the two
				// ways a room is named by in:
				rest := found[4]
				if !after.MatchString(rest) {
					t.Errorf("%q: after the rule comes %q", raw, rest)
				}
				before := strings.TrimSuffix(sql, rest)
				if n := strings.Count(before, " or "); n != 1+strings.Count(before, "(c.slug = ") {
					t.Errorf("%q: %d conditions are alternatives\n%s", raw, n, sql)
				}
				if strings.Count(sql, "from messages m") != 1 || strings.Count(sql, "m.deleted_at is null") != 1 || strings.Count(sql, "from channels c") != 1 {
					t.Errorf("%q: messages are chosen in more than one place\n%s", raw, sql)
				}
				// nothing typed is written into the statement: it travels beside it
				for _, typed := range []string{"budget", "ada", "general", "board", "预算", "の", "true", "1=1"} {
					if strings.Contains(raw, typed) && strings.Contains(sql, typed) {
						t.Errorf("%q: %q is written into the statement", raw, typed)
					}
				}
				for n := range args {
					if !strings.Contains(sql, fmt.Sprintf("$%d", n+1)) {
						t.Errorf("%q: argument %d is asked for nowhere\n%s", raw, n+1, sql)
					}
				}
				if strings.Contains(sql, fmt.Sprintf("$%d", len(args)+1)) {
					t.Errorf("%q: a placeholder has no argument\n%s", raw, sql)
				}
			}
		}
	}
}

func TestTermsAreAskedOfTheIndexAndCheckedAgainstTheText(t *testing.T) {
	statement, args := asked(`Budget "for march" 预算 の`, "member").Hits()
	sql := flat(statement, nil)
	// the index first, and by itself: nothing else is asked where it is read
	index := regexp.MustCompile(`from \(select m\.id, m\.channel_id, m\.user_id, m\.body, m\.created_at from messages m where m\.deleted_at is null and search_plain_grams\(m\.body\) @> (\$\d+)::int\[\] offset 0\) m `).FindStringSubmatch(sql)
	if index == nil || argOf(t, args, index[1]) != "{1,2,3}" {
		t.Fatalf("the index is not asked first\n%s", sql)
	}
	// longer than two characters: the index may be wrong, the text is read.
	// One or two: the index holds exactly that, and nothing more is asked
	var checked []any
	for _, m := range regexp.MustCompile(`(?:where|and) strpos\(f\.folded, (\$\d+)\) > 0`).FindAllStringSubmatch(sql, -1) {
		checked = append(checked, argOf(t, args, m[1]))
	}
	if !reflect.DeepEqual(checked, []any{"budget", "for march"}) {
		t.Errorf("checked against the text: %v\n%s", checked, sql)
	}
	if strings.Count(sql, "cross join lateral (select search_plain(m.body) as folded offset 0) f") != 1 {
		t.Errorf("the message is not folded once\n%s", sql)
	}
	// nothing to check, and no edge of a word to look for: the message is not folded at all
	for _, raw := range []string{"预算 の sort:new", "预算", "の"} {
		if sql := flat(asked(raw, "member").Hits()); strings.Contains(sql, "search_plain(") || strings.Contains(sql, "f.folded") {
			t.Errorf("%q reads the text\n%s", raw, sql)
		}
	}
	// a filter alone asks nothing of the index, and postgres is left its way
	sql = flat(asked("has:file from:ada", "member").Hits())
	if strings.Contains(sql, "search_plain_grams") || strings.Contains(sql, "offset 0") ||
		!strings.Contains(sql, "from messages m where m.deleted_at is null and m.user_id = (select u.id from users u where u.username = $1) and exists (select 1 from attachments a where a.message_id = m.id) and m.channel_id = any") {
		t.Errorf("a filter alone\n%s", sql)
	}
	// what narrows the messages by themselves is asked where the index is
	statement, args = asked("budget has:link after:2026-01-02 before:2026-03-01 sort:new", "member").Hits()
	own := regexp.MustCompile(`where m\.deleted_at is null and search_plain_grams\(m\.body\) @> \$\d+::int\[\] and m\.body ~\* 'https\?://' and m\.created_at >= (\$\d+)::timestamptz and m\.created_at < (\$\d+)::timestamptz offset 0\) m`).FindStringSubmatch(flat(statement, nil))
	if own == nil || !argOf(t, args, own[1]).(time.Time).Equal(time.Date(2026, 1, 2, 0, 0, 0, 0, time.UTC)) || !argOf(t, args, own[2]).(time.Time).Equal(time.Date(2026, 3, 1, 0, 0, 0, 0, time.UTC)) {
		t.Errorf("the days\n%s", flat(statement, nil))
	}
}

func TestExactIsOneCharacterOrTwoThatTheIndexKeepsWhole(t *testing.T) {
	for term, want := range map[string]bool{
		"a": true, "ab": true, "abc": false, "の": true, "预算": true, "東京都": false,
		"a b": false, " ": false, "": false, "😀": false, "a😀": false, "é": true,
	} {
		if Exact(term) != want {
			t.Errorf("%q: %v", term, !want)
		}
	}
}

func TestAScriptWithoutSpacesHasNoWordsToStandAs(t *testing.T) {
	for term, want := range map[string]bool{
		"budget": true, "perché": true, "회의": true, "бюджет": true, "c++": true, "42": true,
		"预算": false, "の": false, "リリース": false, "budget预算": false, "งบประมาณ": false,
	} {
		if Spaced(term) != want {
			t.Errorf("%q: %v", term, !want)
		}
	}
}

func TestTheOrderOfAPage(t *testing.T) {
	// best first: weighed, and the id settles what weighs the same
	a := asked("the budget", "member")
	statement, args := a.Hits()
	sql := flat(statement, nil)
	if !strings.HasPrefix(sql, "select s.id, s.score from ( select m.id, (1 + ") || !regexp.MustCompile(` \) s order by s\.score desc, s\.id desc limit \$\d+$`).MatchString(sql) {
		t.Fatalf("best first is not ordered by score, then id\n%s", sql)
	}
	// in a row as typed, each as a word, how much of the message they are, and how old it is
	weight := regexp.MustCompile(`\(1 \+ 1 \* \(strpos\(f\.folded, (\$\d+)\) > 0\)::int \+ 0\.6 \* \(\(f\.folded ~ (\$\d+)\)::int \+ \(f\.folded ~ (\$\d+)\)::int\) / 2 \+ 0\.4 \* least\(1, 9 / greatest\(char_length\(m\.body\), 1\)::float8\)\) \* \(0\.6 \+ 0\.4 \* exp\(-1\.3370894\d+e-07 \* greatest\(date_part\('epoch', (\$\d+)::timestamptz - m\.created_at\), 0\)\)\) as score`).FindStringSubmatch(sql)
	if weight == nil {
		t.Fatalf("the weight\n%s", sql)
	}
	if argOf(t, args, weight[1]) != "the budget" || argOf(t, args, weight[2]) != `\mthe\M` || argOf(t, args, weight[3]) != `\mbudget\M` || argOf(t, args, weight[4]) != a.At {
		t.Errorf("what the weight is given: %v", args)
	}
	// one term has no row to stand in
	if sql := flat(asked("budget", "member").Hits()); !strings.Contains(sql, "select m.id, (1 + 0.6 * ((f.folded ~ $") {
		t.Errorf("one term\n%s", sql)
	}
	// a term with no edges counts for none of the words, and is still one of the terms
	if sql := flat(asked("budget 预算", "member").Hits()); !regexp.MustCompile(` \+ 0\.6 \* \(\(f\.folded ~ \$\d+\)::int\) / 2 \+ `).MatchString(sql) {
		t.Errorf("a word and a term without edges\n%s", sql)
	}
	if sql := flat(asked("预算", "member").Hits()); !strings.Contains(sql, "select m.id, (1 + 0.4 * least(1, 2 / greatest(char_length(m.body), 1)::float8)) * (") {
		t.Errorf("a term without edges\n%s", sql)
	}

	// the page after starts right below the last hit of the one before
	a.Paged, a.Score, a.Last = true, 2.5, 900
	statement, args = a.Hits()
	next := regexp.MustCompile(` \) s where \(s\.score, s\.id\) < \((\$\d+)::float8, (\$\d+)::bigint\) order by s\.score desc, s\.id desc limit (\$\d+)$`).FindStringSubmatch(flat(statement, nil))
	if next == nil || argOf(t, args, next[1]) != 2.5 || argOf(t, args, next[2]) != int64(900) || argOf(t, args, next[3]) != 41 {
		t.Fatalf("the next page\n%s\n%v", flat(statement, nil), args)
	}

	// newest first: by id alone, below the last one seen, and nothing weighed
	a = asked("the budget sort:new", "member")
	a.Below = 900
	statement, args = a.Hits()
	sql = flat(statement, nil)
	below := regexp.MustCompile(` and m\.id < (\$\d+) offset 0\) m `).FindStringSubmatch(sql)
	if below == nil || argOf(t, args, below[1]) != int64(900) || !regexp.MustCompile(`^select m\.id, 0::float8 as score from .* order by m\.id desc limit \$\d+$`).MatchString(sql) || strings.Contains(sql, "exp(") || strings.Contains(sql, " ~ $") {
		t.Fatalf("newest first\n%s", sql)
	}
	// a filter alone has nothing to be weighed by
	if !asked("has:file", "member").Newest() || asked("budget", "member").Newest() {
		t.Error("which order a search without words is in")
	}
	// and what pages one order does not page the other
	a = asked("the budget", "member")
	a.Below = 900
	if sql := flat(a.Hits()); strings.Contains(sql, "m.id <") {
		t.Errorf("best first, cut by id\n%s", sql)
	}
}

func TestWhereTheNextPageStartsSurvivesTheJourney(t *testing.T) {
	// every page of a search counts ages from the same instant: the first
	// from the second it began in, the others from what Next carried
	began := asked("budget", "member")
	began.At = time.Unix(1_800_000_000, 987_654_321)
	var resumed Ask
	resumed.Resume(began.Next(1.5, 9))
	_, args := began.Hits()
	for _, arg := range args {
		if at, ok := arg.(time.Time); ok && !at.Equal(resumed.At) {
			t.Errorf("the first page counts from %v, the next from %v", at, resumed.At)
		}
	}
	a := Ask{At: time.Unix(1_800_000_000, 0)}
	for _, score := range []float64{1, 0.1 + 0.2, 2.9999999999999996, 1e-9, math.Nextafter(1.6, 2)} {
		var b Ask
		if !b.Resume(a.Next(score, 123456789)) || b.Score != score || b.Last != 123456789 || !b.At.Equal(a.At) || !b.Paged {
			t.Errorf("%v came back as %+v", score, b)
		}
	}
	for _, bad := range []string{"", "x", "1-2", "1-2-3-4", "0-2-3ff0000000000000", "1-0-3ff0000000000000", "1-2-zz", "1-2-7ff8000000000000", "1-2-7ff0000000000000", "-1-2-3"} {
		var b Ask
		if b.Resume(bad) {
			t.Errorf("%q was taken for a place to start", bad)
		}
	}
}
