package main

import (
	"context"
	"log"
	"os"
	"os/signal"
	"syscall"
	"time"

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
	// the schema is applied before the port is open: a server that answers
	// requests against a half-migrated database is worse than one that
	// refused to start
	if err := db.Open(); err != nil {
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
	api.StartSweeper()
	api.StartClock()
	// a browser whose time is over is signed out of its open sockets too
	api.StartSessionSweeper()
	api.StartVoice()
	// letters, pushes, webhooks and link cards: what an earlier run left
	// undone is taken up first
	api.StartWork()
	// /healthz says the processes are up; /readyz says piazza can do its
	// work, and that is a database that answers
	borgo.Ready("postgres", func(ctx context.Context) error { return db.DB.PingContext(ctx) })
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	err = borgo.ServeContext(ctx)
	// a second signal from here on is the default one: it ends a stop that
	// takes too long
	stop()
	// the requests are answered: what they left to do is given ten seconds
	// to finish, and what has not is put back for the next start
	grace, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	api.StopWork(grace)
	cancel()
	if err != nil {
		log.Fatal(err)
	}
}
