package api

import (
	"context"
	"database/sql"
	"strings"
	"testing"
	"time"

	"piazza/db"
	"piazza/query"
)

// Against a database, as the transfers' tests are:
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run FileWords -v

func TestFileWordsAreFoundByWhoeverMayReadTheRoomAndNobodyElse(t *testing.T) {
	fileWordsAreFound(t, false)
}

// the same, with the files sealed: the words are kept sealed and found by
// their blind numbers, by the same people and nobody else
func TestFileWordsSealedAreFoundByWhoeverMayReadTheRoomAndNobodyElse(t *testing.T) {
	fileWordsAreFound(t, true)
}

func fileWordsAreFound(t *testing.T, sealing bool) {
	openForLog(t)
	ctx := context.Background()
	useStore(t)
	if sealing {
		withFileKeys(t, testDataKeyA)
	}
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()
	was := live().fileSearch
	live().fileSearch = true
	defer func() { live().fileSearch = was }()

	owner, member, guest := w.user("Olga", false), w.user("Marco", false), w.user("Gina", false)
	ws := w.id(`insert into workspaces (slug, name) values ($1, 'Words') returning id`, "words-"+randomHex(4))
	w.wss = append(w.wss, ws)
	w.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'member'), ($1, $4, 'guest')`, ws, owner, member, guest)
	general := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'general', 'general', 'public') returning id`, ws)
	vault := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'vault', 'vault', 'private') returning id`, ws)
	w.exec(`insert into channel_members (channel_id, user_id) values ($1, $2)`, vault, owner)

	file := func(channel int64, name, body string) (string, int64) {
		msg := w.id(`insert into messages (channel_id, user_id, body) values ($1, $2, '') returning id`, channel, owner)
		stored, err := uploads.SaveReaderContext(ctx, name, strings.NewReader(body), 1<<20)
		if err != nil {
			t.Fatal(err)
		}
		w.exec(`insert into attachments (id, message_id, channel_id, user_id, filename, mime, bytes, words) values ($1, $2, $3, $4, $5, $6, $7, $8)`,
			stored.Key, msg, channel, owner, stored.Name, stored.Type, stored.Size, wordsState(stored.Name, stored.Type))
		if err := readWords(ctx, stored.Key); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		return stored.Key, msg
	}
	state := func(id string) string {
		var s string
		db.DB.QueryRow(`select words from attachments where id = $1`, id).Scan(&s)
		return s
	}
	find := func(user int64, role, q string) []FileEntry {
		t.Helper()
		a := searchAsk{query.Ask{Workspace: ws, User: user, Role: role, Query: query.Parse(q), At: time.Now(), Limit: searchPage + 1}}
		if err := a.folds(ctx); err != nil {
			t.Fatal(err)
		}
		files, err := filesByWords(ctx, &a)
		if err != nil {
			t.Fatal(err)
		}
		return files
	}

	secret, secretMsg := file(vault, "plan.txt", "The xylophone budget for next year.\n\nKyoto and 東京都の予算, line after line of it.")
	open, _ := file(general, "notes.md", "# Minutes\nThe quarterly invoice is late again. La relazione è già pronta.")
	pic, _ := file(general, "photo.png", "\x89PNG\r\n\x1a\n not words")
	broken, _ := file(general, "report.pdf", "%PDF-1.4 this is not a pdf")
	locked, _ := file(general, "locked.pdf", "%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R /Encrypt 2 0 R >>")
	if state(secret) != "done" || state(open) != "done" || state(pic) != "none" || state(broken) != "none" || state(locked) != "none" {
		t.Fatalf("states: %s %s %s %s %s", state(secret), state(open), state(pic), state(broken), state(locked))
	}
	if sealing {
		var body, folded string
		var key sql.NullString
		db.DB.QueryRow(`select body, folded, grams_key from attachment_words where attachment_id = $1`, secret).Scan(&body, &folded, &key)
		if !strings.HasPrefix(body, "enc:v1:") || strings.Contains(body, "xylophone") || folded != "" || !key.Valid {
			t.Fatalf("the words are kept as they were read: %.40q %.40q %v", body, folded, key)
		}
	}

	got := find(owner, "owner", "xylophone")
	if len(got) != 1 || got[0].File.ID != secret || !strings.Contains(got[0].Snippet, "xylophone budget") {
		t.Fatalf("the owner, in the vault: %+v", got)
	}
	if got := find(owner, "owner", "東京都の予算"); len(got) != 1 {
		t.Errorf("a Japanese phrase: %d", len(got))
	}
	if got := find(owner, "owner", "XYLOPHONE kyoto"); len(got) != 1 {
		t.Errorf("two words, in another case: %d", len(got))
	}
	if got := find(owner, "owner", "xylophone nowhere"); len(got) != 0 {
		t.Errorf("a word that is not there: %d", len(got))
	}
	if got := find(member, "member", "xylophone"); len(got) != 0 {
		t.Errorf("a member outside the private room found its file")
	}
	if got := find(guest, "guest", "quarterly invoice"); len(got) != 0 {
		t.Errorf("a guest outside a public room found its file")
	}
	if got := find(member, "member", "quarterly invoice"); len(got) != 1 || got[0].File.ID != open {
		t.Errorf("a member, in a public room: %+v", got)
	}
	// typed without its accents, a word is found with them
	if got := find(member, "member", "gia pronta"); len(got) != 1 || got[0].File.ID != open {
		t.Errorf("words without their accents: %+v", got)
	}

	// a message deleted takes its files out of search; the row goes with the file
	w.exec(`update messages set deleted_at = now() where id = $1`, secretMsg)
	if got := find(owner, "owner", "xylophone"); len(got) != 0 {
		t.Errorf("a deleted message's file was found")
	}
	w.exec(`delete from attachments where id = $1`, secret)
	var left int
	db.DB.QueryRow(`select count(*) from attachment_words where attachment_id = $1`, secret).Scan(&left)
	if left != 0 {
		t.Errorf("the words outlived their file")
	}

	// turned off: nothing is found, and the words are forgotten and wait
	live().fileSearch = false
	if got := find(member, "member", "quarterly"); len(got) != 0 {
		t.Errorf("FILE_SEARCH=off still finds files")
	}
	forgetWords()
	db.DB.QueryRow(`select count(*) from attachment_words where attachment_id = $1`, open).Scan(&left)
	if left != 0 || state(open) != "" {
		t.Errorf("FILE_SEARCH=off kept the words: %d, %q", left, state(open))
	}
}

func TestASnippetIsThePieceAroundTheFirstTerm(t *testing.T) {
	body := strings.Repeat("filler words here ", 20) + "the Quarterly budget\nis late " + strings.Repeat("and more ", 40)
	s := snippetOf(body, []string{"quarterly"})
	if !strings.HasPrefix(s, "…") || !strings.HasSuffix(s, "…") || !strings.Contains(s, "the Quarterly budget is late") {
		t.Errorf("%q", s)
	}
	if s := snippetOf("short words", []string{"absent"}); s != "short words" {
		t.Errorf("%q", s)
	}
	if s := snippetOf("préambule: 東京都の予算", []string{"予算"}); s != "préambule: 東京都の予算" {
		t.Errorf("%q", s)
	}
}
