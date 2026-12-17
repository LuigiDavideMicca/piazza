package api

import (
	"bytes"
	"context"
	"errors"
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
	if err := putFile(context.Background(), uploads, key, []byte("plain")); err != nil {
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

// what the security log said of files at rest since a moment, oldest first
func restLines(t *testing.T, since time.Time) []string {
	t.Helper()
	rows, err := db.DB.Query(`select kind, target from security_events where kind like 'files.%' and at >= $1 order by id`, since)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var kind, target string
		rows.Scan(&kind, &target)
		out = append(out, kind+" "+target)
	}
	return out
}

// Sealing turned on, its pass through, a new key and its pass, and files
// kept plain again: each is one line of the security log, said once however
// many times the app starts in between. Then `piazza unseal-files` writes
// every file back as it came and keeps the words readable, and nothing kept
// needs the key any more.
func TestAtRestTheLogSaysWhatSealsAndUnsealFilesGoesBack(t *testing.T) {
	openForLog(t)
	useStore(t)
	ctx := context.Background()
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()
	w.exec(`delete from files_at_rest`)
	var since time.Time
	db.DB.QueryRow(`select now()`).Scan(&since)
	plainStore := store
	was := live().fileSearch
	live().fileSearch = true
	defer func() { live().fileSearch = was }()

	owner := w.user("Olga", false)
	ws := w.id(`insert into workspaces (slug, name) values ($1, 'Back') returning id`, "back-"+randomHex(4))
	w.wss = append(w.wss, ws)
	w.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner')`, ws, owner)
	room := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'general', 'general', 'public') returning id`, ws)
	msg := w.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'here') returning id`, room, owner)
	attachment, avatar := randomHex(16), randomHex(16)
	body := bytes.Repeat([]byte("minutes of the meeting "), 3000)
	w.exec(`insert into attachments (id, message_id, channel_id, user_id, filename, mime, bytes, words) values ($1, $2, $3, $4, 'm.txt', 'text/plain', $5, 'done')`,
		attachment, msg, room, owner, len(body))
	w.exec(`update users set avatar = $1, avatar_type = 'image/png' where id = $2`, avatar, owner)
	want := map[string][]byte{attachment: body, "avatars/" + avatar: []byte("a face")}
	for key, b := range want {
		if _, err := plainStore.Put(ctx, key, bytes.NewReader(b), int64(len(b)), storage.PutOptions{}); err != nil {
			t.Fatal(err)
		}
	}
	w.exec(`insert into attachment_words (attachment_id, body, folded) values ($1, 'the zebra budget', search_fold('the zebra budget'))`, attachment)

	// on, and through
	first := withFileKeys(t, testDataKeyA)
	noteFilesKey(ctx, first.KeyID())
	noteFilesKey(ctx, first.KeyID())
	runPass(t)
	// a new key, a start in the middle of its pass, and through
	second := withFileKeys(t, testDataKeyB, testDataKeyA)
	noteFilesKey(ctx, second.KeyID())
	sealFilesStep(ctx)
	noteFilesKey(ctx, second.KeyID())
	runPass(t)
	lines := restLines(t, since)
	expect := []string{
		"files.sealing-on " + first.KeyID(),
		"files.sealed key " + first.KeyID() + ": ",
		"files.key-changed " + first.KeyID() + " to " + second.KeyID(),
		"files.sealed key " + second.KeyID() + ": ",
	}
	if len(lines) != len(expect) {
		t.Fatalf("the security log says %q", lines)
	}
	for i, l := range lines {
		if !strings.HasPrefix(l, expect[i]) {
			t.Errorf("line %d: %q, not %q", i, l, expect[i])
		}
	}
	if !strings.Contains(lines[3], "0 cannot be opened") || strings.Contains(lines[3], "[hidden]") {
		t.Errorf("the line of a pass through says %q", lines[3])
	}

	// not while the key still seals
	if err := UnsealFiles(io.Discard); err == nil {
		t.Fatal("unseal-files ran while DATA_KEY seals")
	}
	// the key moved to DATA_KEY_PREVIOUS: it opens, and seals nothing
	vars := map[string]string{"SESSION_SECRET": "a session secret of forty characters.....", "DATA_KEY_PREVIOUS": testDataKeyB}
	ring, _, err := sealed.Load(func(k string) string { return vars[k] })
	if err != nil {
		t.Fatal(err)
	}
	prev := sealed.Ring()
	sealed.Use(ring)
	defer sealed.Use(prev)
	store = storage.Sealed(store, ring.Files())
	startSealFiles()
	var out bytes.Buffer
	if err := UnsealFiles(&out); err != nil {
		t.Fatalf("unseal-files: %v\n%s", err, out.String())
	}
	if !strings.Contains(out.String(), "nothing kept here needs DATA_KEY") {
		t.Errorf("unseal-files said %s", out.String())
	}
	// every file as it came, read by a store that has no key at all
	bare := storage.Sealed(storage.Raw(store), (&sealed.Keyring{}).Files())
	for key, b := range want {
		if _, isSealed, _ := storage.Form(ctx, bare, key); isSealed {
			t.Errorf("%s is still sealed", key)
		}
		o, err := bare.Open(ctx, key)
		if err != nil {
			t.Fatalf("%s: %v", key, err)
		}
		got, _ := io.ReadAll(o)
		o.Close()
		if !bytes.Equal(got, b) {
			t.Errorf("%s does not read as it was sent", key)
		}
	}
	var words, folded string
	var gramsKey *string
	db.DB.QueryRow(`select body, folded, grams_key from attachment_words where attachment_id = $1`, attachment).Scan(&words, &folded, &gramsKey)
	if words != "the zebra budget" || folded == "" || gramsKey != nil {
		t.Errorf("the words are not readable again: %q %q %v", words, folded, gramsKey)
	}
	lines = restLines(t, since)
	if len(lines) != 6 || lines[4] != "files.sealing-off " || !strings.HasPrefix(lines[5], "files.unsealed 2 files opened, 1 words opened, 0 cannot be opened") {
		t.Errorf("the security log says %q", lines)
	}
	// a second run finds nothing to do
	out.Reset()
	if err := UnsealFiles(&out); err != nil || !strings.Contains(out.String(), "0 files written back as they came, 2 were already") {
		t.Errorf("a second run: %v %s", err, out.String())
	}
}

// I8 of the attack round, what 0.9 can do for the files 0.8 kept: a member's
// file that begins as a sealed file does, on a server with no DATA_KEY, is
// left out of the workspace's export - counted, and named in the log as what
// it likely is - and the rest of the export is written
func TestAnExportLeavesOutAFileThatOnlyLooksSealed(t *testing.T) {
	openForLog(t)
	useStore(t)
	ctx := context.Background()
	was := sealed.Ring()
	defer sealed.Use(was)
	src, _ := sealed.SessionSecret("a session secret of forty characters.....")
	ring, _ := sealed.New(src)
	sealed.Use(ring)
	store = storage.Sealed(store, ring.Files())

	w := &world{t: t, ctx: ctx}
	defer w.cleanup()
	owner := w.user("Olga", false)
	ws := w.id(`insert into workspaces (slug, name) values ($1, 'Looks') returning id`, "looks-"+randomHex(4))
	w.wss = append(w.wss, ws)
	w.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner')`, ws, owner)
	room := w.id(`insert into channels (workspace_id, slug, name, kind, created_by) values ($1, 'general', 'general', 'public', $2) returning id`, ws, owner)
	msg := w.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'two files') returning id`, room, owner)
	// as 0.8 kept it: the bytes as they came, the sealed head and all
	odd, fine := randomHex(16), randomHex(16)
	if _, err := storage.Raw(store).Put(ctx, odd, strings.NewReader("\x89PZF\r\n\x1a\n\x01abcd and then some text"), -1, storage.PutOptions{}); err != nil {
		t.Fatal(err)
	}
	if err := putFile(ctx, uploads, fine, []byte("an ordinary file")); err != nil {
		t.Fatal(err)
	}
	if _, err := openFile(ctx, uploads, odd); !errors.Is(err, storage.ErrLooksSealed) || !errors.Is(err, sealed.ErrUnknownKey) {
		t.Fatalf("the odd file opens as %v", err)
	}
	for _, key := range []string{odd, fine} {
		w.exec(`insert into attachments (id, message_id, channel_id, user_id, filename, mime, bytes) values ($1, $2, $3, $4, 'f.txt', 'text/plain', 10)`, key, msg, room, owner)
	}
	var last TransferProgress
	var out bytes.Buffer
	if err := writeWorkspaceArchive(ctx, &out, ws, func(p TransferProgress) { last = p }); err != nil {
		t.Fatalf("the export failed on one file: %v", err)
	}
	if last.Unreadable != 1 || last.Files != 1 {
		t.Errorf("%+v: one file left out and one written, expected", last)
	}
	if !bytes.Contains(out.Bytes(), []byte("files/"+fine)) || bytes.Contains(out.Bytes(), []byte("files/"+odd)) {
		t.Error("the archive does not hold what it should")
	}
}
