package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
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
		log.Printf("words: %s: %v", id, err)
	}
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
		log.Printf("words: backfill: %v", err)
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
			log.Printf("words: forgetting: %v", err)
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
	if _, err := tx.ExecContext(ctx,
		`insert into attachment_words (attachment_id, body, folded) values ($1, $2, search_fold($2))
		 on conflict (attachment_id) do update set body = excluded.body, folded = excluded.folded, read_at = now()`, id, text); err != nil {
		return fmt.Errorf("keeping the words: %w", err)
	}
	return tx.Commit()
}

func settleWords(ctx context.Context, id, state string) {
	if _, err := db.DB.ExecContext(context.WithoutCancel(ctx),
		`update attachments set words = $2 where id = $1 and words = ''`, id, state); err != nil {
		log.Printf("words: %s: %v", id, err)
	}
}

// ---------------------------------------------------------------------------
// found

// what fileSelect reads, from the words read out of files
var wordsSelect = strings.Replace(fileSelect, "\n   from attachments a\n", ", w.body\n   from attachment_words w join attachments a on a.id = w.attachment_id\n", 1)

const wordsPage = 8

// filesByWords is the files whose words hold every term of a search, among
// the files the searcher may have: the newest first, with the piece of
// their words around the first term found
func filesByWords(ctx context.Context, ask *searchAsk) ([]FileEntry, error) {
	if !live().fileSearch || len(ask.Folded) == 0 || ask.Grams == "{}" {
		return nil, nil
	}
	args := []any{ask.Workspace, ask.User, ask.Grams}
	cond := `search_pairs(search_unmark(w.folded)) @> $3::int[]`
	for _, term := range ask.Folded {
		if !query.Exact(term) {
			args = append(args, term)
			cond += ` and strpos(search_unmark(w.folded), $` + strconv.Itoa(len(args)) + `) > 0`
		}
	}
	rows, err := db.DB.QueryContext(ctx, wordsSelect+` where`+readableWhere+` and `+cond+`
	  order by m.created_at desc, a.id limit `+strconv.Itoa(wordsPage), args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []FileEntry
	for rows.Next() {
		var f FileEntry
		var thumb, body string
		if err := rows.Scan(&f.File.ID, &f.File.ChannelID, &f.File.Filename, &f.File.Mime, &f.File.Bytes,
			&f.File.Width, &f.File.Height, &thumb, &f.File.VoiceMs, &f.File.Wave, &f.MessageID, &f.By, &f.At, &f.ChannelName, &f.ChannelKind, &body); err != nil {
			return nil, err
		}
		f.File.finish(thumb)
		f.Snippet = snippetOf(body, ask.Folded)
		out = append(out, f)
	}
	return out, rows.Err()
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
