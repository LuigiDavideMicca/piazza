package api

import (
	"net/http"
	"net/http/httptest"

	"archive/zip"
	"bytes"
	"context"
	"database/sql"
	"encoding/base64"
	"github.com/LuigiDavideMicca/borgo"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"testing"

	"piazza/db"
	"piazza/storage"
)

// Against a database, as the security log's tests are:
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run Transfer -v

type world struct {
	t     *testing.T
	ctx   context.Context
	users []int64
	wss   []int64
}

func (w *world) user(name string, admin bool) int64 {
	var id int64
	mark := strings.ToLower(strings.ReplaceAll(name, " ", "")) + randomHex(4)
	if err := db.DB.QueryRowContext(w.ctx,
		`insert into users (email, username, display_name, hash, instance_admin) values ($1, $2, $3, '!', $4) returning id`,
		mark+"@example.test", mark, name, admin).Scan(&id); err != nil {
		w.t.Fatal(err)
	}
	w.users = append(w.users, id)
	return id
}

func (w *world) exec(q string, args ...any) {
	if _, err := db.DB.ExecContext(w.ctx, q, args...); err != nil {
		w.t.Fatalf("%s: %v", q, err)
	}
}

func (w *world) id(q string, args ...any) int64 {
	var id int64
	if err := db.DB.QueryRowContext(w.ctx, q, args...).Scan(&id); err != nil {
		w.t.Fatalf("%s: %v", q, err)
	}
	return id
}

func (w *world) cleanup() {
	for _, id := range w.wss {
		deleteWorkspace(w.ctx, id)
	}
	for _, id := range w.users {
		db.DB.ExecContext(w.ctx, `delete from users where id = $1`, id)
	}
}

// what a workspace holds, as words that can be compared across two of them
func holdings(t *testing.T, workspaceID int64) []string {
	var out []string
	rows, err := db.DB.Query(
		`select c.slug || '|' || c.kind || '|' || coalesce(m.body, '') || '|' || coalesce(u.display_name, '-') || '|' ||
		        (m.thread_root is not null)::text || '|' || m.also_in_room::text || '|' ||
		        (select count(*) from reactions r where r.message_id = m.id)::text || '|' ||
		        (select count(*) from message_edits e where e.message_id = m.id)::text || '|' ||
		        coalesce((select string_agg(a.filename || ':' || a.bytes, ',') from attachments a where a.message_id = m.id), '') || '|' ||
		        coalesce((select string_agg(o.label || '=' || (select count(*) from poll_votes v where v.option_id = o.id), ',' order by o.position) from poll_options o where o.message_id = m.id), '') || '|' ||
		        (m.pinned_at is not null)::text
		   from messages m join channels c on c.id = m.channel_id left join users u on u.id = m.user_id
		  where c.workspace_id = $1 and m.deleted_at is null`, workspaceID)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var s string
		rows.Scan(&s)
		out = append(out, s)
	}
	sort.Strings(out)
	return out
}

// the files on a disk of the test's own, or - with STORAGE=s3 set - in the
// bucket the S3_ settings name, so the same round trip runs on both
func useStore(t *testing.T) {
	transferRoot = t.TempDir()
	if os.Getenv("STORAGE") != "s3" {
		disk, err := storage.New(storage.Settings{Dir: t.TempDir()})
		if err != nil {
			t.Fatal(err)
		}
		store = disk
	}
}

func importInto(t *testing.T, w *world, kind, path string, by int64) (*TransferReport, int64, error) {
	address := "imp-" + randomHex(4)
	tr, err := newTransfer(w.ctx, db.DB, kind, by, 0, "running", address, "Imported", 0)
	if err != nil {
		t.Fatal(err)
	}
	defer db.DB.Exec(`delete from transfers where id = $1`, tr.ID)
	task := &importTask{id: tr.ID, kind: kind, userID: by, address: address, name: "Imported"}
	report, err := task.run(w.ctx, path)
	if err != nil {
		return nil, 0, err
	}
	ws := w.id(`select id from workspaces where slug = $1`, address)
	w.wss = append(w.wss, ws)
	return report, ws, nil
}

func TestTransferRoundTrip(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	useStore(t)
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()

	owner, member, guest := w.user("Olga", true), w.user("Marco", false), w.user("Gina", false)
	ws := w.id(`insert into workspaces (slug, name) values ($1, 'Origin') returning id`, "orig-"+randomHex(4))
	w.wss = append(w.wss, ws)
	w.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'member')`, ws, owner, member)
	w.exec(`insert into memberships_away (workspace_id, user_id, role, created_at, why) values ($1, $2, 'guest', now(), 'deactivated')`, ws, guest)
	general := w.id(`insert into channels (workspace_id, slug, name, kind, created_by) values ($1, 'general', 'general', 'public', $2) returning id`, ws, owner)
	vault := w.id(`insert into channels (workspace_id, slug, name, kind, archived_at) values ($1, 'vault', 'The vault', 'private', now()) returning id`, ws)
	dm := w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, $2, $2, 'dm') returning id`, ws, "dm-1-2")
	w.exec(`insert into channel_members (channel_id, user_id) values ($1, $2), ($3, $4), ($3, $2)`, vault, member, dm, owner)

	root := w.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'the **plan**') returning id`, general, owner)
	answer := w.id(`insert into messages (channel_id, user_id, body, thread_root, also_in_room, edited_at) values ($1, $2, 'agreed', $3, true, now()) returning id`, general, member, root)
	w.exec(`insert into message_edits (message_id, body) values ($1, 'agred')`, answer)
	w.exec(`insert into reactions (message_id, user_id, emoji) values ($1, $2, '👍'), ($1, $3, '👍'), ($1, $3, '🎉')`, root, owner, member)
	// a reaction that is one of the workspace's own pictures goes and comes back with it
	pixel, _ := base64.StdEncoding.DecodeString("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=")
	parrot, err := emojiFiles.SaveReaderContext(ctx, "ourparrot", bytes.NewReader(pixel), maxEmojiBytes)
	if err != nil {
		t.Fatal(err)
	}
	w.exec(`insert into custom_emoji (workspace_id, name, key, type, created_by) values ($1, 'ourparrot', $2, $3, $4)`, ws, parrot.Key, parrot.Type, owner)
	w.exec(`insert into reactions (message_id, user_id, emoji) values ($1, $2, ':ourparrot:')`, root, member)
	w.exec(`update messages set pinned_at = now(), pinned_by = $2 where id = $1`, root, owner)
	poll := w.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'lunch?') returning id`, general, owner)
	w.exec(`insert into polls (message_id) values ($1)`, poll)
	yes := w.id(`insert into poll_options (message_id, position, label) values ($1, 0, 'yes') returning id`, poll)
	w.exec(`insert into poll_options (message_id, position, label) values ($1, 1, 'no')`, poll)
	w.exec(`insert into poll_votes (option_id, user_id) values ($1, $2)`, yes, member)
	file := w.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'the file') returning id`, general, guest)
	stored, err := uploads.SaveReaderContext(ctx, "notes.txt", strings.NewReader("hello, file"), 1<<20)
	if err != nil {
		t.Fatal(err)
	}
	w.exec(`insert into attachments (id, message_id, channel_id, user_id, filename, mime, bytes) values ($1, $2, $3, $4, $5, $6, $7)`,
		stored.Key, file, general, guest, stored.Name, stored.Type, stored.Size)
	// a voice message: a webm recording, its length and its shape
	said := w.id(`insert into messages (channel_id, user_id, body) values ($1, $2, '') returning id`, general, member)
	voice, err := uploads.SaveReaderContext(ctx, "voice.webm", strings.NewReader("\x1a\x45\xdf\xa3 not much of a recording"), 1<<20)
	if err != nil {
		t.Fatal(err)
	}
	w.exec(`insert into attachments (id, message_id, channel_id, user_id, filename, mime, bytes, voice_ms, wave) values ($1, $2, $3, $4, $5, 'audio/webm', $6, 4200, 'AZaz09-_')`,
		voice.Key, said, general, member, voice.Name, voice.Size)
	w.exec(`insert into messages (channel_id, user_id, body) values ($1, $2, 'xylophone in the vault')`, vault, member)
	w.exec(`insert into messages (channel_id, user_id, body) values ($1, $2, 'only between the two of us')`, dm, owner)

	path := filepath.Join(t.TempDir(), "export.zip")
	f, _ := os.Create(path)
	if err := writeWorkspaceArchive(ctx, f, ws, nil); err != nil {
		t.Fatal(err)
	}
	f.Close()
	zr, err := zip.OpenReader(path)
	if err != nil {
		t.Fatal(err)
	}
	var whole strings.Builder
	for _, e := range zr.File {
		rc, _ := e.Open()
		raw, _ := io.ReadAll(rc)
		rc.Close()
		whole.Write(raw)
	}
	zr.Close()
	if strings.Contains(whole.String(), "between the two of us") {
		t.Error("a conversation face to face is in the owner's export")
	}
	if !strings.Contains(whole.String(), "xylophone") || !strings.Contains(whole.String(), "hello, file") {
		t.Error("a private room the owner is not in, or a file, is missing from the export")
	}

	// an instance admin's import: the same people, the same words
	report, copy, err := importInto(t, w, "import", path, owner)
	if err != nil {
		t.Fatal(err)
	}
	if report.Rooms != 2 || report.Messages != 6 || report.Files != 2 || report.Matched != 3 || report.Placeholders != 0 {
		t.Errorf("the report: %+v", report)
	}
	before, after := holdings(t, ws), holdings(t, copy)
	if strings.Join(before[:0], "") != "" || len(before) != 7 || len(after) != 6 {
		t.Fatalf("before %d, after %d:\n%s\n---\n%s", len(before), len(after), strings.Join(before, "\n"), strings.Join(after, "\n"))
	}
	var withoutDM []string
	for _, line := range before {
		if !strings.Contains(line, "|dm|") {
			withoutDM = append(withoutDM, line)
		}
	}
	if strings.Join(withoutDM, "\n") != strings.Join(after, "\n") {
		t.Errorf("what came back differs:\n%s\n---\n%s", strings.Join(withoutDM, "\n"), strings.Join(after, "\n"))
	}
	var parrots int
	db.DB.QueryRow(`select count(*) from reactions r join messages m on m.id = r.message_id join channels c on c.id = m.channel_id
	                 where c.workspace_id = $1 and r.emoji = ':ourparrot:'`, copy).Scan(&parrots)
	if parrots != 1 {
		t.Errorf("the workspace's own picture as a reaction came back %d times", parrots)
	}
	// the voice message is still one, played as the sound it is
	var voiceMime, wave string
	var voiceMs int
	db.DB.QueryRow(`select a.mime, a.voice_ms, a.wave from attachments a join channels c on c.id = a.channel_id
	                 where c.workspace_id = $1 and a.voice_ms is not null`, copy).Scan(&voiceMime, &voiceMs, &wave)
	if voiceMime != "audio/webm" || voiceMs != 4200 || wave != "AZaz09-_" {
		t.Errorf("the voice message came back as %q, %d ms, %q", voiceMime, voiceMs, wave)
	}
	var awayWhy string
	db.DB.QueryRow(`select why from memberships_away where workspace_id = $1 and user_id = $2`, copy, guest).Scan(&awayWhy)
	var inVault bool
	db.DB.QueryRow(`select exists (select 1 from channel_members cm join channels c on c.id = cm.channel_id where c.workspace_id = $1 and c.slug = 'vault' and cm.user_id = $2)`, copy, member).Scan(&inVault)
	if awayWhy != "deactivated" || !inVault {
		t.Errorf("the deactivated guest is %q, and the vault's member is in it: %v", awayWhy, inVault)
	}

	// somebody who is not an instance admin: everybody else is a placeholder
	was := live().workspaceImport
	live().workspaceImport = "creators"
	defer func() { live().workspaceImport = was }()
	report, other, err := importInto(t, w, "import", path, member)
	if err != nil {
		t.Fatal(err)
	}
	if report.Matched != 1 || report.Placeholders != 2 {
		t.Errorf("a creator's import found accounts it should not: %+v", report)
	}
	var stranger bool
	db.DB.QueryRow(`select exists (select 1 from memberships where workspace_id = $1 and user_id = $2)`, other, owner).Scan(&stranger)
	if stranger {
		t.Error("a creator's import put somebody else's account into the workspace")
	}
	placeholder := w.id(`select a.user_id from memberships_away a join users u on u.id = a.user_id
	                     where a.workspace_id = $1 and a.why = 'unclaimed' and u.display_name = 'Olga'`, other)
	// claimed: what it wrote is the claimer's, and it is gone
	claimer := w.user("Olga again", false)
	tx, _ := db.DB.BeginTx(ctx, nil)
	if err := mergePlaceholder(ctx, tx, placeholder, claimer, other); err != nil {
		t.Fatal(err)
	}
	tx.Commit()
	var mine, left int
	db.DB.QueryRow(`select count(*) from messages m join channels c on c.id = m.channel_id where c.workspace_id = $1 and m.user_id = $2`, other, claimer).Scan(&mine)
	db.DB.QueryRow(`select count(*) from users where id = $1`, placeholder).Scan(&left)
	if mine != 2 || left != 0 {
		t.Errorf("the claimer holds %d messages, and the placeholder is still there %d times", mine, left)
	}

	// an archive that is not one: nothing is kept
	bad := filepath.Join(t.TempDir(), "bad.zip")
	os.WriteFile(bad, []byte("not a zip"), 0o600)
	if _, _, err := importInto(t, w, "import", bad, owner); err == nil || !strings.Contains(err.Error(), "not a zip") {
		t.Errorf("a file that is not a zip: %v", err)
	}
}

func TestTransferFromSlack(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	useStore(t)
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()
	admin := w.user("Importer", true)

	path := filepath.Join(t.TempDir(), "slack.zip")
	f, _ := os.Create(path)
	zw := zip.NewWriter(f)
	root := filepath.Join("..", "archive", "testdata", "slack")
	filepath.Walk(root, func(p string, info os.FileInfo, err error) error {
		if err != nil || info.IsDir() {
			return err
		}
		rel, _ := filepath.Rel(root, p)
		e, _ := zw.Create(filepath.ToSlash(rel))
		raw, _ := os.ReadFile(p)
		e.Write(raw)
		return nil
	})
	zw.Close()
	f.Close()

	report, ws, err := importInto(t, w, "slack", path, admin)
	if err != nil {
		t.Fatal(err)
	}
	if report.Rooms != 5 || report.Messages != 12 || report.Placeholders != 6 {
		t.Errorf("the report: %+v", report)
	}
	var body string
	db.DB.QueryRow(`select m.body from messages m join channels c on c.id = m.channel_id where c.workspace_id = $1 and m.body like 'Welcome%'`, ws).Scan(&body)
	if !strings.HasPrefix(body, "Welcome @bruno") || !strings.Contains(body, "#random") {
		t.Errorf("a mention and a channel link: %q", body)
	}
	var dms, answers int
	db.DB.QueryRow(`select count(*) from channels where workspace_id = $1 and kind = 'dm'`, ws).Scan(&dms)
	db.DB.QueryRow(`select count(*) from messages m join channels c on c.id = m.channel_id where c.workspace_id = $1 and m.thread_root is not null`, ws).Scan(&answers)
	if dms != 2 || answers != 2 {
		t.Errorf("%d conversations and %d answers in threads; want 2 and 2", dms, answers)
	}
	codes := map[string]int{}
	for _, s := range report.Skipped {
		codes[s.Code] = s.Count
	}
	if codes["slack-files"] != 1 || codes["thread-missing"] != 1 || codes["slack-notices"] != 1 {
		t.Errorf("what was left out: %v", report.Skipped)
	}
}

// What the identity provider decided goes with the workspace and comes back:
// the rules, the owner's word, what it gave whom, the people and groups it
// holds over SCIM under the provider's ids. A SCIM token does not: neither
// it nor its hash is in the archive, and the report says it is to be made
// again.
func TestTransferCarriesTheDirectory(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	useStore(t)
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()

	owner, member := w.user("Olga", true), w.user("Marco", false)
	ws := w.id(`insert into workspaces (slug, name, directory_decides) values ($1, 'Origin', true) returning id`, "dirx-"+randomHex(4))
	w.wss = append(w.wss, ws)
	w.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'member')`, ws, owner, member)
	general := w.id(`insert into channels (workspace_id, slug, name, kind, created_by) values ($1, 'general', 'general', 'public', $2) returning id`, ws, owner)
	w.exec(`insert into channel_members (channel_id, user_id) values ($1, $2)`, general, member)
	group := w.id(`insert into user_groups (workspace_id, handle, name, created_by) values ($1, 'engineering', 'Engineering', $2) returning id`, ws, owner)
	w.exec(`insert into user_group_members (group_id, user_id) values ($1, $2)`, group, member)
	w.exec(`insert into directory_rules (workspace_id, group_name, role, rooms, created_by) values ($1, 'Engineering', 'member', $2, $3), ($1, 'Readers', null, '{}', $3)`,
		ws, []int64{general}, owner)
	w.exec(`insert into directory_roles (workspace_id, user_id, role) values ($1, $2, 'member')`, ws, member)
	w.exec(`insert into directory_rooms (channel_id, user_id) values ($1, $2)`, general, member)
	personID, groupID := randomHex(16), randomHex(16)
	w.exec(`insert into scim_users (workspace_id, id, user_id, external_id, user_name, email, given_name, family_name, display_name, active, made)
	        values ($1, $2, $3, 'okta-00u1', 'marco@example.test', 'marco@example.test', 'Marco', 'Rossi', 'Marco R.', true, false)`, ws, personID, member)
	w.exec(`insert into scim_groups (workspace_id, id, group_id, external_id, display_name) values ($1, $2, $3, 'okta-00g1', 'Engineering')`, ws, groupID, group)
	tokenHash := "c0ffee" + randomHex(29)
	w.exec(`insert into scim_tokens (workspace_id, token_hash, created_by) values ($1, $2, $3)`, ws, tokenHash, owner)

	path := filepath.Join(t.TempDir(), "export.zip")
	f, _ := os.Create(path)
	if err := writeWorkspaceArchive(ctx, f, ws, nil); err != nil {
		t.Fatal(err)
	}
	f.Close()
	zr, err := zip.OpenReader(path)
	if err != nil {
		t.Fatal(err)
	}
	var whole strings.Builder
	for _, e := range zr.File {
		rc, _ := e.Open()
		raw, _ := io.ReadAll(rc)
		rc.Close()
		whole.Write(raw)
	}
	zr.Close()
	if strings.Contains(whole.String(), tokenHash) {
		t.Fatal("a SCIM token's hash is in the export")
	}
	if !strings.Contains(whole.String(), personID) || !strings.Contains(whole.String(), `"scimTokens": 1`) {
		t.Errorf("the export does not carry the directory: %.400s", whole.String())
	}

	report, copy, err := importInto(t, w, "import", path, owner)
	if err != nil {
		t.Fatal(err)
	}
	var decides bool
	var rules, roles, rooms, people, groups, tokens int
	var ruleRooms, ruleBy string
	db.DB.QueryRow(`select directory_decides,
	                       (select count(*) from directory_rules where workspace_id = w.id),
	                       (select count(*) from directory_roles where workspace_id = w.id and role = 'member'),
	                       (select count(*) from directory_rooms d join channels c on c.id = d.channel_id where c.workspace_id = w.id and c.slug = 'general'),
	                       (select count(*) from scim_users s where s.workspace_id = w.id and s.id = $2 and s.external_id = 'okta-00u1' and s.active),
	                       (select count(*) from scim_groups s join user_groups g on g.id = s.group_id where s.workspace_id = w.id and s.id = $3 and g.handle = 'engineering'),
	                       (select count(*) from scim_tokens where workspace_id = w.id),
	                       (select coalesce(string_agg(c.slug, ','), '') from directory_rules r join channels c on c.id = any(r.rooms) where r.workspace_id = w.id),
	                       (select coalesce(string_agg(distinct created_by::text, ','), '') from directory_rules where workspace_id = w.id)
	                  from workspaces w where w.id = $1`, copy, personID, groupID).
		Scan(&decides, &rules, &roles, &rooms, &people, &groups, &tokens, &ruleRooms, &ruleBy)
	if !decides || rules != 2 || roles != 1 || rooms != 1 || people != 1 || groups != 1 || tokens != 0 || ruleRooms != "general" || ruleBy != strconv.FormatInt(owner, 10) {
		t.Errorf("what came back: decides %v rules %d roles %d rooms %d people %d groups %d tokens %d rule rooms %q by %q",
			decides, rules, roles, rooms, people, groups, tokens, ruleRooms, ruleBy)
	}
	saidTokens := false
	for _, s := range report.Skipped {
		saidTokens = saidTokens || (s.Code == "scim-tokens" && s.Count == 1)
	}
	if !saidTokens {
		t.Errorf("the report does not say the SCIM token is to be made again: %+v", report.Skipped)
	}

	// a provider that decided nothing writes nothing
	plain := w.id(`insert into workspaces (slug, name) values ($1, 'Plain') returning id`, "plain-"+randomHex(4))
	w.wss = append(w.wss, plain)
	if d, err := exportDirectory(ctx, plain, func(sql.NullInt64) string { return "" }); err != nil || d != nil {
		t.Errorf("a workspace without a directory exports %+v %v", d, err)
	}
}

// I2 of the attack round: a piece that arrives slowly holds no connection of
// the pool while it arrives, and a second piece of the same import is
// answered at once instead of waiting behind it
func TestASlowPieceHoldsNoConnection(t *testing.T) {
	openForLog(t)
	useStore(t)
	w := &world{t: t, ctx: context.Background()}
	defer w.cleanup()
	user := w.user("Slow Sender", false)
	if err := os.MkdirAll(transferDir(), 0o700); err != nil {
		t.Fatal(err)
	}
	tr, err := newTransfer(w.ctx, db.DB, "import", user, 0, "receiving", "slow"+randomHex(3), "Slow", 10)
	if err != nil {
		t.Fatal(err)
	}
	defer db.DB.Exec(`delete from transfers where id = $1`, tr.ID)
	f, err := os.Create(transferPath(tr.ID))
	if err != nil {
		t.Fatal(err)
	}
	f.Close()
	defer os.Remove(transferPath(tr.ID))

	body, feed := io.Pipe()
	put := func(r io.Reader) *httptest.ResponseRecorder {
		req := borgo.WithSession(httptest.NewRequest("PUT", "/api/imports/"+tr.ID+"?at=0", r), Me{UserID: user})
		req.SetPathValue("id", tr.ID)
		rec := httptest.NewRecorder()
		receiveImport(rec, req)
		return rec
	}
	done := make(chan *httptest.ResponseRecorder)
	go func() { done <- put(body) }()
	feed.Write([]byte("12345"))
	// the first half has arrived, the rest has not: nothing of the pool is held
	if inUse := db.DB.Stats().InUse; inUse != 0 {
		t.Errorf("%d connections held while a piece arrives", inUse)
	}
	if rec := put(strings.NewReader("abcdefghij")); rec.Code != http.StatusConflict {
		t.Errorf("a second piece while the first arrives: %d %s", rec.Code, rec.Body)
	}
	feed.Write([]byte("67890"))
	feed.Close()
	rec := <-done
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"bytes":10`) {
		t.Fatalf("the piece: %d %s", rec.Code, rec.Body)
	}
	got, _ := os.ReadFile(transferPath(tr.ID))
	if string(got) != "1234567890" {
		t.Errorf("the archive holds %q", got)
	}
	if left, _ := filepath.Glob(transferPath(tr.ID) + "*.piece-*"); len(left) > 0 {
		t.Errorf("pieces left behind: %v", left)
	}
}
