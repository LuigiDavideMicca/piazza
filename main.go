package main

import (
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
	borgo.Serve()
}
