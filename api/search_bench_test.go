package api

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"piazza/db"
	"piazza/query"
)

// How long search takes, on a database filled by scripts/search-bench.sql.
// Not a test of anything: it prints, for each kind of question, the plan
// postgres chose and the best of twenty-five runs, and fails only if a question
// with words was answered without the index. docs/search.md has the method
// and what it gave.
//
//	SEARCH_BENCH=1 DATABASE_URL=... SESSION_SECRET=... go test ./api -run SearchBench -v
func TestSearchBench(t *testing.T) {
	if os.Getenv("SEARCH_BENCH") == "" {
		t.Skip("set SEARCH_BENCH=1, on a database filled by scripts/search-bench.sql")
	}
	if err := db.Open(); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	var workspace, user, messages int64
	if err := db.DB.QueryRow(`select w.id, u.id, (select count(*) from messages) from workspaces w, users u where w.slug = 'bench' and u.username = 'bench5'`).Scan(&workspace, &user, &messages); err != nil {
		t.Fatalf("no bench workspace: %v", err)
	}
	fmt.Printf("\n%d messages\n\n%-34s %-12s %9s %9s %9s  %s\n", messages, "question", "kind", "from index", "found", "ms", "plan")
	for _, c := range []struct{ kind, raw string }{
		{"1 char, ja", "の"},
		{"1 char, zh", "算"},
		{"1 char, ko", "의"},
		{"1 char, latin", "z"},
		{"2 chars, zh", "预算"},
		{"2 chars, zh, rare", "京海"},
		{"2 chars, ja", "会議"},
		{"2 chars, latin", "to"},
		{"word, ko", "회의"},
		{"word, ja", "リリース"},
		{"word, en", "budget"},
		{"word, it", "fattura"},
		{"word, rare", "kesfengil"},
		{"part of a word", "udge"},
		{"word, the commonest", "the"},
		{"2 words", "budget report"},
		{"3 words", "deploy server staging"},
		{"2 words, zh", "预算 会议"},
		{"phrase", `"budget report"`},
		{"phrase, ja", `"会議です"`},
		{"mixed scripts", "budget 预算"},
		{"wide letters", "ＢＵＤＧＥＴ"},
		{"word, newest first", "budget sort:new"},
		{"1 char, newest first", "の sort:new"},
		{"word and filters", "budget from:bench3 in:room4"},
		{"second page", "budget"},
	} {
		ask := searchAsk{query.Ask{Workspace: workspace, User: user, Role: "member", Query: query.Parse(c.raw), At: time.Now(), Limit: searchPage + 1}}
		if err := ask.folds(ctx); err != nil {
			t.Fatal(err)
		}
		if c.kind == "second page" {
			var score float64
			var last int64
			statement, args := ask.Hits()
			rows, err := db.DB.Query(statement, args...)
			if err != nil {
				t.Fatal(err)
			}
			for rows.Next() {
				rows.Scan(&last, &score)
			}
			rows.Close()
			ask.Paged, ask.Score, ask.Last = true, score, last
		}
		statement, args := ask.statement()
		best, found, fromIndex, plan := 0.0, 0.0, 0.0, ""
		for run := 0; run < 25; run++ {
			var raw string
			if err := db.DB.QueryRow("explain (analyze, buffers, timing off, format json) "+statement, args...).Scan(&raw); err != nil {
				t.Fatalf("%s: %v", c.raw, err)
			}
			var out []struct {
				Plan map[string]any
				Time float64 `json:"Execution Time"`
			}
			if err := json.Unmarshal([]byte(raw), &out); err != nil {
				t.Fatal(err)
			}
			if run == 0 || out[0].Time < best {
				best = out[0].Time
			}
			var nodes []string
			walk(out[0].Plan, func(node map[string]any) {
				kind, _ := node["Node Type"].(string)
				switch {
				case node["Index Name"] == "messages_body_grams":
					fromIndex, _ = node["Actual Rows"].(float64)
					nodes = append(nodes, "bitmap on messages_body_grams")
				case kind == "Seq Scan" && node["Relation Name"] == "messages":
					nodes = append(nodes, "SEQ SCAN ON MESSAGES")
				case node["Subplan Name"] == "CTE hit" || (kind == "Limit" && found == 0):
				}
				if node["Alias"] == "s" || (kind == "Limit" && node["Parent Relationship"] != nil) {
					return
				}
			})
			// what was found, before the page was cut: the rows the sort was given
			walk(out[0].Plan, func(node map[string]any) {
				if kind, _ := node["Node Type"].(string); kind == "Sort" && found == 0 {
					if inner, ok := node["Plans"].([]any); ok && len(inner) > 0 {
						if below, ok := inner[0].(map[string]any); ok && below["Alias"] != "hit" {
							found, _ = below["Actual Rows"].(float64)
						}
					}
				}
			})
			plan = strings.Join(nodes, ", ")
		}
		fmt.Printf("%-34s %-12s %9.0f %9.0f %9.1f  %s\n", c.raw, c.kind, fromIndex, found, best, plan)
		if len(ask.Folded) > 0 && !strings.Contains(plan, "messages_body_grams") {
			t.Errorf("%q was answered without the index: %s", c.raw, plan)
		}
	}
}

func walk(node map[string]any, visit func(map[string]any)) {
	visit(node)
	if inner, ok := node["Plans"].([]any); ok {
		for _, child := range inner {
			if child, ok := child.(map[string]any); ok {
				walk(child, visit)
			}
		}
	}
}
