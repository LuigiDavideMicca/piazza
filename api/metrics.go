package api

import (
	"context"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"
	"github.com/LuigiDavideMicca/borgo/jobs"
)

// piazza's own numbers on /metrics, beside borgo's (BORGO_METRICS=1, and
// BORGO_METRICS_TOKEN where a proxy stands in front: docs/self-hosting.md).
// borgo gives an app counters and nothing else yet, so each number here is
// one that only goes up, and what is wanted of it is its rate: messages a
// second is rate(piazza_messages_total[1m]), the time a message waits to
// reach the sockets is the rate of the microseconds over the rate of the
// deliveries, and a job kind's backlog shows as enqueued running ahead of
// runs. A gauge - sockets on a room, jobs waiting now - waits for borgo to
// have one (FRICTION.md).
var (
	messagesSaid = borgo.NewCounter("piazza_messages_total",
		"messages stored, in rooms and in threads")
	roomDeliveries = borgo.NewCounter("piazza_room_deliveries_total",
		"messages of a room handed to the sockets that hold it")
	roomDeliveryMicros = borgo.NewCounter("piazza_room_delivery_microseconds_total",
		"time from a message being stored to its being handed to the room's sockets, summed: divide its rate by the deliveries' rate")
	roomBatched = borgo.NewCounter("piazza_room_messages_batched_total",
		"messages of a busy room that went to its sockets together with others, in one frame")
)

// the counters of each kind of job, made when the queue is: enqueued,
// runs, runs that failed, and the time runs took. An import's or an
// export's duration is the time its run took
type jobCounters struct {
	enqueued, runs, failed, millis *borgo.Counter
}

var jobStats = map[string]jobCounters{}

func jobMetricName(kind string) string {
	return strings.NewReplacer("-", "_", ".", "_").Replace(kind)
}

// countJobs makes the counters of a kind and wraps its run with them. Called
// once per kind, by queue(), before the queue is shared
func countJobs(k jobs.Kind) jobs.Kind {
	name := "piazza_job_" + jobMetricName(k.Name)
	c := jobCounters{
		enqueued: borgo.NewCounter(name+"_enqueued_total", "jobs of kind "+k.Name+" written to the queue by this process"),
		runs:     borgo.NewCounter(name+"_runs_total", "runs of jobs of kind "+k.Name),
		failed:   borgo.NewCounter(name+"_failed_total", "runs of jobs of kind "+k.Name+" that failed"),
		millis:   borgo.NewCounter(name+"_run_milliseconds_total", "time runs of jobs of kind "+k.Name+" took, summed"),
	}
	jobStats[k.Name] = c
	run := k.Run
	k.Run = func(ctx context.Context, j jobs.Job) error {
		began := time.Now()
		err := run(ctx, j)
		c.runs.Inc()
		c.millis.Add(time.Since(began).Milliseconds())
		if err != nil {
			c.failed.Inc()
		}
		return err
	}
	return k
}
