package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/access"
	"piazza/db"
	"piazza/query"
)

// Words that call somebody as their name does, and a letter a day about
// what waits.

const maxKeywords = 20

type Keywords struct {
	Words []string `json:"words"`
}

// keywordCalled is who a message calls by a word they asked to be called
// by, among the people in the room
func keywordCalled(ctx context.Context, workspaceID int64, body string, readers map[int64]string) map[int64]bool {
	out := map[int64]bool{}
	ids := make([]int64, 0, len(readers))
	for id := range readers {
		ids = append(ids, id)
	}
	rows, err := db.DB.QueryContext(ctx, `select user_id, word from keywords where workspace_id = $1 and user_id = any($2)`, workspaceID, ids)
	if err != nil {
		borgo.LogContext(ctx).Error("keywords", "err", err)
		return out
	}
	defer rows.Close()
	lower := strings.ToLower(body)
	for rows.Next() {
		var id int64
		var word string
		if rows.Scan(&id, &word) == nil && !out[id] && query.HasWord(lower, word) {
			out[id] = true
		}
	}
	return out
}

//borgo:route GET /api/w/{workspace}/keywords
func readKeywords(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	rows, err := db.DB.QueryContext(r.Context(), `select word from keywords where user_id = $1 and workspace_id = $2 order by word`, me.UserID, m.WorkspaceID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read your words")
		return
	}
	defer rows.Close()
	out := Keywords{Words: []string{}}
	for rows.Next() {
		var word string
		if rows.Scan(&word) == nil {
			out.Words = append(out.Words, word)
		}
	}
	borgo.JSON(w, http.StatusOK, out)
}

//borgo:route PUT /api/w/{workspace}/keywords
func setKeywords(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "profile", 60, time.Hour, "that is a lot of changes") {
		return
	}
	in, err := borgo.Bind[Keywords](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	seen := map[string]bool{}
	words := []string{}
	for _, raw := range in.Words {
		word := strings.ToLower(strings.TrimSpace(raw))
		if word == "" || seen[word] {
			continue
		}
		// a word, or a few together: long enough not to ring at every line
		if n := utf8.RuneCountInString(word); n < 3 || n > 40 || strings.ContainsAny(word, "\n\r\t") {
			failField(w, http.StatusBadRequest, "words", "each is 3 to 40 characters")
			return
		}
		seen[word] = true
		words = append(words, word)
	}
	if len(words) > maxKeywords {
		failField(w, http.StatusBadRequest, "words", "up to twenty: past that, everything calls you")
		return
	}
	sort.Strings(words)
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not save your words")
		return
	}
	defer tx.Rollback()
	_, err = tx.ExecContext(r.Context(), `delete from keywords where user_id = $1 and workspace_id = $2`, me.UserID, m.WorkspaceID)
	for _, word := range words {
		if err == nil {
			_, err = tx.ExecContext(r.Context(), `insert into keywords (user_id, workspace_id, word) values ($1, $2, $3)`, me.UserID, m.WorkspaceID, word)
		}
	}
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, "could not save your words")
		return
	}
	borgo.JSON(w, http.StatusOK, Keywords{Words: words})
}

// ---------------------------------------------------------------------------
// a letter a day

type DigestChoice struct {
	On bool `json:"on"`
}

//borgo:route PUT /api/profile/digest
func setDigest(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	if !throttleUser(w, me.UserID, "profile", 60, time.Hour, "that is a lot of changes") {
		return
	}
	in, err := borgo.Bind[DigestChoice](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	// turned on now, the first letter is about what is said from now
	if _, err := db.DB.ExecContext(r.Context(),
		`update users set digest = $1, digest_at = case when $1 and not digest then null else digest_at end where id = $2`, in.On, me.UserID); err != nil {
		fail(w, http.StatusInternalServerError, "could not save that")
		return
	}
	digestLooked.forget(me.UserID)
	borgo.JSON(w, http.StatusOK, in)
}

const (
	digestEvery = 23 * time.Hour
	// somebody with nothing waiting is not asked about again for a while
	digestLookEvery = 10 * time.Minute
	// what was said in the last few minutes may still be read without a letter
	digestSettle = 2 * time.Minute
)

type lookBook struct {
	mu sync.Mutex
	at map[int64]time.Time
}

var digestLooked = &lookBook{at: map[int64]time.Time{}}

func (b *lookBook) due(id int64, now time.Time) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	if t, ok := b.at[id]; ok && now.Sub(t) < digestLookEvery {
		return false
	}
	b.at[id] = now
	return true
}

func (b *lookBook) forget(id int64) {
	b.mu.Lock()
	delete(b.at, id)
	b.mu.Unlock()
}

// sendDigests writes, once a day at most, to whoever asked for it and has
// something waiting: how much, where, and the way there. Nothing of what
// was said is in the letter - a mailbox is not a room.
func sendDigests(ctx context.Context) {
	if !mailEnabled() {
		return
	}
	rows, err := db.DB.QueryContext(ctx,
		`select id, email, coalesce(digest_at, now() - interval '1 day'), `+tongueOf("users")+`, notify_detail from users
		  where digest and email_verified_at is not null and suspended_at is null and bot_of is null
		    and (digest_at is null or digest_at < now() - $1::interval)
		  order by id limit 500`, digestEvery.String())
	if err != nil {
		borgo.LogContext(ctx).Error("digest", "err", err)
		return
	}
	type reader struct {
		id                  int64
		email, code, detail string
		since               time.Time
	}
	var due []reader
	now := time.Now()
	for rows.Next() {
		var u reader
		if rows.Scan(&u.id, &u.email, &u.since, &u.code, &u.detail) == nil && digestLooked.due(u.id, now) {
			due = append(due, u)
		}
	}
	rows.Close()
	if len(due) == 0 {
		return
	}
	ids := make([]int64, len(due))
	for i, u := range due {
		ids[i] = u.id
	}
	quiet := quietAmong(ctx, ids)
	for _, u := range due {
		if quiet[u.id] {
			continue
		}
		rooms, err := waitingFor(ctx, u.id, u.since, u.detail)
		if err != nil {
			borgo.LogContext(ctx).Error(fmt.Sprintf("digest for %d", u.id), "err", err)
			continue
		}
		if len(rooms) == 0 {
			continue
		}
		l := digestLetter(u.code, rooms)
		if err := writeDigest(ctx, u.id, u.email, l.Subject, l.Body); err != nil {
			borgo.LogContext(ctx).Error(fmt.Sprintf("digest for %d", u.id), "err", err)
		}
	}
	wakeWork()
}

// writeDigest claims the day's letter and writes it, together: two
// instances looking at once write one letter, and a letter that was claimed
// is a letter that will be sent
func writeDigest(ctx context.Context, userID int64, email, subject, body string) error {
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var day time.Time
	err = tx.QueryRowContext(ctx,
		`update users set digest_at = now() where id = $1 and (digest_at is null or digest_at < now() - $2::interval) returning digest_at`,
		userID, digestEvery.String()).Scan(&day)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if err := sendMail(ctx, tx, "digest:"+itoa(userID)+":"+itoa(day.Unix()), email, subject, body); err != nil {
		return err
	}
	return tx.Commit()
}

// waitingFor counts, room by room, what a person has not read of what was
// said since a moment, in the rooms they are in and have not told to be silent
func waitingFor(ctx context.Context, userID int64, since time.Time, detail string) ([]waiting, error) {
	rows, err := db.DB.QueryContext(ctx,
		`select w.name, w.slug, c.id, c.name, c.kind, w.notify_detail, count(*)
		   from messages m
		   join channels c on c.id = m.channel_id
		   join workspaces w on w.id = c.workspace_id
		   join memberships mem on mem.workspace_id = c.workspace_id and mem.user_id = $1 and `+presentMem+`
		   left join channel_members cm on cm.channel_id = c.id and cm.user_id = $1
		  where m.deleted_at is null and m.user_id is distinct from $1
		    and (m.thread_root is null or m.also_in_room)
		    and c.archived_at is null
		    and `+access.InSQL+`
		    and coalesce(cm.notify, 'all') <> 'nothing'
		    and m.created_at > greatest(coalesce(cm.last_read_at, mem.created_at), $2)
		    and m.created_at < now() - $3::interval
		  group by w.name, w.slug, c.id, c.name, c.kind, w.notify_detail
		  order by w.name, count(*) desc limit 40`, userID, since, digestSettle.String())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var rooms []waiting
	for rows.Next() {
		var w waiting
		var slug, kind, floor string
		var id int64
		if err := rows.Scan(&w.Workspace, &slug, &id, &w.Room, &kind, &floor, &w.Count); err != nil {
			return nil, err
		}
		w.DM, w.URL = kind == "dm", link("/w/"+slug+"/c/"+itoa(id))
		// the day's letter never said what was said; where it was said is
		// what the most private choice keeps out of it
		w.Hidden = strictest(detail, floor, instance.notifyDetail) == detailHidden
		rooms = append(rooms, w)
	}
	return rooms, rows.Err()
}
