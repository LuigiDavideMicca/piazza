package api

import (
	"archive/zip"
	"context"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"piazza/db"
)

// Mattermost's, Discord's and Slack's exports brought in whole, against a
// database, as the round trip is:
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run 'TransferFrom|SlackFiles' -v

// zipOfFixture zips a folder of the archive package's testdata, with extra entries
func zipOfFixture(t *testing.T, dir string, extra map[string]string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), dir+".zip")
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	zw := zip.NewWriter(f)
	root := filepath.Join("..", "archive", "testdata", dir)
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
	for name, body := range extra {
		e, _ := zw.Create(name)
		e.Write([]byte(body))
	}
	zw.Close()
	f.Close()
	return path
}

func skipCodes(r *TransferReport) map[string]int {
	codes := map[string]int{}
	for _, s := range r.Skipped {
		codes[s.Code] = s.Count
	}
	return codes
}

func count(t *testing.T, q string, args ...any) int {
	t.Helper()
	var n int
	if err := db.DB.QueryRow(q, args...).Scan(&n); err != nil {
		t.Fatalf("%s: %v", q, err)
	}
	return n
}

func TestTransferFromMattermost(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	useStore(t)
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()
	admin := w.user("Importer", true)

	report, ws, err := importInto(t, w, "mattermost", zipOfFixture(t, "mattermost", nil), admin)
	if err != nil {
		t.Fatal(err)
	}
	if report.Rooms != 6 || report.Messages != 8 || report.Files != 1 || report.People != 5 || report.Placeholders != 5 {
		t.Errorf("the report: %+v", report)
	}
	codes := skipCodes(report)
	if codes["mattermost-other-teams"] != 2 || codes["mattermost-notices"] != 1 || codes["files-missing"] != 2 {
		t.Errorf("what was left out: %v", report.Skipped)
	}
	if n := count(t, `select count(*) from channels where workspace_id = $1 and slug = 'general' and is_default`, ws); n != 1 {
		t.Errorf("town square is general: %d", n)
	}
	if n := count(t, `select count(*) from channels where workspace_id = $1 and kind = 'dm'`, ws); n != 2 {
		t.Errorf("%d conversations; want 2", n)
	}
	if n := count(t, `select count(*) from channels c join channel_members m on m.channel_id = c.id where c.workspace_id = $1 and c.slug = 'secret' and c.kind = 'private'`, ws); n != 2 {
		t.Errorf("the private channel's members: %d", n)
	}
	if n := count(t, `select count(*) from messages m join channels c on c.id = m.channel_id where c.workspace_id = $1 and m.thread_root is not null`, ws); n != 2 {
		t.Errorf("%d answers in threads; want 2", n)
	}
	if n := count(t, `select count(*) from reactions r join messages m on m.id = r.message_id join channels c on c.id = m.channel_id where c.workspace_id = $1 and r.emoji = ':partyparrot:'`, ws); n != 1 {
		t.Errorf("a reaction with the workspace's own emoji: %d", n)
	}
	if n := count(t, `select count(*) from custom_emoji where workspace_id = $1 and name = 'partyparrot'`, ws); n != 1 {
		t.Errorf("the custom emoji: %d", n)
	}
	if n := count(t, `select count(*) from attachments a join channels c on c.id = a.channel_id where c.workspace_id = $1 and a.filename = 'hello.txt'`, ws); n != 1 {
		t.Errorf("the file: %d", n)
	}
	var body string
	db.DB.QueryRow(`select m.body from messages m join channels c on c.id = m.channel_id where c.workspace_id = $1 and m.pinned_at is not null`, ws).Scan(&body)
	if !strings.HasPrefix(body, "Welcome @bruno") {
		t.Errorf("the pinned welcome, its mention by the username here: %q", body)
	}
	entries, _ := os.ReadDir(transferDir())
	for _, e := range entries {
		if strings.Contains(e.Name(), ".scratch-") {
			t.Errorf("the spool is left behind: %s", e.Name())
		}
	}
}

func TestTransferFromDiscord(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	useStore(t)
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()
	admin := w.user("Importer", true)

	report, ws, err := importInto(t, w, "discord", zipOfFixture(t, "discord", nil), admin)
	if err != nil {
		t.Fatal(err)
	}
	if report.Rooms != 4 || report.Messages != 11 || report.Files != 1 || report.People != 4 || report.Placeholders != 4 || report.Matched != 0 {
		t.Errorf("the report: %+v", report)
	}
	if n := count(t, `select count(*) from sidebar_sections where workspace_id = $1 and user_id = $2`, ws, admin); n != 2 {
		t.Errorf("%d sections of the importer's sidebar; want Text Channels and Voice", n)
	}
	if n := count(t, `select count(*) from sidebar_rooms r join sidebar_sections s on s.id = r.section_id where s.workspace_id = $1 and s.name = 'Text Channels'`, ws); n != 2 {
		t.Errorf("general and random in their category: %d", n)
	}
	if n := count(t, `select count(*) from messages m join channels c on c.id = m.channel_id where c.workspace_id = $1 and m.thread_root is not null`, ws); n != 2 {
		t.Errorf("%d answers in the thread; want 2", n)
	}
	if n := count(t, `select count(*) from messages m join channels c on c.id = m.channel_id where c.workspace_id = $1 and m.reply_to is not null`, ws); n != 1 {
		t.Errorf("%d replies; want 1", n)
	}
	if n := count(t, `select count(*) from users u join memberships_away a on a.user_id = u.id where a.workspace_id = $1 and u.placeholder and u.bot_of is null and u.display_name = 'CI'`, ws); n != 1 {
		t.Errorf("the bot, a placeholder: %d", n)
	}
	if n := count(t, `select count(*) from custom_emoji where workspace_id = $1 and name = 'blobwave'`, ws); n != 1 {
		t.Errorf("the server's own emoji: %d", n)
	}
	var body string
	db.DB.QueryRow(`select m.body from messages m join channels c on c.id = m.channel_id where c.workspace_id = $1 and m.pinned_at is not null`, ws).Scan(&body)
	if !strings.HasPrefix(body, "Hello @bruno, see #random") {
		t.Errorf("a mention and a channel by their names here: %q", body)
	}
}

// slackFiles points the fetch at a server of the test's own that answers as
// files.slack.com, and gives it back afterwards
func slackFiles(t *testing.T, h http.Handler) {
	srv := httptest.NewTLSServer(h)
	t.Cleanup(srv.Close)
	tr := srv.Client().Transport.(*http.Transport).Clone()
	tr.DialContext = func(ctx context.Context, network, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, network, srv.Listener.Addr().String())
	}
	tr.TLSClientConfig.ServerName = "example.com"
	old := slackFilesTransport
	slackFilesTransport = tr
	t.Cleanup(func() { slackFilesTransport = old })
}

func TestSlackFilesWithAToken(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	useStore(t)
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()
	admin := w.user("Importer", true)
	const token = "xoxb-1111-2222-abcdefghij"
	var asked []string
	slackFiles(t, http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		asked = append(asked, r.Host+r.URL.Path)
		if r.Header.Get("Authorization") != "Bearer "+token {
			http.Redirect(rw, r, "https://slack.com/signin", http.StatusFound)
			return
		}
		rw.Header().Set("Content-Type", "application/pdf")
		rw.Write([]byte("%PDF-1.4 the deck"))
	}))
	path := zipOfFixture(t, "slack", nil)

	// with the token: the file comes, and the token is gone once taken
	run := func(given string) (*TransferReport, int64) {
		address := "imp-" + randomHex(4)
		tr, err := newTransfer(ctx, db.DB, "slack", admin, 0, "running", address, "Imported", 0)
		if err != nil {
			t.Fatal(err)
		}
		defer db.DB.Exec(`delete from transfers where id = $1`, tr.ID)
		if given != "" {
			holdSlackToken(tr.ID, given)
		}
		task := &importTask{id: tr.ID, kind: "slack", userID: admin, address: address, name: "Imported"}
		report, err := task.run(ctx, path)
		if err != nil {
			t.Fatal(err)
		}
		if _, still := takeSlackToken(tr.ID); still {
			t.Error("the token is still held after the import took it")
		}
		var stored int
		db.DB.QueryRow(`select count(*) from transfers where id = $1 and (report::text like '%xox%' or error like '%xox%')`, tr.ID).Scan(&stored)
		if stored != 0 {
			t.Error("the token is in the transfer's row")
		}
		ws := w.id(`select id from workspaces where slug = $1`, address)
		w.wss = append(w.wss, ws)
		return report, ws
	}
	report, ws := run(token)
	if report.Files != 1 || skipCodes(report)["slack-files"] != 0 {
		t.Errorf("the file fetched: %+v", report)
	}
	if n := count(t, `select count(*) from attachments a join channels c on c.id = a.channel_id where c.workspace_id = $1 and a.filename = 'deck.pdf' and a.bytes = 17`, ws); n != 1 {
		t.Errorf("the file kept: %d", n)
	}
	if len(asked) != 1 || asked[0] != "files.slack.com/files-pri/T0/deck.pdf" {
		t.Errorf("what was asked of Slack: %v", asked)
	}
	entries, _ := os.ReadDir(transferDir())
	for _, e := range entries {
		if strings.Contains(e.Name(), ".scratch-") {
			t.Errorf("the fetched files are left behind: %s", e.Name())
		}
	}

	// a token Slack does not take: nothing comes, the import goes on, the report says why
	report, _ = run("xoxb-0000-0000-wrongtoken")
	codes := skipCodes(report)
	if report.Files != 0 || codes["slack-files-token"] != 1 || codes["slack-files"] != 1 {
		t.Errorf("a wrong token: %+v", report)
	}
	// no token: as before
	report, _ = run("")
	if report.Files != 0 || skipCodes(report)["slack-files"] != 1 || skipCodes(report)["slack-files-token"] != 0 {
		t.Errorf("no token: %+v", report)
	}
}

// the only address a token is sent to
func TestSlackFileURL(t *testing.T) {
	for raw, ok := range map[string]bool{
		"https://files.slack.com/files-pri/T0/deck.pdf":       true,
		"https://FILES.slack.com/files-pri/T0/deck.pdf":       true,
		"http://files.slack.com/files-pri/T0/deck.pdf":        false,
		"https://files.slack.com:8443/files-pri/T0/deck.pdf":  false,
		"https://files.slack.com.evil.test/x":                 false,
		"https://evil.test/files.slack.com/x":                 false,
		"https://user:pw@files.slack.com/x":                   false,
		"https://127.0.0.1/x":                                 false,
		"file:///etc/passwd":                                  false,
		"https://files.slack.com@evil.test/x":                 false,
		"https://files.slack.com%2f@evil.test/x":              false,
		"https://slack-files.com/files-pri/T0/deck.pdf":       false,
		"https://files.slack.com/../../files-pri/T0/deck.pdf": true,
	} {
		if _, got := slackFileURL(raw); got != ok {
			t.Errorf("%s: %v", raw, got)
		}
	}
	for token, ok := range map[string]bool{
		"xoxb-1111-2222-abcdefghij":  true,
		"xoxp-1-2-3-abcdefabcdef":    true,
		"xoxe.xoxp-1-abcdefghijklm":  true,
		"xoxb-":                      false,
		"Bearer xoxb-1111-2222-abcd": false,
		"xoxb-1111\nX-Evil: 1":       false,
		"ghp_abcdefghijklmnop":       false,
	} {
		if got := slackTokenRe.MatchString(token); got != ok {
			t.Errorf("token %q: %v", token, got)
		}
	}
}
