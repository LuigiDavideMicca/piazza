package main

import (
	"context"
	"log"
	"os"
	"os/signal"
	"syscall"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/api"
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
