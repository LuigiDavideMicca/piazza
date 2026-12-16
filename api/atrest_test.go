package api

import (
	"bytes"
	"context"
	"io"
	"strings"
	"testing"
	"time"

	"piazza/db"
	"piazza/query"
	"piazza/sealed"
	"piazza/storage"
)

// Against a database, as the transfers' tests are:
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run AtRest -v

const (
	testDataKeyA = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"
	testDataKeyB = "ffeeddccbbaa99887766554433221100ffeeddccbbaa99887766554433221100"
)

// withFileKeys gives this process a keyring of DATA_KEYs, and puts the
// store useStore made behind it, for the length of the test
func withFileKeys(t *testing.T, current string, previous ...string) *sealed.Files {
	t.Helper()
	vars := map[string]string{"DATA_KEY": current, "DATA_KEY_PREVIOUS": strings.Join(previous, ",")}
	ring, _, err := sealed.Load(func(k string) string { return vars[k] })
	if err != nil {
		t.Fatal(err)
	}
	was := sealed.Ring()
	sealed.Use(ring)
	t.Cleanup(func() { sealed.Use(was) })
	store = storage.Sealed(store, ring.Files())
	return ring.Files()
}

// runPass runs the pass as the queue would, a batch after another, to its end
func runPass(t *testing.T) {
	t.Helper()
	for i := 0; i < 10_000; i++ {
		area, _, err := sealFilesStep(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		if area == "" {
			return
		}
	}
	t.Fatal("the pass does not end")
}

func readAll(t *testing.T, key string) []byte {
	t.Helper()
	o, err := store.Open(context.Background(), key)
	if err != nil {
		t.Fatalf("open %s: %v", key, err)
	}
	defer o.Close()
	b, err := io.ReadAll(o)
	if err != nil {
		t.Fatalf("read %s: %v", key, err)
	}
	return b
}

// An instance that kept its files as they came sets a DATA_KEY: every kind
// of file is read as it was all along, the pass seals each, and then they
// read the same. A new key seals them again; the old one can then go.
func TestAtRestThePassSealsWhatWasKeptAndSealsItAgainForANewKey(t *testing.T) {
	openForLog(t)
	useStore(t)
	ctx := context.Background()
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()
	w.exec(`delete from files_at_rest`)
	plainStore := store

	owner := w.user("Olga", false)
	ws := w.id(`insert into workspaces (slug, name) values ($1, 'Rest') returning id`, "rest-"+randomHex(4))
	w.wss = append(w.wss, ws)
	w.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner')`, ws, owner)
	room := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'general', 'general', 'public') returning id`, ws)
	msg := w.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'here') returning id`, room, owner)

	put := func(key string, body []byte) {
		if _, err := plainStore.Put(ctx, key, bytes.NewReader(body), int64(len(body)), storage.PutOptions{}); err != nil {
			t.Fatal(err)
		}
	}
	pictureBytes := bytes.Repeat([]byte("a picture that is not one "), 4000)
	attachment, avatar, emojiKey, held := randomHex(16), randomHex(16), randomHex(16), randomHex(16)
	w.exec(`insert into attachments (id, message_id, channel_id, user_id, filename, mime, bytes, thumb) values ($1, $2, $3, $4, 'p.png', 'image/png', $5, 'image/png')`,
		attachment, msg, room, owner, len(pictureBytes))
	put(attachment, pictureBytes)
	put("thumbs/"+attachment+".640", []byte("the larger copy"))
	put("thumbs/"+attachment+".160", []byte("the smaller copy"))
	w.exec(`update users set avatar = $1, avatar_type = 'image/png' where id = $2`, avatar, owner)
	put("avatars/"+avatar, []byte("a face"))
	w.exec(`insert into custom_emoji (workspace_id, name, key, type, created_by) values ($1, 'party', $2, 'image/png', $3)`, ws, emojiKey, owner)
	put("emoji/"+emojiKey, []byte("an emoji"))
	heldMsg := w.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'held') returning id`, room, owner)
	w.exec(`insert into held_messages (message_id, workspace_id, channel_id, user_id, body, said_at) values ($1, $2, $3, $4, 'held', now())`, heldMsg, ws, room, owner)
	w.exec(`insert into held_files (id, message_id, filename, mime, bytes) values ($1, $2, 'kept.txt', 'text/plain', 4)`, held, heldMsg)
	put(held, []byte("kept"))
	// a file whose row goes while the pass is on it: it is not brought back
	gone := randomHex(16)
	w.exec(`insert into attachments (id, message_id, channel_id, user_id, filename, mime, bytes) values ($1, $2, $3, $4, 'g.txt', 'text/plain', 4)`, gone, msg, room, owner)
	put(gone, []byte("gone"))
	beforeReseal = func(key string) {
		if key == gone {
			w.exec(`delete from attachments where id = $1`, gone)
			plainStore.Delete(ctx, gone)
		}
	}
	defer func() { beforeReseal = nil }()

	want := map[string][]byte{
		attachment: pictureBytes, "thumbs/" + attachment + ".640": []byte("the larger copy"),
		"thumbs/" + attachment + ".160": []byte("the smaller copy"), "avatars/" + avatar: []byte("a face"),
		"emoji/" + emojiKey: []byte("an emoji"), held: []byte("kept"),
	}

	first := withFileKeys(t, testDataKeyA)
	for key, body := range want {
		if !bytes.Equal(readAll(t, key), body) {
			t.Fatalf("%s does not read as it was kept before the key was set", key)
		}
	}
	report, err := restReport(ctx)
	if err != nil || !report.Sealing || len(report.Pending) != len(restOrder) {
		t.Fatalf("before the pass: %+v %v", report, err)
	}
	runPass(t)
	for key, body := range want {
		id, isSealed, err := storage.Form(ctx, store, key)
		if err != nil || !isSealed || id != first.KeyID() {
			t.Fatalf("%s after the pass: %q %v %v", key, id, isSealed, err)
		}
		if !bytes.Equal(readAll(t, key), body) {
			t.Fatalf("%s does not read the same after the pass", key)
		}
	}
	if _, err := storage.Raw(store).Open(ctx, gone); err == nil {
		t.Error("a file whose row went during the pass was brought back")
	}
	report, _ = restReport(ctx)
	if len(report.Pending) != 0 || report.Sealed < int64(len(want)) {
		t.Fatalf("after the pass: %+v", report)
	}
	// a second start finds nothing to do
	if area, _, _ := sealFilesStep(ctx); area != "" {
		t.Fatalf("the pass ran again for the same key: %s", area)
	}

	// a new key, the old one kept as previous: read meanwhile, sealed again
	withFileKeys(t, testDataKeyB, testDataKeyA)
	for key, body := range want {
		if !bytes.Equal(readAll(t, key), body) {
			t.Fatalf("%s does not read under the previous key", key)
		}
	}
	runPass(t)
	report, _ = restReport(ctx)
	if len(report.Pending) != 0 || report.Resealed < int64(len(want)) {
		t.Fatalf("after the pass for the new key: %+v", report)
	}
	// the old key gone: everything still reads
	withFileKeys(t, testDataKeyB)
	for key, body := range want {
		if !bytes.Equal(readAll(t, key), body) {
			t.Fatalf("%s needs the old key after the pass", key)
		}
	}
}

// What the words of a file were before files were sealed is found as it
// was, and the pass seals it: found the same after, by its blind numbers;
// and a word whose pairs the file holds without holding the word is not
// found, though the index says it may be.
func TestAtRestTheWordsOfFilesAreSealedAndStillFound(t *testing.T) {
	openForLog(t)
	useStore(t)
	ctx := context.Background()
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()
	w.exec(`delete from files_at_rest`)
	was := live().fileSearch
	live().fileSearch = true
	defer func() { live().fileSearch = was }()

	owner := w.user("Olga", false)
	ws := w.id(`insert into workspaces (slug, name) values ($1, 'Rest words') returning id`, "restw-"+randomHex(4))
	w.wss = append(w.wss, ws)
	w.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner')`, ws, owner)
	room := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'general', 'general', 'public') returning id`, ws)
	msg := w.id(`insert into messages (channel_id, user_id, body) values ($1, $2, '') returning id`, room, owner)
	id := randomHex(16)
	w.exec(`insert into attachments (id, message_id, channel_id, user_id, filename, mime, bytes, words) values ($1, $2, $3, $4, 'n.txt', 'text/plain', 10, 'done')`, id, msg, room, owner)
	text := "Minutes: the zebra abc bcd budget, Straße und Grüße, perché città"
	// as 0044 kept it
	w.exec(`insert into attachment_words (attachment_id, body, folded) values ($1, $2, search_fold($2))`, id, text)

	find := func(q string) []FileEntry {
		t.Helper()
		a := searchAsk{query.Ask{Workspace: ws, User: owner, Role: "owner", Query: query.Parse(q), At: time.Now(), Limit: searchPage + 1}}
		if err := a.folds(ctx); err != nil {
			t.Fatal(err)
		}
		files, err := filesByWords(ctx, &a)
		if err != nil {
			t.Fatal(err)
		}
		return files
	}
	check := func(when string) {
		t.Helper()
		if got := find("zebra budget"); len(got) != 1 || !strings.Contains(got[0].Snippet, "zebra abc") {
			t.Fatalf("%s: two words: %+v", when, got)
		}
		if got := find("STRASSE"); len(got) != 1 {
			t.Fatalf("%s: a word folded: %d", when, len(got))
		}
		// without the accents, as a hurried hand writes them
		if got := find("perche citta grusse"); len(got) != 1 {
			t.Fatalf("%s: words without their accents: %d", when, len(got))
		}
		// "abcd": every pair of it is in the file, the word is not
		if got := find("abcd"); len(got) != 0 {
			t.Fatalf("%s: a word the file does not hold was found", when)
		}
		if got := find("giraffe"); len(got) != 0 {
			t.Fatalf("%s: a word nowhere was found", when)
		}
	}

	check("kept as before")
	withFileKeys(t, testDataKeyA)
	check("before the pass, with a key")
	runPass(t)
	var body, folded, keyID string
	db.DB.QueryRow(`select body, folded, coalesce(grams_key, '') from attachment_words where attachment_id = $1`, id).Scan(&body, &folded, &keyID)
	if !sealed.Sealed(body) || strings.Contains(body, "zebra") || folded != "" || keyID == "" {
		t.Fatalf("after the pass the words are kept readable: %.30q %.30q %q", body, folded, keyID)
	}
	var grams string
	db.DB.QueryRow(`select grams::text from attachment_words where attachment_id = $1`, id).Scan(&grams)
	var plainGrams string
	db.DB.QueryRow(`select search_grams($1)::text`, text).Scan(&plainGrams)
	if grams == "" || grams == plainGrams || strings.Contains(grams, "7a65") {
		t.Fatalf("the index keeps the grams themselves: %.60s", grams)
	}
	check("sealed")

	// a new key: found under the previous one while the pass is not done,
	// and under the new one after
	withFileKeys(t, testDataKeyB, testDataKeyA)
	check("a new key, before the pass")
	runPass(t)
	check("a new key, after the pass")
	withFileKeys(t, testDataKeyB)
	check("the old key gone")
}

// the pass and what it reports do nothing, and say nothing is sealed,
// on an instance without a DATA_KEY
func TestAtRestWithoutADataKeyNothingIsSealed(t *testing.T) {
	openForLog(t)
	useStore(t)
	was := sealed.Ring()
	defer sealed.Use(was)
	src, _ := sealed.SessionSecret("a session secret of forty characters.....")
	ring, _ := sealed.New(src)
	sealed.Use(ring)
	store = storage.Sealed(store, ring.Files())
	if area, _, err := sealFilesStep(context.Background()); area != "" || err != nil {
		t.Fatalf("the pass ran without a DATA_KEY: %q %v", area, err)
	}
	report, err := restReport(context.Background())
	if err != nil || report.Sealing || report.KeyID != "" {
		t.Fatalf("%+v %v", report, err)
	}
	key := randomHex(16)
	if err := uploads.Put(context.Background(), key, []byte("plain")); err != nil {
		t.Fatal(err)
	}
	if _, isSealed, _ := storage.Form(context.Background(), store, key); isSealed {
		t.Fatal("a file was sealed without a DATA_KEY")
	}

	// a pass that was through for a key is through no longer once a start
	// writes files plain: the next start with the key looks at them all
	db.DB.Exec(`insert into files_at_rest (area, key_id, finished_at) values ('emoji', 'abcdef01', now()) on conflict (area) do update set finished_at = now()`)
	startSealFiles()
	var left int
	db.DB.QueryRow(`select count(*) from files_at_rest`).Scan(&left)
	if left != 0 {
		t.Fatal("a start without a DATA_KEY left a pass marked as through")
	}
}
