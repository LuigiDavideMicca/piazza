package api

import (
	"context"
	"time"

	"github.com/LuigiDavideMicca/borgo"
	"github.com/LuigiDavideMicca/borgo/cron"

	"piazza/db"
)

// What piazza does on the clock rather than because somebody asked: borgo's
// schedule (borgo.Cron), started once the port is bound and stopped with the
// server, each job's runs counted on /metrics. It replaces the goroutines
// that slept between sweeps.
//
// The work on the database is run by one piazza at a time however many
// share it: the borgo_cron table (migration 0102) is where they agree who
// takes each time, so a reminder rings once and a digest is written once.
// What each process keeps in its own memory - the settings it read - is
// read again in every process, with no store.
//
// BORGO_CRON=0 keeps a process out of the schedule: it serves, and runs
// none of it. One process of an instance has to run it.
func StartSchedule() {
	shared := cron.NewStore(db.DB, cron.Postgres)

	// what is past keeping: at start, beside the boot, as it always was -
	// an upgraded server counts its statistics then, and a server that was
	// down for hours sweeps what they left - and then at every hour
	go sweepAll(context.Background())
	hourly := borgo.Cron("@hourly", "piazza.sweeps", func(ctx context.Context) error {
		sweepAll(ctx)
		return nil
	})
	hourly.Store = shared

	// every quarter of a minute: scheduled messages that are due, guests
	// whose last day has passed, reminders, and the morning's digests. A
	// tick that comes while the last is still going is skipped, as the loop
	// that slept between them never ran two at once
	clock := borgo.Cron("@every "+laterTick.String(), "piazza.clock", func(ctx context.Context) error {
		sendDue(ctx)
		sweepGuests(ctx)
		ringDue(ctx)
		sendDigests(ctx)
		return nil
	})
	clock.Store = shared

	// a browser whose time is over is signed out of its open sockets too
	// (api/policy.go): often enough that a socket outlives its session by
	// little
	sessions := borgo.Cron("@every "+sweepEvery().Truncate(time.Second).String(), "piazza.sessions", func(ctx context.Context) error {
		sweepSessions(ctx)
		sweepUnvouched(ctx)
		return nil
	})
	sessions.Store = shared

	// what the admin page decided, read again every minute in every
	// process: a second piazza on the same database hears of a change
	// within that minute, as does a row set by hand (api/settings.go)
	borgo.Cron("@every 1m", "piazza.settings", func(ctx context.Context) error {
		return loadSettings(ctx)
	})

	// DEMO=on: the demo made at the start and again every night, and its
	// visitors let go when nobody uses them (api/demo.go)
	demoSchedule(shared)
}

func sweepAll(ctx context.Context) {
	sweepUploads(ctx)
	sweepEmailTokens(ctx)
	sweepSAML(ctx)
	sweepLogoutsSeen(ctx)
	sweepOld(ctx)
	sweepSecurityLog(ctx)
	sweepTransfers(ctx)
	sweepDrafts(ctx)
	sweepTokens(ctx)
	sweepReports(ctx)
	sweepMessageKeys(ctx)
	forgetLost(ctx)
	rollUpStats(ctx)
}
