// The database layer borgo does not have an opinion about. Nothing here is
// framework-specific: database/sql plus a migration runner, because an app
// with users needs a schema before it needs anything else.
package db

import (
	"database/sql"
	"embed"
	"errors"
	"fmt"
	"os"
	"sort"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
)

//go:embed migrations/*.sql
var migrations embed.FS

var DB *sql.DB

func Open() error {
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		return errors.New("DATABASE_URL is not set (postgres://user:pass@host:5432/piazza?sslmode=disable)")
	}
	pool, err := sql.Open("pgx", dsn)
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
	entries, err := migrations.ReadDir("migrations")
	if err != nil {
		return err
	}
	names := make([]string, 0, len(entries))
	for _, e := range entries {
		names = append(names, e.Name())
	}
	sort.Strings(names)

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
