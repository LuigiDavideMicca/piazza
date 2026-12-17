package api

import (
	"context"
	"github.com/LuigiDavideMicca/borgo"
	"net/http"
	"strconv"
	"time"

	"piazza/db"
)

// Guessing at the second step. Six codes in five minutes per account
// (api/security.go) left about 1,700 guesses a day to whoever has the
// password: a few in a thousand of finding the six digits in a day. Past
// that, the wrong codes are counted in a row on the account: after every
// ten, no code is taken for a while - a quarter of an hour, doubling with
// each ten up to a day - and the account is told by mail, once a day. A
// right code starts the count again; so does a new password set by mail,
// which is the owner's way past a wait somebody else caused (attack round
// A16). The codes for a lost phone are codes like the others here.

const (
	codesInARow   = 10
	codesFirstSit = 15 * time.Minute
	codesLongest  = 24 * time.Hour
)

const codesHeld = "too many wrong codes in a row: this account takes none for a while, and its owner has been told"

// codesWait is how long until the account takes a code again: 0 for now
func codesWait(ctx context.Context, userID int64) time.Duration {
	var seconds float64
	if err := db.DB.QueryRowContext(ctx,
		`select coalesce(extract(epoch from code_locked_until - now()), 0) from users where id = $1`, userID).Scan(&seconds); err != nil {
		return 0
	}
	return time.Duration(seconds * float64(time.Second))
}

// codesHeldBack answers 429 for an account that takes no code yet, and
// returns true having answered
func codesHeldBack(w http.ResponseWriter, r *http.Request, userID int64, door string) bool {
	wait := codesWait(r.Context(), userID)
	if wait <= 0 {
		return false
	}
	audit(r, Event{Kind: "signin.second-step", Failed: true, Reason: "codes held", Nobody: true, Subject: userID, Target: door})
	w.Header().Set("Retry-After", strconv.Itoa(int(wait/time.Second)+1))
	fail(w, http.StatusTooManyRequests, codesHeld)
	return true
}

// codeMissed counts a wrong code against the account, and at every tenth in
// a row holds codes back and writes to its owner
func codeMissed(r *http.Request, userID int64) {
	ctx := context.WithoutCancel(r.Context())
	var misses int
	var held bool
	if err := db.DB.QueryRowContext(ctx,
		`update users set code_misses = code_misses + 1,
		        code_locked_until = case when (code_misses + 1) % $2 = 0
		            then now() + least($3::interval * power(2, (code_misses + 1) / $2 - 1), $4::interval)
		            else code_locked_until end
		  where id = $1
		  returning code_misses, code_misses % $2 = 0`,
		userID, codesInARow, codesFirstSit.String(), codesLongest.String()).Scan(&misses, &held); err != nil {
		borgo.LogContext(ctx).Error("codes: a wrong code was not counted", "err", err)
		return
	}
	if !held {
		return
	}
	audit(r, Event{Kind: "signin.second-step", Failed: true, Reason: "codes held after " + strconv.Itoa(misses) + " wrong in a row", Nobody: true, Subject: userID})
	if !mailEnabled() {
		return
	}
	var email, name string
	if err := db.DB.QueryRowContext(ctx, `select email, display_name from users where id = $1`, userID).Scan(&email, &name); err != nil {
		return
	}
	l := codesLetter(tongueOfUser(ctx, userID), name, link("/forgot"))
	// one letter a day, however many tens
	if err := sendMail(ctx, db.DB, "codes:"+itoa(userID)+":"+time.Now().UTC().Format("2006-01-02"), email, l.Subject, l.Body); err != nil {
		borgo.LogContext(ctx).Error("codes: the letter was not written", "err", err)
		return
	}
	wakeWork()
}

// codeRight starts the count again
func codeRight(ctx context.Context, userID int64) {
	if _, err := db.DB.ExecContext(ctx,
		`update users set code_misses = 0, code_locked_until = null where id = $1 and (code_misses > 0 or code_locked_until is not null)`, userID); err != nil {
		borgo.LogContext(ctx).Error("codes", "err", err)
	}
}
