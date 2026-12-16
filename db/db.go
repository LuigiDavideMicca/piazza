// The database layer borgo does not have an opinion about: database/sql,
// the pool, and the migrations, which borgo's package migrate applies.
package db

import (
	"context"
	"database/sql"
	"embed"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"time"

	"github.com/LuigiDavideMicca/borgo/migrate"
	_ "github.com/jackc/pgx/v5/stdlib"

	"piazza/env"
)

//go:embed all:migrations
var migrations embed.FS

var DB *sql.DB

// the advisory lock piazza's own runner took before 0.8, kept: an old build
// and a new one started together during an upgrade still take turns
const migrationLock = 7142086

// Migrations is the files of db/migrations, as the runner reads them
func Migrations() fs.FS {
	dir, err := fs.Sub(migrations, "migrations")
	if err != nil {
		panic(err)
	}
	return dir
}

// Open connects to the database DATABASE_URL names and says, with Ping,
// whether it answers: sql.Open is lazy, and without the ping the first
// failure would surface inside a request handler instead of at boot, which
// is the wrong place for it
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
	if err := pool.Ping(); err != nil {
		return fmt.Errorf("connect to the database: %w", err)
	}
	DB = pool
	return nil
}

// runner is borgo's migrate on piazza's files and piazza's table: the
// schema_migrations an earlier piazza kept is read as it is, and the first
// run adds the checksum of each file it records, so that from then on a
// migration changed after it ran is refused by name
func runner() *migrate.Migrator {
	m := migrate.New(DB, Migrations(), migrate.Postgres)
	m.Lock = migrationLock
	m.Logf = func(format string, args ...any) { log.Printf("piazza: "+format, args...) }
	return m
}

// Migrate applies what the database has not seen, before the port is open:
// a server that answers requests against a half-migrated database is worse
// than one that refused to start. A database a newer piazza migrated is
// refused by name, and so is one whose history a file of this build no
// longer matches: either is a database this binary was not written for
func Migrate(ctx context.Context) error {
	_, err := runner().Up(ctx)
	if errors.Is(err, migrate.ErrAhead) {
		return fmt.Errorf("%w: run that version, or restore the backup taken before the upgrade", err)
	}
	return err
}

// Command is `piazza migrate status` and `piazza migrate up [--dry-run]`:
// what is applied and what is not, from the binary itself, in a container
// where there is no Go. It returns the exit code
func Command(ctx context.Context, args []string, out io.Writer) int {
	return runner().Command(ctx, args, out)
}
