package jobs

import (
	"context"
	"database/sql"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

// Count is how many jobs of a kind are in a state.
type Count struct {
	Kind  string `json:"kind"`
	State string `json:"state"`
	N     int    `json:"n"`
}

// Counts is every kind and state there is a job in.
func Counts(ctx context.Context, db *sql.DB) ([]Count, error) {
	rows, err := db.QueryContext(ctx, `select kind, state, count(*) from jobs group by kind, state order by kind, state`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Count{}
	for rows.Next() {
		var c Count
		if err := rows.Scan(&c.Kind, &c.State, &c.N); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// Dead is a job that will not be tried again unless somebody says so.
type Dead struct {
	ID        int64     `json:"id"`
	Kind      string    `json:"kind"`
	Key       string    `json:"key"`
	Attempts  int       `json:"attempts"`
	LastError string    `json:"lastError"`
	CreatedAt time.Time `json:"createdAt"`
	DiedAt    time.Time `json:"diedAt"`
}

// DeadJobs is the dead jobs, the latest first. What they carry is not read.
func DeadJobs(ctx context.Context, db *sql.DB, limit int) ([]Dead, error) {
	rows, err := db.QueryContext(ctx,
		`select id, kind, key, attempts, last_error, created_at, coalesce(finished_at, updated_at)
		   from jobs where state = 'dead' order by finished_at desc nulls last, id desc limit $1`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Dead{}
	for rows.Next() {
		var d Dead
		if err := rows.Scan(&d.ID, &d.Kind, &d.Key, &d.Attempts, &d.LastError, &d.CreatedAt, &d.DiedAt); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

// Retry gives a dead job all its attempts again, from now. False when
// there is no dead job by that number.
func Retry(ctx context.Context, db *sql.DB, id int64) (bool, error) {
	res, err := db.ExecContext(ctx,
		`update jobs set state = 'ready', attempts = 0, run_at = now(), finished_at = null, updated_at = now()
		  where id = $1 and state = 'dead'`, id)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n == 1, nil
}

// Discard removes a dead job. False when there is no dead job by that number.
func Discard(ctx context.Context, db *sql.DB, id int64) (bool, error) {
	res, err := db.ExecContext(ctx, `delete from jobs where id = $1 and state = 'dead'`, id)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n == 1, nil
}

var (
	// an address with a scheme: what follows its host may be a token, as in
	// a webhook's path or a push service's endpoint
	urlRe = regexp.MustCompile(`(?i)\b([a-z][a-z0-9+.\-]*)://([^\s/?#"'<>@]*@)?([^\s/?#"'<>]+)([^\s"'<>]*)`)
	// a mailbox: its domain is enough to tell which relay refused it
	mailRe = regexp.MustCompile(`[A-Za-z0-9._%+\-]+@([A-Za-z0-9.\-]+\.[A-Za-z]{2,})`)
	// a long run of letters and digits is a key, a token or a hash
	tokenRe = regexp.MustCompile(`[A-Za-z0-9_\-+/=]{24,}`)
)

// Scrub is what may be kept and shown of an error: addresses cut to their
// host, mailboxes to their domain, anything that looks like a token taken
// out, and five hundred characters at most.
func Scrub(s string) string {
	s = urlRe.ReplaceAllStringFunc(s, func(m string) string {
		p := urlRe.FindStringSubmatch(m)
		out := strings.ToLower(p[1]) + "://" + p[3]
		if p[4] != "" && p[4] != "/" {
			out += "/…"
		}
		return out
	})
	s = mailRe.ReplaceAllString(s, "…@$1")
	s = tokenRe.ReplaceAllString(s, "…")
	s = strings.Join(strings.Fields(s), " ")
	if utf8.RuneCountInString(s) > 500 {
		s = string([]rune(s)[:500]) + "…"
	}
	return s
}
