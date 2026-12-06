package main

import (
	"context"
	"log"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/api"
	"piazza/db"
)

func main() {
	// the schema is applied before the port is open: a server that answers
	// requests against a half-migrated database is worse than one that
	// refused to start
	if err := db.Open(); err != nil {
		log.Fatalf("piazza: %v", err)
	}
	api.StartSweeper()
	api.StartClock()
	api.StartVoice()
	// /healthz says the processes are up; /readyz says piazza can do its
	// work, and that is a database that answers
	borgo.Ready("postgres", func(ctx context.Context) error { return db.DB.PingContext(ctx) })
	borgo.Serve()
}
