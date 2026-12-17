package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"github.com/LuigiDavideMicca/borgo"
	"io"
	"log"
	"strconv"
	"time"

	"github.com/LuigiDavideMicca/borgo/jobs"

	"piazza/db"
	"piazza/sealed"
	"piazza/storage"
)

// Files at rest. With a DATA_KEY, every file piazza keeps - attachments,
// their small copies, faces, emoji, the files a legal hold keeps - is
// sealed where it is kept (storage.Sealed, sealed/files.go), and so are the
// words read out of files (filewords.go). What an instance kept before it
// had a DATA_KEY, and what a previous DATA_KEY sealed, is sealed again by
// the pass below: a job (kind "seal-files") that takes a few files at a
// time, one kind after another, while the app keeps working. A file is read
// whichever way it is kept, so nothing waits for the pass, and nobody
// notices it but the log.
//
// The pass runs at every start and finds nothing to do once it is through
// for the current key: files_at_rest (0110) says how far it is. A new key
// starts it over, and the previous one can be taken out of DATA_KEY_PREVIOUS
// once the log says every kind is done (docs/files-at-rest.md).

// UseFileKeys puts the keys of this process in front of the store: called
// by main once the keyring is loaded, before anything is served
func UseFileKeys() {
	files := sealed.Ring().Files()
	store = storage.Sealed(store, files)
	if files.Seals() {
		log.Printf("piazza: files are sealed where they are kept, with key %s", files.KeyID())
	} else {
		log.Printf("piazza: files are kept as they come: set DATA_KEY (or DATA_KEY_FILE) to seal them where they are kept (docs/files-at-rest.md)")
	}
}

// how many files one run of the job takes: enough that the pass moves, few
// enough that the job ends well inside its time and a restart loses little
const sealBatch = 25

// one kind of file, in the order the pass takes them
type restArea struct {
	name string
	// the next files after a row, as the row's own key: the query has $1
	// (after) and $2 (limit), and returns the row's key and the keys of the
	// store it names
	next string
	keys func(row string, extra string) []string
	// whether the row is still there: a file sealed again after its row was
	// deleted is taken away again
	still string
}

var restAreas = []restArea{
	{
		name: "attachments",
		next: `select id, thumb from attachments where id > $1 order by id limit $2`,
		keys: func(id, thumb string) []string {
			out := []string{id}
			if thumb == "image/jpeg" || thumb == "image/png" {
				for _, s := range thumbSizes {
					out = append(out, "thumbs/"+id+"."+s.suffix)
				}
			}
			return out
		},
		still: `select exists (select 1 from attachments where id = $1) or exists (select 1 from held_files where id = $1)`,
	},
	{
		name:  "avatars",
		next:  `select avatar, '' from users where avatar is not null and avatar > $1 order by avatar limit $2`,
		keys:  func(key, _ string) []string { return []string{"avatars/" + key} },
		still: `select exists (select 1 from users where avatar = $1)`,
	},
	{
		name:  "emoji",
		next:  `select key, '' from custom_emoji where key > $1 order by key limit $2`,
		keys:  func(key, _ string) []string { return []string{"emoji/" + key} },
		still: `select exists (select 1 from custom_emoji where key = $1)`,
	},
	{
		// a file whose message was deleted while a hold covered it: its row
		// is gone from attachments, its bytes are kept under the same key
		name:  "held",
		next:  `select id, '' from held_files where id > $1 and not exists (select 1 from attachments a where a.id = held_files.id) order by id limit $2`,
		keys:  func(id, _ string) []string { return []string{id} },
		still: `select exists (select 1 from attachments where id = $1) or exists (select 1 from held_files where id = $1)`,
	},
}

// the order of the areas, the words last: they need no file opened
var restOrder = []string{"attachments", "avatars", "emoji", "held", "words"}

type sealFilesJob struct {
	// empty: start, or go on with whichever kind is not done
	Area string `json:"area,omitempty"`
}

func init() {
	workKinds = append(workKinds, jobs.Kind{
		// one at a time, and a few files a run: the pass reads and writes
		// every file once, and a small server has other work to do
		Name: "seal-files", Concurrency: 1, Attempts: 10, Backoff: time.Minute, MaxBackoff: time.Hour,
		Timeout: 10 * time.Minute, Run: runSealFiles,
	})
}

// startSealFiles asks for the pass at every start: with a DATA_KEY it
// takes up what is not done for the current key; without one it forgets
// how far any pass got, since files are written plain again from now on
func startSealFiles() {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if !sealed.Ring().Files().Seals() {
		// what this start writes is kept as it comes: a pass that was through
		// is no longer, and the next start with a key looks at every file again
		res, err := db.DB.ExecContext(ctx, `delete from files_at_rest`)
		if err != nil {
			borgo.LogContext(ctx).Error("seal-files", "err", err)
			return
		}
		if n, _ := res.RowsAffected(); n > 0 {
			// files were sealed until this start: the security log says they
			// no longer are, as it says every change of what seals them
			auditFrom(ctx, Event{Kind: "files.sealing-off"})
		}
		return
	}
	noteFilesKey(ctx, sealed.Ring().Files().KeyID())
	report, err := restReport(ctx)
	if err != nil {
		borgo.LogContext(ctx).Error("seal-files", "err", err)
		return
	}
	if len(report.Pending) == 0 {
		return
	}
	// a key of this start's own: the queue keeps a job that is done for a
	// while, and a key it holds is not enqueued again
	if err := enqueue(ctx, db.DB, "seal-files", "start:"+strconv.FormatInt(time.Now().UnixNano(), 36), sealFilesJob{}); err != nil {
		borgo.LogContext(ctx).Error("seal-files", "err", err)
	}
}

// noteFilesKey writes in the security log a change of the key new files are
// sealed with, once, as the start that made it finds it: sealing turned on,
// where no pass had been under any key, or one key for another. The kinds
// of file the pass had been through with the old key are begun again with
// the new one here, so that a restart before the pass is through does not
// count the change twice. The words are left to restState: their key is
// the files' and the version of their index, which changes on its own.
func noteFilesKey(ctx context.Context, keyID string) {
	rows, err := db.DB.QueryContext(ctx, `select distinct key_id from files_at_rest where area <> 'words' order by key_id`)
	if err != nil {
		borgo.LogContext(ctx).Error("seal-files", "err", err)
		return
	}
	var before []string
	for rows.Next() {
		var k string
		if rows.Scan(&k) == nil {
			before = append(before, k)
		}
	}
	rows.Close()
	if len(before) == 0 {
		// the areas' rows made now, under the key: a restart before the pass
		// has made them does not say it twice
		areas := make([]string, 0, len(restAreas))
		for _, a := range restAreas {
			areas = append(areas, a.name)
		}
		if _, err := db.DB.ExecContext(ctx,
			`insert into files_at_rest (area, key_id) select unnest($1::text[]), $2 on conflict (area) do nothing`, areas, keyID); err != nil {
			borgo.LogContext(ctx).Error("seal-files", "err", err)
			return
		}
		auditFrom(ctx, Event{Kind: "files.sealing-on", Target: keyID})
		return
	}
	old := ""
	for _, k := range before {
		if k != keyID {
			old = k
			break
		}
	}
	if old == "" {
		return
	}
	if _, err := db.DB.ExecContext(ctx,
		`update files_at_rest set key_id = $1, after = '', sealed = 0, resealed = 0, unreadable = 0, started_at = now(), finished_at = null
		  where area <> 'words' and key_id <> $1`, keyID); err != nil {
		borgo.LogContext(ctx).Error("seal-files", "err", err)
		return
	}
	log.Printf("piazza: files at rest: the key changed from %s to %s: every file is sealed again with the new one", old, keyID)
	auditFrom(ctx, Event{Kind: "files.key-changed", Target: old + " to " + keyID})
}

func runSealFiles(ctx context.Context, j jobs.Job) error {
	var p sealFilesJob
	if err := payloadOf(j, &p); err != nil {
		return err
	}
	area, after, err := sealFilesStep(ctx)
	if err != nil || area == "" {
		return err
	}
	// one batch a run, and the next run asked for: the queue spreads the
	// pass over time, and a stop loses one batch at most. A key no other
	// run had, since the queue keeps a job that is done for a while: where
	// the pass is is files_at_rest's to say, not the key's
	keyID := sealed.Ring().Files().KeyID()
	return enqueue(ctx, db.DB, "seal-files", area+":"+keyID+":"+after+":"+strconv.FormatInt(time.Now().UnixNano(), 36), sealFilesJob{Area: area})
}

// sealFilesStep does one batch of the first kind of file that is not done
// for the current key, and says which kind and where it got to; "" when
// every kind is done, or files are not sealed
func sealFilesStep(ctx context.Context) (string, string, error) {
	files := sealed.Ring().Files()
	if !files.Seals() {
		return "", "", nil
	}
	for _, area := range restOrder {
		keyID := restKey(files, area)
		state, err := restState(ctx, area, keyID)
		if err != nil {
			return "", "", err
		}
		if state.finished {
			continue
		}
		var more bool
		if area == "words" {
			more, err = sealWordsBatch(ctx, state)
		} else {
			more, err = sealFilesBatch(ctx, areaNamed(area), state)
		}
		if err != nil {
			return "", "", err
		}
		if !more {
			finished, err := finishRest(ctx, area, keyID)
			if err != nil {
				return "", "", err
			}
			if finished {
				noteSealed(ctx)
			}
			return area, "done", nil
		}
		after := state.after
		if s, err := restState(ctx, area, keyID); err == nil {
			after = s.after
		}
		return area, after, nil
	}
	return "", "", nil
}

// the key an area's pass is for: the files' key, and for the words the
// version of their index too
func restKey(files *sealed.Files, area string) string {
	if area == "words" {
		if keys := files.WordsKeys(); len(keys) > 0 {
			return wordsKeyID(keys[0])
		}
	}
	return files.KeyID()
}

func areaNamed(name string) restArea {
	for _, a := range restAreas {
		if a.name == name {
			return a
		}
	}
	panic("seal-files: no area " + name)
}

type restProgress struct {
	area, keyID, after string
	finished           bool
}

// restState is how far the pass is through an area for a key: a row made
// the first time, and begun again when the key has changed since
func restState(ctx context.Context, area, keyID string) (restProgress, error) {
	p := restProgress{area: area, keyID: keyID}
	var stored string
	var finished sql.NullTime
	err := db.DB.QueryRowContext(ctx, `select key_id, after, finished_at from files_at_rest where area = $1`, area).Scan(&stored, &p.after, &finished)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		_, err = db.DB.ExecContext(ctx, `insert into files_at_rest (area, key_id) values ($1, $2) on conflict (area) do nothing`, area, keyID)
		return restProgress{area: area, keyID: keyID}, err
	case err != nil:
		return p, err
	case stored != keyID:
		log.Printf("piazza: files at rest: %s: sealing again with key %s what key %s sealed", area, keyID, stored)
		_, err = db.DB.ExecContext(ctx,
			`update files_at_rest set key_id = $2, after = '', sealed = 0, resealed = 0, unreadable = 0, started_at = now(), finished_at = null
			  where area = $1`, area, keyID)
		return restProgress{area: area, keyID: keyID}, err
	}
	p.finished = finished.Valid
	return p, nil
}

// finishRest marks an area done for a key; true when this was what
// finished it
func finishRest(ctx context.Context, area, keyID string) (bool, error) {
	var sealedN, resealed, unreadable int64
	err := db.DB.QueryRowContext(ctx,
		`update files_at_rest set finished_at = now() where area = $1 and key_id = $2 and finished_at is null
		 returning sealed, resealed, unreadable`, area, keyID).Scan(&sealedN, &resealed, &unreadable)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	log.Printf("piazza: files at rest: %s done for key %s: %d sealed that were kept as they came, %d sealed again with this key, %d that cannot be opened",
		area, keyID, sealedN, resealed, unreadable)
	return true, nil
}

// noteSealed writes in the security log that the pass is through, every
// kind of file, for the current key: from then on the previous key opens
// nothing kept here, and may be taken out. Once for each key, since an area
// is finished once
func noteSealed(ctx context.Context) {
	report, err := restReport(ctx)
	if err != nil || len(report.Pending) > 0 {
		return
	}
	auditFrom(ctx, Event{Kind: "files.sealed", Target: fmt.Sprintf("key %s: %d sealed, %d sealed again, %d cannot be opened",
		report.KeyID, report.Sealed, report.Resealed, report.Unreadable)})
}

// sealFilesBatch seals the files of the next rows of an area; false when
// there were none left
func sealFilesBatch(ctx context.Context, a restArea, p restProgress) (bool, error) {
	rows, err := db.DB.QueryContext(ctx, a.next, p.after, sealBatch)
	if err != nil {
		return false, err
	}
	type row struct{ key, extra string }
	var batch []row
	for rows.Next() {
		var r row
		if err := rows.Scan(&r.key, &r.extra); err != nil {
			rows.Close()
			return false, err
		}
		batch = append(batch, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return false, err
	}
	if len(batch) == 0 {
		return false, nil
	}
	var sealedN, resealed, unreadable int64
	for _, r := range batch {
		for _, key := range a.keys(r.key, r.extra) {
			if beforeReseal != nil {
				beforeReseal(key)
			}
			what, err := sealOne(ctx, key, p.keyID)
			if err != nil {
				return false, err
			}
			switch what {
			case "sealed":
				sealedN++
			case "resealed":
				resealed++
			case "unreadable":
				unreadable++
			}
			if what == "sealed" || what == "resealed" {
				// the row went while its file was sealed: the file the pass
				// wrote is the one its deletion already took away
				var still bool
				if err := db.DB.QueryRowContext(ctx, a.still, r.key).Scan(&still); err == nil && !still {
					if err := store.Delete(ctx, key); err != nil {
						borgo.LogContext(ctx).Error(fmt.Sprintf("seal-files: %s", key), "err", err)
					}
				}
			}
		}
	}
	_, err = db.DB.ExecContext(ctx,
		`update files_at_rest set after = $3, sealed = sealed + $4, resealed = resealed + $5, unreadable = unreadable + $6
		  where area = $1 and key_id = $2`, a.name, p.keyID, batch[len(batch)-1].key, sealedN, resealed, unreadable)
	return true, err
}

// a test's hand between the pass finding a file and sealing it
var beforeReseal func(key string)

// sealOne seals a file as a new one is sealed, unless it already is with
// the current key. A file that is not there is passed over; one that does
// not open is said in the log - its key, never its contents - and left as
// it is. An error is one to try again: the store did not answer.
func sealOne(ctx context.Context, key, keyID string) (string, error) {
	if !storage.ValidKey(key) {
		return "", nil
	}
	id, isSealed, err := storage.Form(ctx, store, key)
	if errors.Is(err, storage.ErrNotFound) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	if isSealed && id == keyID {
		return "", nil
	}
	if err := storage.Reseal(ctx, store, key); err != nil {
		if errors.Is(err, storage.ErrNotFound) {
			return "", nil
		}
		if errors.Is(err, sealed.ErrUnknownKey) || errors.Is(err, sealed.ErrRefused) || errors.Is(err, sealed.ErrFileCut) || errors.Is(err, sealed.ErrMalformed) {
			log.Printf("piazza: files at rest: %s cannot be opened and is left as it is: %v", key, err)
			return "unreadable", nil
		}
		return "", fmt.Errorf("%s: %w", key, err)
	}
	if isSealed {
		return "resealed", nil
	}
	return "sealed", nil
}

// RestReport is how far the files are sealed, for the admin page.
type RestReport struct {
	// whether new files are sealed, and with which key
	Sealing bool   `json:"sealing"`
	KeyID   string `json:"keyId"`
	// the kinds of file the pass is through for the current key, and the
	// ones it is not
	Done    []string `json:"done"`
	Pending []string `json:"pending"`
	// over the current key's pass, every kind together
	Sealed     int64 `json:"sealed"`
	Resealed   int64 `json:"resealed"`
	Unreadable int64 `json:"unreadable"`
}

func restReport(ctx context.Context) (RestReport, error) {
	files := sealed.Ring().Files()
	out := RestReport{Sealing: files.Seals(), KeyID: files.KeyID(), Done: []string{}, Pending: []string{}}
	if !out.Sealing {
		return out, nil
	}
	rows, err := db.DB.QueryContext(ctx, `select area, sealed, resealed, unreadable, finished_at is not null from files_at_rest where key_id in ($1, $2)`, out.KeyID, restKey(files, "words"))
	if err != nil {
		return out, err
	}
	defer rows.Close()
	done := map[string]bool{}
	for rows.Next() {
		var area string
		var s, r, u int64
		var finished bool
		if err := rows.Scan(&area, &s, &r, &u, &finished); err != nil {
			return out, err
		}
		out.Sealed += s
		out.Resealed += r
		out.Unreadable += u
		done[area] = finished
	}
	for _, area := range restOrder {
		if done[area] {
			out.Done = append(out.Done, area)
		} else {
			out.Pending = append(out.Pending, area)
		}
	}
	return out, rows.Err()
}

// ---------------------------------------------------------------------------
// the way back

// UnsealFiles is `piazza unseal-files`: every file sealed where it is kept
// is opened and written back as it came, and the words read out of files
// are kept readable again, so that an instance can go back to keeping its
// files plain without a backup from before 0.8, and the key can then go.
//
// It opens with the keys in DATA_KEY_PREVIOUS and refuses to run while a DATA_KEY still seals: the app that runs
// beside it would seal every new file again, and the pass the ones this
// opened. So the key is moved to DATA_KEY_PREVIOUS first and the app
// started again, then this is run, once or as often as needed: a file
// already plain is passed over, one that will not open is named and left
// as it is. A file is written back whole or not at all, as the pass writes
// it, and one whose row went meanwhile is not brought back. At the end what
// the database keeps sealed - an authenticator's secret, a webhook's - is
// sealed again with the key derived from SESSION_SECRET, as the app's
// start would, and the security log says it was done.
func UnsealFiles(out io.Writer) error {
	files := sealed.Ring().Files()
	if files.Seals() {
		return errors.New("DATA_KEY still seals new files: move it to DATA_KEY_PREVIOUS (a key file's lines too: its first always seals), start the app again, and run this again (docs/files-at-rest.md#going-back)")
	}
	if len(files.Opening()) == 0 {
		return errors.New("no DATA_KEY to open the files with: put the key they were sealed with in DATA_KEY_PREVIOUS (docs/files-at-rest.md#going-back)")
	}
	ctx := context.Background()
	var opened, plain, unreadable int64
	for _, a := range restAreas {
		after := ""
		for {
			rows, err := db.DB.QueryContext(ctx, a.next, after, sealBatch*4)
			if err != nil {
				return err
			}
			type row struct{ key, extra string }
			var batch []row
			for rows.Next() {
				var r row
				if err := rows.Scan(&r.key, &r.extra); err != nil {
					rows.Close()
					return err
				}
				batch = append(batch, r)
			}
			rows.Close()
			if err := rows.Err(); err != nil {
				return err
			}
			if len(batch) == 0 {
				break
			}
			for _, r := range batch {
				for _, key := range a.keys(r.key, r.extra) {
					what, err := unsealOne(ctx, key)
					if err != nil {
						return err
					}
					switch what {
					case "opened":
						opened++
						var still bool
						if err := db.DB.QueryRowContext(ctx, a.still, r.key).Scan(&still); err == nil && !still {
							if err := store.Delete(ctx, key); err != nil {
								borgo.LogContext(ctx).Error(fmt.Sprintf("unseal-files: %s", key), "err", err)
							}
						}
					case "plain":
						plain++
					case "unreadable":
						unreadable++
					}
				}
			}
			after = batch[len(batch)-1].key
			fmt.Fprintf(out, "unseal-files: %s: up to %s\n", a.name, after)
		}
	}
	words, wordsBad, err := unsealWords(ctx)
	if err != nil {
		return err
	}
	// no pass is through for any key now: a key set again looks at every file
	if _, err := db.DB.ExecContext(ctx, `delete from files_at_rest`); err != nil {
		return err
	}
	SealStored()
	auditFrom(ctx, Event{Kind: "files.unsealed", Target: fmt.Sprintf("%d files opened, %d words opened, %d cannot be opened", opened, words, unreadable+wordsBad)})
	fmt.Fprintf(out, "unseal-files: %d files written back as they came, %d were already, and the words of %d files kept readable again\n", opened, plain, words)
	if unreadable+wordsBad > 0 {
		return fmt.Errorf("%d files and the words of %d cannot be opened with the keys given, and are left as they are: the log names each. Keep the key until they are dealt with", unreadable, wordsBad)
	}
	fmt.Fprintf(out, "unseal-files: nothing kept here needs DATA_KEY any more. Take it out of DATA_KEY_PREVIOUS at the next start - but keep it for as long as you keep backups taken while it sealed\n")
	return nil
}

// unsealOne writes a sealed file back as it came: "opened", "plain" where
// it was already, "unreadable" where no key opens it, "" where it is not
// there. An error is one to try again: the store did not answer
func unsealOne(ctx context.Context, key string) (string, error) {
	if !storage.ValidKey(key) {
		return "", nil
	}
	_, isSealed, err := storage.Form(ctx, store, key)
	if errors.Is(err, storage.ErrNotFound) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	if !isSealed {
		return "plain", nil
	}
	if err := storage.Reseal(ctx, store, key); err != nil {
		if errors.Is(err, storage.ErrNotFound) {
			return "", nil
		}
		if errors.Is(err, sealed.ErrUnknownKey) || errors.Is(err, sealed.ErrRefused) || errors.Is(err, sealed.ErrFileCut) || errors.Is(err, sealed.ErrMalformed) {
			log.Printf("piazza: unseal-files: %s cannot be opened and is left as it is: %v", key, err)
			return "unreadable", nil
		}
		return "", fmt.Errorf("%s: %w", key, err)
	}
	return "opened", nil
}

// unsealWords keeps the words read out of files as 0044 kept them: readable,
// and indexed by their own grams, as keepWords does without a key
func unsealWords(ctx context.Context) (opened, unreadable int64, err error) {
	after := ""
	for {
		rows, err := db.DB.QueryContext(ctx,
			`select attachment_id, body from attachment_words where attachment_id > $1 and grams_key is not null
			  order by attachment_id limit $2`, after, sealBatch*4)
		if err != nil {
			return opened, unreadable, err
		}
		type row struct{ id, body string }
		var batch []row
		for rows.Next() {
			var r row
			if err := rows.Scan(&r.id, &r.body); err != nil {
				rows.Close()
				return opened, unreadable, err
			}
			batch = append(batch, r)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return opened, unreadable, err
		}
		if len(batch) == 0 {
			return opened, unreadable, nil
		}
		for _, r := range batch {
			text, err := sealed.Open(sealed.Purpose(sealWords, r.id), r.body)
			if err != nil {
				log.Printf("piazza: unseal-files: the words of %s cannot be opened and are left as they are: %v", r.id, err)
				unreadable++
				continue
			}
			// only where the row still holds what was read
			res, err := db.DB.ExecContext(ctx,
				`update attachment_words set body = $2, folded = search_fold($2), grams = null, grams_key = null
				  where attachment_id = $1 and body = $3`, r.id, text, r.body)
			if err != nil {
				return opened, unreadable, err
			}
			if n, _ := res.RowsAffected(); n == 1 {
				opened++
			}
		}
		after = batch[len(batch)-1].id
	}
}
