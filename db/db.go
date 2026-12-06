// The database layer borgo does not have an opinion about. Nothing here is
// framework-specific: database/sql plus a migration runner, because an app
// with users needs a schema before it needs anything else.
package db

import (
	"context"
	"database/sql"
	"embed"
	"fmt"
	"sort"
	"strings"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"

	"piazza/env"
)

//go:embed migrations/*.sql
var migrations embed.FS

var DB *sql.DB

// any number, as long as every piazza on this database uses the same one
const migrationLock = 7142086

func Open() error {
	// env.Must refuses a missing or malformed DATABASE_URL by name, as the
	// render service does
	pool, err := sql.Open("pgx", env.Must().DATABASE_URL)
	if err != nil {
		return fmt.Errorf("open database: %w", err)
	}
	pool.SetMaxOpenConns(25)
	pool.SetMaxIdleConns(25)
	pool.SetConnMaxLifetime(time.Hour)
	// sql.Open is lazy: without this the first failure surfaces inside a
	// request handler instead of at boot, which is the wrong place for it
	if err := pool.Ping(); err != nil {
		return fmt.Errorf("connect to the database: %w", err)
	}
	DB = pool
	return migrate()
}

func migrate() error {
	if _, err := DB.Exec(`create table if not exists schema_migrations (
		version text primary key,
		applied_at timestamptz not null default now()
	)`); err != nil {
		return fmt.Errorf("create schema_migrations: %w", err)
	}
	// one at a time: two containers started together would both find a
	// migration unapplied and both run it. A session lock, on a connection of
	// its own, let go when the migrations are done or the process dies
	conn, err := DB.Conn(context.Background())
	if err != nil {
		return err
	}
	defer conn.Close()
	if _, err := conn.ExecContext(context.Background(), "select pg_advisory_lock($1)", migrationLock); err != nil {
		return fmt.Errorf("lock the migrations: %w", err)
	}
	defer conn.ExecContext(context.Background(), "select pg_advisory_unlock($1)", migrationLock)

	entries, err := migrations.ReadDir("migrations")
	if err != nil {
		return err
	}
	names := make([]string, 0, len(entries))
	known := map[string]bool{}
	for _, e := range entries {
		names = append(names, e.Name())
		known[e.Name()] = true
	}
	sort.Strings(names)

	// a database a newer piazza has migrated is not this one's to run on: its
	// tables have columns this binary does not write and rules it does not
	// keep. Refused by name, instead of found out one broken request at a time
	applied, err := DB.Query("select version from schema_migrations order by version")
	if err != nil {
		return fmt.Errorf("read schema_migrations: %w", err)
	}
	var ahead []string
	for applied.Next() {
		var version string
		if err := applied.Scan(&version); err != nil {
			applied.Close()
			return fmt.Errorf("read schema_migrations: %w", err)
		}
		if !known[version] {
			ahead = append(ahead, version)
		}
	}
	applied.Close()
	if err := applied.Err(); err != nil {
		return fmt.Errorf("read schema_migrations: %w", err)
	}
	if len(ahead) > 0 {
		return fmt.Errorf("this database was migrated by a newer piazza (%s): run that version, or restore the backup taken before the upgrade", strings.Join(ahead, ", "))
	}

	for _, name := range names {
		var applied bool
		if err := DB.QueryRow("select exists(select 1 from schema_migrations where version = $1)", name).Scan(&applied); err != nil {
			return fmt.Errorf("read schema_migrations: %w", err)
		}
		if applied {
			continue
		}
		body, err := migrations.ReadFile("migrations/" + name)
		if err != nil {
			return err
		}
		if strings.HasPrefix(string(body), outside) {
			if err := migrateOutside(name, string(body)); err != nil {
				return err
			}
			fmt.Printf("  migrated %s\n", name)
			continue
		}
		// one transaction per migration: a half-applied schema is worse than
		// a refused boot, and postgres can roll back DDL
		tx, err := DB.Begin()
		if err != nil {
			return err
		}
		if _, err := tx.Exec(string(body)); err != nil {
			tx.Rollback()
			return fmt.Errorf("migration %s: %w", name, err)
		}
		if _, err := tx.Exec("insert into schema_migrations (version) values ($1)", name); err != nil {
			tx.Rollback()
			return fmt.Errorf("record migration %s: %w", name, err)
		}
		if err := tx.Commit(); err != nil {
			return fmt.Errorf("commit migration %s: %w", name, err)
		}
		fmt.Printf("  migrated %s\n", name)
	}
	return nil
}

// outside is the first line of a migration that cannot run in a transaction:
// an index built concurrently, which is the only way to build one on a table
// people are writing to without making them wait for it.
const outside = "-- outside a transaction"

// migrateOutside runs such a migration a statement at a time, each one
// committed as it ends. Nothing rolls it back: if it stops halfway it is not
// recorded, and runs again from its first statement at the next boot. The
// file has to be written to survive that, and begins by dropping what a
// failed run may have left.
func migrateOutside(name, body string) error {
	for _, statement := range Statements(body) {
		if _, err := DB.Exec(statement); err != nil {
			return fmt.Errorf("migration %s: %w", name, err)
		}
	}
	if _, err := DB.Exec("insert into schema_migrations (version) values ($1)", name); err != nil {
		return fmt.Errorf("record migration %s: %w", name, err)
	}
	return nil
}

// Statements cuts a migration at the semicolons that end its lines, and
// leaves the comment lines out. Enough for the plain statements such a file
// holds; a function body, with semicolons of its own, belongs in a migration
// that runs in a transaction.
func Statements(body string) []string {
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
