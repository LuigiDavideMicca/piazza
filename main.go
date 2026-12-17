package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/api"
	"piazza/backup"
	"piazza/db"
	"piazza/lang"
	"piazza/sealed"
)

func main() {
	// `piazza move-files`: the files of UPLOAD_DIR into the bucket STORAGE=s3
	// names, before the app is started on it. docs/self-hosting.md
	if len(os.Args) > 1 && os.Args[1] == "move-files" {
		if err := api.MoveFiles(os.Stdout); err != nil {
			log.Fatalf("piazza: move-files: %v", err)
		}
		return
	}
	// `piazza backup-key`, `backup-seal`, `backup-open`: a backup sealed
	// before it leaves the machine, as deploy/backup.sh and restore.sh ask
	if len(os.Args) > 1 && strings.HasPrefix(os.Args[1], "backup-") {
		os.Exit(backupCommand(os.Args[1], os.Args[2:]))
	}
	// the key the secrets in the database are sealed with, before anything
	// reads one. A DATA_KEY that is short or malformed refuses the start, as
	// a short SESSION_SECRET does: a weak key is a mistake, not an omission
	ring, note, err := sealed.Load(os.Getenv)
	if err != nil {
		log.Fatalf("piazza: %v", err)
	}
	if note != "" {
		log.Printf("piazza: %s", note)
	}
	sealed.Use(ring)
	// the files are sealed where they are kept with keys of the same ring
	api.UseFileKeys()
	if err := db.Open(); err != nil {
		log.Fatalf("piazza: %v", err)
	}
	// `piazza migrate status` and `piazza migrate up [--dry-run]`: what the
	// database has seen, and what this build would apply. borgo migrate
	// runs the same from a checkout
	if len(os.Args) > 1 && os.Args[1] == "migrate" {
		os.Exit(db.Command(context.Background(), os.Args[2:], os.Stdout))
	}
	// the schema is applied before the port is open
	if err := db.Migrate(context.Background()); err != nil {
		log.Fatalf("piazza: %v", err)
	}
	// `piazza unseal-files`: every file sealed where it is kept written back
	// as it came, the key moved to DATA_KEY_PREVIOUS first, so that it can
	// then go. docs/files-at-rest.md#going-back
	if len(os.Args) > 1 && os.Args[1] == "unseal-files" {
		if err := api.UnsealFiles(os.Stdout); err != nil {
			log.Fatalf("piazza: unseal-files: %v", err)
		}
		return
	}
	// what an earlier piazza stored plain is sealed, and what a previous key
	// sealed is sealed again with this one
	api.SealStored()
	// what an instance admin decided from the admin page stands before .env
	api.StartSettings()
	// the letters' languages are built into the binary by bun run build; a
	// binary built by go alone writes them in English, and says so
	if !lang.Built() {
		log.Printf("piazza: built without the language tables: letters and notifications are in English. Run bun scripts/locales.ts before go build")
	}
	// where the files are, and whether a bucket answers
	api.CheckStorage()
	// the sweeps and the clock, on borgo's schedule
	api.StartSchedule()
	api.StartVoice()
	// letters, pushes, webhooks and link cards: what an earlier run left
	// undone is taken up first
	api.StartWork()
	// /healthz says the processes are up; /readyz says piazza can do its
	// work, and that is a database that answers
	borgo.Ready("postgres", func(ctx context.Context) error { return db.DB.PingContext(ctx) })
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	// the queue and the schedule stop with the server: what is running is
	// given BORGO_SHUTDOWN_TIMEOUT to finish, as the requests are, and a job
	// that has not finished is put back for the next start
	if err := borgo.ServeContext(ctx); err != nil {
		log.Fatal(err)
	}
}

// backupCommand runs one of the backup commands, with the standard input
// and output as the backup: docs/self-hosting.md#backups
//
//	piazza backup-key              a new key: the file to keep away, and its public half on stderr
//	piazza backup-seal [--check]   seals stdin to BACKUP_RECIPIENTS, or with BACKUP_PASSPHRASE_FILE
//	piazza backup-open -i <file>   opens stdin with an identity file
//	piazza backup-open -p <file>   or with a passphrase file
//
// Exit 0 when it did, 1 when it failed, 3 when backup-seal has no way to
// seal set (--check asks only that).
func backupCommand(name string, args []string) int {
	fail := func(err error) int {
		fmt.Fprintf(os.Stderr, "piazza: %s: %v\n", name, err)
		return 1
	}
	switch name {
	case "backup-key":
		recipient, err := backup.NewKey(os.Stdout, time.Now())
		if err != nil {
			return fail(err)
		}
		fmt.Fprintf(os.Stderr, "piazza: the public half, for BACKUP_RECIPIENTS:\n%s\n", recipient)
		return 0
	case "backup-seal":
		flags := flag.NewFlagSet(name, flag.ContinueOnError)
		check := flags.Bool("check", false, "say whether a way to seal is set, and seal nothing")
		if err := flags.Parse(args); err != nil {
			return 1
		}
		c := backup.FromEnv(os.Getenv)
		way, err := c.Way()
		if errors.Is(err, backup.ErrNoWay) {
			fmt.Fprintf(os.Stderr, "piazza: %s: %v\n", name, err)
			return 3
		}
		if err != nil {
			return fail(err)
		}
		if *check {
			fmt.Fprintf(os.Stderr, "piazza: backups are sealed %s\n", way)
			return 0
		}
		if err := backup.Seal(os.Stdout, os.Stdin, c); err != nil {
			return fail(err)
		}
		return 0
	case "backup-open":
		flags := flag.NewFlagSet(name, flag.ContinueOnError)
		identity := flags.String("i", "", "a file of identities, as backup-key writes one")
		passphrase := flags.String("p", "", "a file whose first line is the passphrase")
		if err := flags.Parse(args); err != nil {
			return 1
		}
		if err := backup.Open(os.Stdout, os.Stdin, *identity, *passphrase); err != nil {
			return fail(err)
		}
		return 0
	}
	return fail(errors.New("backup-key, backup-seal or backup-open"))
}
