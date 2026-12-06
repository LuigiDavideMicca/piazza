package db

import (
	"reflect"
	"strings"
	"testing"
)

func TestAMigrationOutsideATransactionIsCutIntoItsStatements(t *testing.T) {
	body := "-- outside a transaction\r\n--\r\n-- why; and how\r\ndrop index concurrently if exists one;  \r\n" +
		"create index concurrently one\n    on messages using gin (f(body))\n    where deleted_at is null;\n\n  -- a note; between two\nanalyze messages;\n"
	want := []string{
		"drop index concurrently if exists one",
		"create index concurrently one\n    on messages using gin (f(body))\n    where deleted_at is null",
		"analyze messages",
	}
	if got := Statements(body); !reflect.DeepEqual(got, want) {
		t.Errorf("%q", got)
	}
	if got := Statements("-- only words\n\n"); len(got) != 0 {
		t.Errorf("%q", got)
	}
	// the last statement may end the file without a line break
	if got := Statements("select 1;\nselect 2;"); !reflect.DeepEqual(got, []string{"select 1", "select 2"}) {
		t.Errorf("%q", got)
	}
}

// What is embedded is what runs: every migration that asks to run outside a
// transaction says so on its first line, where the runner looks, begins by
// taking away what a failed run may have left, and holds nothing a
// transaction would be needed to undo half of.
func TestTheMigrationsThatRunOutsideATransactionCanRunTwice(t *testing.T) {
	entries, err := migrations.ReadDir("migrations")
	if err != nil {
		t.Fatal(err)
	}
	found := 0
	for _, entry := range entries {
		raw, err := migrations.ReadFile("migrations/" + entry.Name())
		if err != nil {
			t.Fatal(err)
		}
		body := string(raw)
		if !strings.HasPrefix(body, outside) {
			// comments aside, which may speak of it
			if strings.Contains(strings.ToLower(strings.Join(Statements(body), "\n")), " concurrently ") {
				t.Errorf("%s builds concurrently inside a transaction, which postgres refuses", entry.Name())
			}
			continue
		}
		found++
		statements := Statements(body)
		if len(statements) == 0 || !strings.HasPrefix(statements[0], "drop index concurrently if exists ") {
			t.Errorf("%s does not begin by dropping what a failed run left: %q", entry.Name(), statements)
		}
		for _, statement := range statements {
			if strings.Contains(statement, "$$") || strings.Contains(statement, ";") {
				t.Errorf("%s holds a statement the cutter would cut wrong: %q", entry.Name(), statement)
			}
		}
	}
	if found == 0 {
		t.Error("no migration runs outside a transaction: 0027 should")
	}
}
