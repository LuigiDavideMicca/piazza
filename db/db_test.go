package db

import (
	"strings"
	"testing"

	"github.com/LuigiDavideMicca/borgo/migrate"
)

// Every file of db/migrations is one borgo's runner takes: named for its
// place, no two of one number, none that begins or ends a transaction of
// its own, none that builds an index concurrently beside statements that
// need a transaction. Refused here, not at the boot of a server.
func TestEveryMigrationIsOneTheRunnerTakes(t *testing.T) {
	names, err := migrate.Names(Migrations(), migrate.Postgres)
	if err != nil {
		t.Fatal(err)
	}
	if len(names) < 50 || names[0] != "0001_init.sql" {
		t.Errorf("the migrations are not where the runner looks: %q", names)
	}
}

// What runs outside a transaction is not rolled back when it stops half
// way, and runs again from its first statement at the next boot: every
// such file begins by taking away what a failed run may have left.
func TestTheMigrationsThatRunOutsideATransactionCanRunTwice(t *testing.T) {
	names, err := migrate.Names(Migrations(), migrate.Postgres)
	if err != nil {
		t.Fatal(err)
	}
	found := 0
	for _, name := range names {
		raw, err := migrations.ReadFile("migrations/" + name)
		if err != nil {
			t.Fatal(err)
		}
		body := string(raw)
		if !strings.HasPrefix(body, migrate.Outside) {
			continue
		}
		found++
		parts := statements(body)
		if len(parts) == 0 || !strings.HasPrefix(parts[0], "drop index concurrently if exists ") {
			t.Errorf("%s does not begin by dropping what a failed run left: %q", name, parts)
		}
	}
	if found == 0 {
		t.Error("no migration runs outside a transaction: 0027 should")
	}
}

// statements cuts a migration at the semicolons that end its lines, and
// leaves the comment lines out: enough for the plain statements a file
// that runs outside a transaction holds, for a test that applies the files
// by hand in a schema of its own (threads_test.go)
func statements(body string) []string {
	var kept []string
	for _, line := range strings.Split(body, "\n") {
		if !strings.HasPrefix(strings.TrimSpace(line), "--") {
			kept = append(kept, strings.TrimRight(line, " \t\r"))
		}
	}
	var out []string
	for _, statement := range strings.Split(strings.Join(kept, "\n")+"\n", ";\n") {
		if statement = strings.TrimSpace(statement); statement != "" {
			out = append(out, statement)
		}
	}
	return out
}
