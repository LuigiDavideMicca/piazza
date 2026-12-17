package api

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"net/http"
	"sync"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/env"
	"piazza/lang"
)

// What one account may put on this server's disk, and what the disk keeps
// free whoever asks. A quota per workspace (MAX_STORAGE_MB) says nothing to
// a person who opens another workspace, or who uploads files and never
// sends them: one account kept 1.1 GB in 72 seconds (I3 of the attack
// round), and a full volume stops the database beside it.

// diskFree is how much the disk under dir has free for this process, and
// whether that could be read: a system that cannot say is not refused
var diskFree = freeBytes

// the floor's last refusal written to the log: once in ten minutes is enough
var floorLogged struct {
	sync.Mutex
	at time.Time
}

// diskShort says whether the disk under UPLOAD_DIR - the uploads, the
// archives being received and written, and in the shipped compose the same
// machine's disk as the database - has less free than DISK_FREE_MIN_MB, and
// answers 507 when it has. need is what is about to be written
func diskShort(w http.ResponseWriter, need int64) bool {
	floor := megabytes(env.Must().DISK_FREE_MIN_MB)
	if floor <= 0 {
		return false
	}
	free, ok := diskFree(env.Must().UPLOAD_DIR)
	if !ok || free-need >= floor {
		return false
	}
	floorLogged.Lock()
	if time.Since(floorLogged.at) > 10*time.Minute {
		floorLogged.at = time.Now()
		log.Printf("disk: %d MB free under UPLOAD_DIR, less than DISK_FREE_MIN_MB (%d): files are refused until some room is made", free>>20, floor>>20)
	}
	floorLogged.Unlock()
	fail(w, http.StatusInsufficientStorage, "this server is short of disk space: no file is taken until some is freed")
	return true
}

// spendUploadDay counts bytes against what the account may upload today,
// in one statement: two uploads sent together cannot both take the last of
// it. Past it, the answer is 403 and nothing is counted. A day is the
// database's calendar day
func spendUploadDay(w http.ResponseWriter, r *http.Request, userID, bytes int64) bool {
	most := live().maxUploadDayBytes
	if most <= 0 {
		return true
	}
	var after int64
	err := db.DB.QueryRowContext(r.Context(),
		`insert into upload_days as d (user_id, day, bytes)
		 select $1::bigint, current_date, $2::bigint where $2::bigint <= $3::bigint
		 on conflict (user_id, day) do update set bytes = d.bytes + excluded.bytes
		  where d.bytes + excluded.bytes <= $3::bigint
		 returning bytes`, userID, bytes, most).Scan(&after)
	if err == nil {
		return true
	}
	if !errors.Is(err, sql.ErrNoRows) {
		borgo.Log(r).Error("upload budget", "err", err)
		fail(w, http.StatusInternalServerError, "could not store the upload")
		return false
	}
	failField(w, http.StatusForbidden, "file", uploadDayWords())
	return false
}

// refundUploadDay gives back what an upload counted and did not keep
func refundUploadDay(ctx context.Context, userID, bytes int64) {
	if live().maxUploadDayBytes <= 0 {
		return
	}
	db.DB.ExecContext(context.WithoutCancel(ctx),
		`update upload_days set bytes = greatest(bytes - $2, 0) where user_id = $1 and day = current_date`, userID, bytes)
}

func uploadDayWords() string {
	return lang.Say("you have uploaded the {n} MB of files one person may upload here in a day: try again tomorrow", "n", live().maxUploadDayBytes>>20)
}

// the days before yesterday are no longer counted against anybody
func sweepUploadDays(ctx context.Context) {
	if _, err := db.DB.ExecContext(ctx, `delete from upload_days where day < current_date - 1`); err != nil {
		borgo.LogContext(ctx).Error("sweep upload days", "err", err)
	}
}
