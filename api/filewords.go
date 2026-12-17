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
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/LuigiDavideMicca/borgo/jobs"

	"piazza/db"
	"piazza/filetext"
	"piazza/query"
	"piazza/sealed"
	"piazza/storage"
)

// Search finds a file by the words inside it. A pdf, a Word document and a
// file of text are read by a job (kind "words") after the upload, in pure
// Go and within bounds (package filetext), and their words are kept beside
// the attachment (migration 0044) under the same index messages have. A
// file is found only where the file itself could be had: by whoever may
// read the room it was said in, while its message is there.
//
// FILE_SEARCH=off reads nothing and, at the next start, forgets what had
// been read; turned on again, the files are read again from the start.

// wordsKind says whether a file is of a kind whose words are read
func wordsKind(name, mime string) string { return filetext.Kind(name, mime) }

// wordsState is what a new attachment's words start as: waiting for the
// queue, or nothing to read
func wordsState(name, mime string) string {
	if wordsKind(name, mime) != "" {
		return ""
	}
	return "none"
}

type wordsJob struct {
	Attachment string    `json:"attachment,omitempty"`
	Backfill   bool      `json:"backfill,omitempty"`
	AfterAt    time.Time `json:"afterAt,omitzero"`
	AfterID    string    `json:"afterId,omitempty"`
}

// wordsLater asks for a file's words to be read
func wordsLater(ctx context.Context, id string) {
	if !live().fileSearch {
		return
	}
	if err := enqueue(context.WithoutCancel(ctx), db.DB, "words", id, wordsJob{Attachment: id}); err != nil {
		borgo.LogContext(ctx).Error(fmt.Sprintf("words: %s", id), "err", err)
		return
	}
	fairLater(context.WithoutCancel(ctx), "words", id, 3*time.Second)
}

// startWords is asked for at every start: with FILE_SEARCH on, the files
// still waiting are handed to the queue a batch at a time; with it off,
// what had been read is forgotten
func startWords() {
	if !live().fileSearch {
		forgetWords()
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if err := enqueue(ctx, db.DB, "words", "backfill", wordsJob{Backfill: true}); err != nil {
		borgo.LogContext(ctx).Error("words: backfill", "err", err)
	}
}

// forgetWords deletes the words read from files, a thousand at a time, and
// puts their files back to waiting: read again if search inside files is
// turned on again
func forgetWords() {
	ctx := context.Background()
	total := 0
	for {
		res, err := db.DB.ExecContext(ctx,
			`with gone as (
			   delete from attachment_words where attachment_id in (select attachment_id from attachment_words limit 1000)
			   returning attachment_id)
			 update attachments set words = '' where id in (select attachment_id from gone)`)
		if err != nil {
			borgo.LogContext(ctx).Error("words: forgetting", "err", err)
			return
		}
		n, _ := res.RowsAffected()
		if n == 0 {
			break
		}
		total += int(n)
	}
	if total > 0 {
		log.Printf("piazza: FILE_SEARCH is off: the words of %d files were forgotten", total)
	}
}

func runWords(ctx context.Context, j jobs.Job) error {
	var p wordsJob
	if err := payloadOf(j, &p); err != nil {
		return err
	}
	if !live().fileSearch {
		// turned off since it was asked for: the file waits, unread
		return nil
	}
	if p.Backfill {
		return backfillWords(ctx, p)
	}
	err := readWords(ctx, p.Attachment)
	if err != nil && (j.Final || jobs.IsPermanent(err)) {
		settleWords(ctx, p.Attachment, "none")
	}
	return err
}

func backfillWords(ctx context.Context, p wordsJob) error {
	rows, err := db.DB.QueryContext(ctx,
		`select id, created_at from attachments where words = '' and (created_at, id) > ($1, $2)
		  order by created_at, id limit $3`, p.AfterAt, p.AfterID, backfillBatch)
	if err != nil {
		return err
	}
	var ids []string
	var last time.Time
	for rows.Next() {
		var id string
		if err := rows.Scan(&id, &last); err != nil {
			rows.Close()
			return err
		}
		ids = append(ids, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, id := range ids {
		if err := enqueue(ctx, db.DB, "words", id, wordsJob{Attachment: id}); err != nil {
			return err
		}
	}
	if len(ids) == backfillBatch {
		next := wordsJob{Backfill: true, AfterAt: last, AfterID: ids[len(ids)-1]}
		if err := enqueue(ctx, db.DB, "words", "backfill:"+next.AfterID, next); err != nil {
			return err
		}
	}
	return nil
}

// readWords reads a file's words and keeps them; a file that has none to
// give - not a kind that is read, too large, encrypted, broken, empty - is
// marked as such and never asked again
func readWords(ctx context.Context, id string) error {
	var state, name, kind string
	var size int64
	err := db.DB.QueryRowContext(ctx, `select words, filename, mime, bytes from attachments where id = $1`, id).Scan(&state, &name, &kind, &size)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && state != "") {
		return nil
	}
	if err != nil {
		return err
	}
	how := wordsKind(name, kind)
	if how == "" || size > filetext.Defaults.MaxBytes || !storage.ValidKey(id) {
		settleWords(ctx, id, "none")
		return nil
	}
	o, err := store.Open(ctx, id)
	if errors.Is(err, storage.ErrNotFound) {
		settleWords(ctx, id, "none")
		return nil
	}
	if err != nil {
		return err
	}
	data, err := io.ReadAll(io.LimitReader(o, filetext.Defaults.MaxBytes+1))
	o.Close()
	if err != nil {
		return err
	}
	text, err := filetext.Extract(ctx, data, how, kind, filetext.Defaults)
	switch {
	case errors.Is(err, filetext.ErrUnsupported), errors.Is(err, filetext.ErrEncrypted),
		errors.Is(err, filetext.ErrMalformed), errors.Is(err, filetext.ErrTooLarge):
		settleWords(ctx, id, "none")
		return nil
	case err != nil:
		return err
	}
	if strings.TrimSpace(text) == "" {
		settleWords(ctx, id, "none")
		return nil
	}
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx, `update attachments set words = 'done' where id = $1 and words = ''`, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		// the file went, or was read meanwhile
		return nil
	}
	if err := keepWords(ctx, tx, id, text); err != nil {
		return fmt.Errorf("keeping the words: %w", err)
	}
	return tx.Commit()
}

// the words of a file, as the database keeps them sealed (sealed.Purpose)
const sealWords = "attachment_words.body"

// what grams_key holds: the key the numbers were made with, and the
// version of how the grams are made: g3 is the fold stripped of the
// accents of Latin and Greek letters and of the tones of a Vietnamese word
// (0134), as search compares it; g2, before 0.9, stripped Latin letters
// only (0130). Should search_plain or search_pairs change, this changes with
// them: the database cannot index the sealed words again, and the pass of
// atrest.go does, as for a new key
const wordsIndex = "g3"

func wordsKeyID(key sealed.WordsKey) string { return key.ID + "." + wordsIndex }

// keepWords writes what was read out of a file. With files sealed, the
// words are sealed with them, and the index is given the blind numbers of
// their characters and pairs (sealed.WordsKey) in place of the words: the
// words cross to the database once, to be folded and cut into grams as
// every message is, and are kept by it only sealed. Without, they are kept
// as 0044 kept them.
func keepWords(ctx context.Context, tx *sql.Tx, id, text string) error {
	keys := sealed.Ring().Files().WordsKeys()
	if len(keys) == 0 {
		_, err := tx.ExecContext(ctx,
			`insert into attachment_words (attachment_id, body, folded) values ($1, $2, search_fold($2))
			 on conflict (attachment_id) do update set body = excluded.body, folded = excluded.folded,
			    grams = null, grams_key = null, read_at = now()`, id, text)
		return err
	}
	blind, body, err := blindWords(ctx, tx, id, text, keys[0])
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx,
		`insert into attachment_words (attachment_id, body, folded, grams, grams_key) values ($1, $2, '', $3::int[], $4)
		 on conflict (attachment_id) do update set body = excluded.body, folded = '', grams = excluded.grams,
		    grams_key = excluded.grams_key, read_at = now()`, id, body, blind, wordsKeyID(keys[0]))
	return err
}

// blindWords is what a file's words are kept as with files sealed: the
// blind numbers of their grams, and the words sealed for their row
func blindWords(ctx context.Context, ex interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}, id, text string, key sealed.WordsKey) (string, string, error) {
	var raw string
	if err := ex.QueryRowContext(ctx, `select search_plain_grams($1)::text`, text).Scan(&raw); err != nil {
		return "", "", err
	}
	grams, err := parseGrams(raw)
	if err != nil {
		return "", "", err
	}
	body, err := sealed.Seal(sealed.Purpose(sealWords, id), text)
	if err != nil {
		return "", "", err
	}
	return gramsText(key.BlindAll(grams)), body, nil
}

// parseGrams reads an int[] as postgres writes it: {1,2,-3}
func parseGrams(raw string) ([]int32, error) {
	raw = strings.TrimSpace(raw)
	if len(raw) < 2 || raw[0] != '{' || raw[len(raw)-1] != '}' {
		return nil, fmt.Errorf("not an array of numbers: %.40q", raw)
	}
	inner := raw[1 : len(raw)-1]
	if inner == "" {
		return nil, nil
	}
	parts := strings.Split(inner, ",")
	out := make([]int32, 0, len(parts))
	for _, p := range parts {
		n, err := strconv.ParseInt(strings.TrimSpace(p), 10, 32)
		if err != nil {
			return nil, fmt.Errorf("not an array of numbers: %w", err)
		}
		out = append(out, int32(n))
	}
	return out, nil
}

func gramsText(grams []int32) string {
	var b strings.Builder
	b.WriteByte('{')
	for i, g := range grams {
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteString(strconv.FormatInt(int64(g), 10))
	}
	b.WriteByte('}')
	return b.String()
}

// sealWordsBatch is the pass of atrest.go over the words already read: a
// row kept as 0044 kept it, or made with a previous key, is sealed and
// given the blind numbers of the current key. false when none is left.
func sealWordsBatch(ctx context.Context, p restProgress) (bool, error) {
	keys := sealed.Ring().Files().WordsKeys()
	if len(keys) == 0 {
		return false, nil
	}
	rows, err := db.DB.QueryContext(ctx,
		`select attachment_id, body from attachment_words
		  where attachment_id > $1 and grams_key is distinct from $2 order by attachment_id limit $3`, p.after, wordsKeyID(keys[0]), sealBatch*4)
	if err != nil {
		return false, err
	}
	type row struct{ id, body string }
	var batch []row
	for rows.Next() {
		var r row
		if err := rows.Scan(&r.id, &r.body); err != nil {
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
		text, err := sealed.Open(sealed.Purpose(sealWords, r.id), r.body)
		if err != nil {
			log.Printf("piazza: files at rest: the words of %s cannot be opened and are left as they are: %v", r.id, err)
			unreadable++
			continue
		}
		blind, body, err := blindWords(ctx, db.DB, r.id, text, keys[0])
		if err != nil {
			return false, err
		}
		// only where the row still holds what was read: words read again in
		// the meantime are not written over with the ones before
		res, err := db.DB.ExecContext(ctx,
			`update attachment_words set body = $2, folded = '', grams = $3::int[], grams_key = $4
			  where attachment_id = $1 and body = $5`, r.id, body, blind, wordsKeyID(keys[0]), r.body)
		if err != nil {
			return false, err
		}
		if n, _ := res.RowsAffected(); n == 1 {
			if sealed.Sealed(r.body) {
				resealed++
			} else {
				sealedN++
			}
		}
	}
	_, err = db.DB.ExecContext(ctx,
		`update files_at_rest set after = $2, sealed = sealed + $3, resealed = resealed + $4, unreadable = unreadable + $5
		  where area = 'words' and key_id = $1`, p.keyID, batch[len(batch)-1].id, sealedN, resealed, unreadable)
	return true, err
}

func settleWords(ctx context.Context, id, state string) {
	if _, err := db.DB.ExecContext(context.WithoutCancel(ctx),
		`update attachments set words = $2 where id = $1 and words = ''`, id, state); err != nil {
		borgo.LogContext(ctx).Error(fmt.Sprintf("words: %s", id), "err", err)
	}
}

// ---------------------------------------------------------------------------
// found

// what fileSelect reads, from the words read out of files
var wordsSelect = strings.Replace(fileSelect, "\n   from attachments a\n", ", w.body\n   from attachment_words w join attachments a on a.id = w.attachment_id\n", 1)

const wordsPage = 8

// filesByWords is the files whose words hold every term of a search, among
// the files the searcher may have: the newest first, with the piece of
// their words around the first term found.
//
// A row from before files were sealed is found as 0044 found it, by the
// grams of its folded words and the words themselves. A sealed row is
// found by the blind numbers of the same grams under its key, which say
// that a file may hold the terms; its words are then opened here and
// folded by the database, as the terms were, to say whether it does. The
// numbers of every key the server holds are asked, so that what a previous
// key indexed is found while the pass of atrest.go indexes it again.
func filesByWords(ctx context.Context, ask *searchAsk) ([]FileEntry, error) {
	if !live().fileSearch || len(ask.Folded) == 0 || ask.Grams == "{}" {
		return nil, nil
	}
	grams, err := parseGrams(ask.Grams)
	if err != nil {
		return nil, err
	}
	args := []any{ask.Workspace, ask.User, ask.Grams}
	cond := `(w.grams_key is null and search_pairs(search_strip(w.folded)) @> $3::int[]`
	for _, term := range ask.Folded {
		if !query.Exact(term) {
			args = append(args, term)
			cond += ` and strpos(search_strip(w.folded), $` + strconv.Itoa(len(args)) + `) > 0`
		}
	}
	cond += `)`
	for _, key := range sealed.Ring().Files().WordsKeys() {
		args = append(args, wordsKeyID(key), gramsText(key.BlindAll(grams)))
		cond += ` or (w.grams_key = $` + strconv.Itoa(len(args)-1) + ` and w.grams @> $` + strconv.Itoa(len(args)) + `::int[])`
	}
	out := []FileEntry{}
	// a few pages of what the index says may hold the terms, until a page of
	// what does is found: a long file holds most pairs there are
	for page := 0; page < wordsPages && len(out) < wordsPage; page++ {
		rows, err := db.DB.QueryContext(ctx, wordsSelect+` where`+readableWhere+` and (`+cond+`)
		  order by m.created_at desc, a.id limit `+strconv.Itoa(wordsCandidates)+` offset `+strconv.Itoa(page*wordsCandidates), args...)
		if err != nil {
			return nil, err
		}
		var found []FileEntry
		var bodies []string
		for rows.Next() {
			var f FileEntry
			var thumb, body string
			if err := rows.Scan(&f.File.ID, &f.File.ChannelID, &f.File.Filename, &f.File.Mime, &f.File.Bytes,
				&f.File.Width, &f.File.Height, &thumb, &f.File.VoiceMs, &f.File.Wave, &f.MessageID, &f.By, &f.At, &f.ChannelName, &f.ChannelKind, &body); err != nil {
				rows.Close()
				return nil, err
			}
			f.File.finish(thumb)
			found = append(found, f)
			bodies = append(bodies, body)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return nil, err
		}
		holds, err := wordsHold(ctx, found, bodies, ask.Folded)
		if err != nil {
			return nil, err
		}
		for i, f := range found {
			if holds[i] && len(out) < wordsPage {
				f.Snippet = snippetOf(bodies[i], ask.Folded)
				out = append(out, f)
			}
		}
		if len(found) < wordsCandidates {
			break
		}
	}
	return out, nil
}

const (
	// what one page of candidates holds, and how many pages are read
	wordsCandidates = 40
	wordsPages      = 5
)

// wordsHold says of each file found whether its words hold every term.
// Sealed words are opened, in place in bodies, and folded by the database
// together; words kept as they were were already compared there
func wordsHold(ctx context.Context, found []FileEntry, bodies []string, terms []string) ([]bool, error) {
	holds := make([]bool, len(found))
	var open []int
	var texts []string
	for i, body := range bodies {
		if !sealed.Sealed(body) {
			holds[i] = true
			continue
		}
		text, ok := openOr(sealWords, found[i].File.ID, found[i].File.ID, body)
		if !ok {
			bodies[i] = ""
			continue
		}
		bodies[i] = text
		open = append(open, i)
		texts = append(texts, text)
	}
	if len(open) == 0 {
		return holds, nil
	}
	rows, err := db.DB.QueryContext(ctx, `select search_plain(t) from unnest($1::text[]) with ordinality as u(t, n) order by n`, texts)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	at := 0
	for rows.Next() && at < len(open) {
		var folded string
		if err := rows.Scan(&folded); err != nil {
			return nil, err
		}
		every := true
		for _, term := range terms {
			if !strings.Contains(folded, term) {
				every = false
				break
			}
		}
		holds[open[at]] = every
		at++
	}
	return holds, rows.Err()
}

// snippetOf is the piece of a file's words around the first term found in
// it, on one line: some sixty characters before and a hundred and eighty
// after, with an ellipsis where it was cut. Where the folded term is not
// found as it is - a fold that changed its length - the piece is the start
func snippetOf(body string, terms []string) string {
	runes := []rune(body)
	lower := make([]rune, len(runes))
	for i, r := range runes {
		lower[i] = unicode.ToLower(r)
	}
	low := string(lower)
	at := -1
	for _, term := range terms {
		if i := strings.Index(low, term); i >= 0 && (at < 0 || utf8.RuneCountInString(low[:i]) < at) {
			at = utf8.RuneCountInString(low[:i])
		}
	}
	from := max(0, at-60)
	if at < 0 {
		from = 0
	}
	to := min(len(runes), from+240)
	piece := strings.Join(strings.Fields(string(runes[from:to])), " ")
	if from > 0 {
		piece = "…" + piece
	}
	if to < len(runes) {
		piece += "…"
	}
	return piece
}
