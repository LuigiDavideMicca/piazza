package main

import (
	"context"
	"log"
	"os"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/api"
	"piazza/db"
	"piazza/sealed"
)

func main() {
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
	api.StartSweeper()
	api.StartClock()
	// a browser whose time is over is signed out of its open sockets too
	api.StartSessionSweeper()
	api.StartVoice()
	// /healthz says the processes are up; /readyz says piazza can do its
	// work, and that is a database that answers
	borgo.Ready("postgres", func(ctx context.Context) error { return db.DB.PingContext(ctx) })
	borgo.Serve()
}
