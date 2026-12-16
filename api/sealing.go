package api

import (
	"context"
	"log"
	"net/url"
	"strconv"
	"time"

	"piazza/db"
	"piazza/sealed"
)

// What the database holds that piazza must read back, and so cannot keep
// as a hash: it is kept sealed (package sealed), each value for its own
// column and row. A name here is what a value is sealed for, and what a
// log line calls it when it does not open. They are part of what is
// stored: changing one strands every value sealed under it.
const (
	sealTOTP     = "users.totp_secret"
	sealHook     = "outgoing_hooks.secret"
	sealInstance = "instance_secrets.value"
	sealPushKey  = "push_subscriptions.p256dh"
	sealPushAuth = "push_subscriptions.auth"
	// what a job carries: a letter with its link, a push with its words
	sealJob = "jobs.payload"
)

func sealFor(kind string, row int64) string {
	return sealed.Purpose(kind, strconv.FormatInt(row, 10))
}

// one column of one table, as sealed.SealStored reads and writes it. The
// names are constants of this file, never anything a request said
type sealedColumn struct {
	kind, table, key, column string
}

var sealedColumns = []sealedColumn{
	{sealTOTP, "users", "id", "totp_secret"},
	{sealHook, "outgoing_hooks", "id", "secret"},
	{sealInstance, "instance_secrets", "name", "value"},
	{sealPushKey, "push_subscriptions", "endpoint", "p256dh"},
	{sealPushAuth, "push_subscriptions", "endpoint", "auth"},
	{sealJob, "borgo_jobs", "key", "payload"},
}

func (c sealedColumn) Pending(ctx context.Context, marker, after string, limit int) ([]sealed.Entry, error) {
	// in the order of the key as text, byte by byte: any order does, as long
	// as it is the same one every time
	rows, err := db.DB.QueryContext(ctx,
		`select `+c.key+`::text, `+c.column+` from `+c.table+`
		  where `+c.column+` is not null and `+c.column+` <> '' and not starts_with(`+c.column+`, $1)
		    and `+c.key+`::text collate "C" > $2
		  order by `+c.key+`::text collate "C" limit $3`, marker, after, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []sealed.Entry
	for rows.Next() {
		var e sealed.Entry
		if err := rows.Scan(&e.ID, &e.Value); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

func (c sealedColumn) Replace(ctx context.Context, changes []sealed.Change) error {
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, ch := range changes {
		// only where the row still holds what was read: a secret set anew in
		// the meantime is not written over with the one before it
		if _, err := tx.ExecContext(ctx,
			`update `+c.table+` set `+c.column+` = $1 where `+c.key+`::text = $2 and `+c.column+` = $3`, ch.New, ch.ID, ch.Old); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// SealStored is run once the schema is in place and before the port is
// open: what an earlier piazza wrote plain is sealed, and what a previous
// key sealed is sealed again with the current one, so that a key in
// DATA_KEY_PREVIOUS can be taken away after one start. It runs at every
// boot and finds nothing to do at most of them. Nothing here stops the
// boot: a column that could not be finished is finished by a later start,
// and its values open meanwhile as they did.
func SealStored() {
	ring := sealed.Ring()
	if ring == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()
	for _, c := range sealedColumns {
		report, err := ring.SealStored(ctx, c.kind, c, 200, func(id string, err error) {
			log.Printf("piazza: %s of row %s cannot be opened and is left as it is: %v", c.kind, rowName(c, id), err)
		})
		if report.Sealed > 0 || report.Rekeyed > 0 {
			log.Printf("piazza: %s: %d sealed that were plain, %d sealed again with the current key", c.kind, report.Sealed, report.Rekeyed)
		}
		if err != nil {
			log.Printf("piazza: %s: sealing what is stored was not finished, and is taken up at the next start: %v", c.kind, err)
		}
	}
}

// what a log line calls a row. The address a browser is pushed at is
// itself something to keep: it is named by its host, which says which push
// service and no more
func rowName(c sealedColumn, id string) string {
	if c.key == "endpoint" {
		return endpointName(id)
	}
	return id
}

func endpointName(endpoint string) string {
	if at, err := url.Parse(endpoint); err == nil && at.Host != "" {
		return "at " + at.Host
	}
	return "(an endpoint)"
}

// openOr opens what a row holds of a kind, or says in the log which one
// did not open - its kind and its row, never the value - and reports
// false: the caller goes without it. name is what the log calls the row.
func openOr(kind, row, name, stored string) (string, bool) {
	plain, err := sealed.Open(sealed.Purpose(kind, row), stored)
	if err != nil {
		log.Printf("piazza: %s of row %s cannot be opened: %v", kind, name, err)
		return "", false
	}
	return plain, true
}
