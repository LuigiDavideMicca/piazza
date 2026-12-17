package archive

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// dirZipBytes zips a folder of testdata as its exporter would, with extra entries
func dirZipBytes(dir string, extra map[string][]byte) ([]byte, error) {
	var b bytes.Buffer
	w := zip.NewWriter(&b)
	root := filepath.Join("testdata", dir)
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		raw, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(root, path)
		e, err := w.Create(filepath.ToSlash(rel))
		if err != nil {
			return err
		}
		_, err = e.Write(raw)
		return err
	})
	if err != nil {
		return nil, err
	}
	for name, raw := range extra {
		e, err := w.Create(name)
		if err != nil {
			return nil, err
		}
		e.Write(raw)
	}
	err = w.Close()
	return b.Bytes(), err
}

func dirZip(t *testing.T, dir string, extra map[string][]byte) string {
	t.Helper()
	raw, err := dirZipBytes(dir, extra)
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), dir+".zip")
	if err := os.WriteFile(path, raw, 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func sprintf(format string, args ...any) string { return fmt.Sprintf(format, args...) }

// zipWithLink is a zip of one entry that is a symbolic link
func zipWithLink(t *testing.T) string {
	var b bytes.Buffer
	w := zip.NewWriter(&b)
	h := &zip.FileHeader{Name: "users.json", Method: zip.Store}
	h.SetMode(fs.ModeSymlink | 0o777)
	e, _ := w.CreateHeader(h)
	e.Write([]byte("/etc/passwd"))
	w.Close()
	path := filepath.Join(t.TempDir(), "link.zip")
	os.WriteFile(path, b.Bytes(), 0o600)
	return path
}

func allOf(t *testing.T, src Source, room Room, here Names) []*Message {
	t.Helper()
	var got []*Message
	if err := src.Messages(&room, here, func(m *Message) error { got = append(got, m); return nil }); err != nil {
		t.Fatal(err)
	}
	return got
}

func skippedOf(src Source) map[string]int {
	out := map[string]int{}
	for _, s := range src.Skipped() {
		out[s.Code] = s.Count
	}
	return out
}

func readAll(t *testing.T) func(io.ReadCloser, int64, error) string {
	return func(rc io.ReadCloser, _ int64, err error) string {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		defer rc.Close()
		raw, err := io.ReadAll(rc)
		if err != nil {
			t.Fatal(err)
		}
		return string(raw)
	}
}

func TestMattermostExport(t *testing.T) {
	z, err := Open(dirZip(t, "mattermost", nil), roomy)
	if err != nil {
		t.Fatal(err)
	}
	defer z.Close()
	if !IsMattermost(z) || IsSlack(z) || IsPiazza(z) || IsDiscord(z) {
		t.Fatal("the fixture is not taken for Mattermost's export alone")
	}
	spool := filepath.Join(t.TempDir(), "spool")
	src, err := ReadMattermost(z, "", spool)
	if err != nil {
		t.Fatal(err)
	}
	m := src.Manifest()
	if m.Name != "Acme" {
		t.Errorf("the first team comes in: %q", m.Name)
	}
	people := map[string]Person{}
	for _, p := range m.People {
		people[p.Username] = p
		if !ValidRef(p.Ref) {
			t.Errorf("a ref that names no entry: %q", p.Ref)
		}
	}
	switch {
	case len(people) != 5:
		t.Errorf("%d people; want ada, bruno, carla, eve and the bot: %v", len(people), people)
	case people["ada"].Role != "admin" || people["ada"].Email != "ada@example.test" || people["ada"].DisplayName != "Ada Lovelace":
		t.Errorf("an admin: %+v", people["ada"])
	case people["carla"].Role != "guest" || people["carla"].DisplayName != "carla":
		t.Errorf("a guest: %+v", people["carla"])
	case people["eve"].Away != "deactivated":
		t.Errorf("somebody deactivated: %+v", people["eve"])
	case !people["deploybot"].Bot:
		t.Errorf("a bot: %+v", people["deploybot"])
	case people["dino"].Ref != "":
		t.Errorf("somebody of the other team alone: %+v", people["dino"])
	}
	rooms := map[string]Room{}
	for _, r := range m.Rooms {
		key := r.Address
		if r.Kind == "dm" {
			key = "dm" + string(rune('0'+len(r.Members)))
		}
		rooms[key] = r
	}
	switch {
	case len(m.Rooms) != 6:
		t.Errorf("%d rooms; want 4 channels and 2 conversations: %+v", len(m.Rooms), m.Rooms)
	case !rooms["general"].Default || rooms["general"].Name != "Town Square" || rooms["general"].Topic != "Everyone, **all** of it":
		t.Errorf("town square is general: %+v", rooms["general"])
	case rooms["secret"].Kind != "private" || len(rooms["secret"].Members) != 2:
		t.Errorf("a private channel and who is in it: %+v", rooms["secret"])
	case !rooms["old"].Archived:
		t.Errorf("an archived channel: %+v", rooms["old"])
	case rooms["off-topic"].Topic != "Anything else":
		t.Errorf("a purpose is the topic when there is no header: %+v", rooms["off-topic"])
	case rooms["dm2"].Kind != "dm" || rooms["dm3"].Kind != "dm":
		t.Errorf("conversations of two and of three: %+v", m.Rooms)
	}
	if len(m.Emoji) != 1 || m.Emoji[0].Name != "partyparrot" {
		t.Errorf("the emoji: %+v", m.Emoji)
	}
	if got := readAll(t)(src.Emoji(&m.Emoji[0])); !strings.HasPrefix(got, "\x89PNG") {
		t.Errorf("the emoji's picture: %q", got)
	}

	here := names{"@" + people["bruno"].Ref: "bruno-2"}
	msgs := allOf(t, src, rooms["general"], here)
	if len(msgs) != 4 {
		for _, m := range msgs {
			t.Logf("%d %d %q", m.Ref, m.ThreadRoot, m.Body)
		}
		t.Fatalf("%d messages in town square; want 4, the join notice left out", len(msgs))
	}
	first, welcome, thanks, hi := msgs[0], msgs[1], msgs[2], msgs[3]
	if first.Body != "first" || first.EditedAt == nil || first.Author != people["bruno"].Ref {
		t.Errorf("in the order they were said, an edit kept: %+v", first)
	}
	if welcome.Body != "Welcome @bruno-2 to ~off-topic" || !welcome.Pinned {
		t.Errorf("a mention by the name here, pinned: %+v", welcome)
	}
	if len(welcome.Reactions) != 2 || welcome.Reactions[0].Emoji != "👍" || welcome.Reactions[1].Emoji != ":partyparrot:" {
		t.Errorf("reactions, the workspace's own emoji among them: %+v", welcome.Reactions)
	}
	if thanks.ThreadRoot != welcome.Ref || hi.ThreadRoot != welcome.Ref || thanks.Body != "thanks" {
		t.Errorf("answers in the thread, in order: %+v %+v", thanks, hi)
	}
	if len(hi.Files) != 1 || hi.Files[0].Name != "hello.txt" {
		t.Fatalf("a file: %+v", hi.Files)
	}
	if got := readAll(t)(src.File(&hi.Files[0])); got != "hello from mattermost\n" {
		t.Errorf("a file's bytes: %q", got)
	}
	secret := allOf(t, src, rooms["secret"], here)
	if len(secret) != 1 || len(secret[0].Files) != 0 || strings.Count(secret[0].Body, "(not in the export)") != 2 {
		t.Errorf("a file the zip does not hold, and one named outside it: %+v", secret)
	}
	bot := allOf(t, src, rooms["off-topic"], here)
	if len(bot) != 1 || bot[0].Body != "> Deployed v1.2\n> to production" || bot[0].Author != people["deploybot"].Ref {
		t.Errorf("an integration's attachment as text: %+v", bot)
	}
	if dm := allOf(t, src, rooms["dm2"], here); len(dm) != 1 || dm[0].Body != "psst" {
		t.Errorf("a conversation: %+v", dm)
	}
	skipped := skippedOf(src)
	if skipped["mattermost-notices"] != 1 || skipped["mattermost-other-teams"] != 2 || skipped["mattermost-saved"] != 1 || skipped["reactions"] != 1 || skipped["files-missing"] != 2 || skipped["mattermost-other-posts"] != 2 || skipped["mattermost-other-people"] != 1 {
		t.Errorf("what was left out: %v", skipped)
	}
	src.(io.Closer).Close()
	if _, err := os.Stat(spool); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("the spool is left behind: %v", err)
	}

	// another team, by name
	z2, _ := Open(dirZip(t, "mattermost", nil), roomy)
	defer z2.Close()
	other, err := ReadMattermost(z2, "Other team", filepath.Join(t.TempDir(), "spool"))
	if err != nil {
		t.Fatal(err)
	}
	defer other.(io.Closer).Close()
	if m := other.Manifest(); len(m.Rooms) != 2 || m.Name != "Other team" {
		t.Errorf("the other team: %+v", m.Rooms)
	}
	if _, err := ReadMattermost(z2, "nobody", filepath.Join(t.TempDir(), "spool")); err == nil {
		t.Error("a team the export does not hold is taken")
	}
}

// I1 for Mattermost: a line of a million empty reactions is refused by its
// count, and a line past its bytes by its bytes
func TestMattermostBombs(t *testing.T) {
	n := maxMattermostLineElems + 1
	bomb := `{"type":"version","version":1}` + "\n" + `{"type":"post","post":{"team":"a","channel":"b","user":"c","message":"x","create_at":1,"reactions":[` + strings.Repeat("{},", n-1) + "{}]}}\n"
	z, err := Open(zipOf(t, map[string][]byte{"import.jsonl": []byte(bomb)}), Limits{Entries: 10, Total: 64 << 20, Entry: 64 << 20})
	if err != nil {
		t.Fatal(err)
	}
	defer z.Close()
	runtime.GC()
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	_, err = ReadMattermost(z, "", filepath.Join(t.TempDir(), "spool"))
	runtime.ReadMemStats(&after)
	if !errors.Is(err, ErrTooBig) {
		t.Errorf("%d empty reactions are read: %v", n, err)
	}
	if spent := after.TotalAlloc - before.TotalAlloc; spent > 64<<20 {
		t.Errorf("refusing cost %d MiB", spent>>20)
	}
	long := `{"type":"post","post":{"message":"` + strings.Repeat("x", maxMattermostLine) + `"}}`
	z2, _ := Open(zipOf(t, map[string][]byte{"import.jsonl": []byte(long)}), Limits{Entries: 10, Total: 64 << 20, Entry: 64 << 20})
	defer z2.Close()
	if _, err := ReadMattermost(z2, "", filepath.Join(t.TempDir(), "spool")); !errors.Is(err, ErrTooBig) {
		t.Errorf("a line of more than %d bytes: %v", maxMattermostLine, err)
	}
	z3, _ := Open(zipOf(t, map[string][]byte{"import.jsonl": []byte(`{"type":"version","version":2}`)}), roomy)
	defer z3.Close()
	var format FormatError
	if _, err := ReadMattermost(z3, "", filepath.Join(t.TempDir(), "spool")); !errors.As(err, &format) {
		t.Errorf("a version of the format it does not read: %v", err)
	}
}

func TestDiscordExport(t *testing.T) {
	z, err := Open(dirZip(t, "discord", nil), roomy)
	if err != nil {
		t.Fatal(err)
	}
	defer z.Close()
	if !IsDiscord(z) || IsSlack(z) || IsPiazza(z) || IsMattermost(z) {
		t.Fatal("the fixture is not taken for DiscordChatExporter's alone")
	}
	src, err := ReadDiscord(z, "")
	if err != nil {
		t.Fatal(err)
	}
	m := src.Manifest()
	if m.Name != "Acme Guild" {
		t.Errorf("the server with the most channels: %q", m.Name)
	}
	people := map[string]Person{}
	for _, p := range m.People {
		people[p.Ref] = p
	}
	if len(people) != 4 || people["1"].DisplayName != "Ada L." || people["1"].Username != "ada" || !people["9"].Bot || people["1"].Email != "" {
		t.Errorf("the people: %+v", m.People)
	}
	rooms := map[string]Room{}
	for _, r := range m.Rooms {
		rooms[r.Ref] = r
	}
	switch {
	case len(m.Rooms) != 4:
		t.Errorf("%d rooms; want general, random, lounge and a conversation, the thread in general: %+v", len(m.Rooms), m.Rooms)
	case rooms["111"].Section != "Text Channels" || rooms["111"].Topic != "Hello all" || rooms["114"].Section != "Voice":
		t.Errorf("categories are sections: %+v", m.Rooms)
	case rooms["300"].Kind != "dm" || len(rooms["300"].Members) != 2:
		t.Errorf("a conversation and its two people: %+v", rooms["300"])
	}
	if len(m.Emoji) != 1 || m.Emoji[0].Name != "blobwave" {
		t.Errorf("the server's own emoji whose picture is there: %+v", m.Emoji)
	}
	here := names{"@2": "bruno", "#112": "random"}
	msgs := allOf(t, src, rooms["111"], here)
	if len(msgs) != 8 {
		for _, m := range msgs {
			t.Logf("%d %d %q", m.Ref, m.ThreadRoot, m.Body)
		}
		t.Fatalf("%d messages in general; want 8: six said, the join left out, two in the thread", len(msgs))
	}
	hello, agreed, thread, build, noMedia, sneaky, answer, second := msgs[0], msgs[1], msgs[2], msgs[3], msgs[4], msgs[5], msgs[6], msgs[7]
	if hello.Body != "Hello @bruno, see #random :blobwave:" || !hello.Pinned || hello.Author != "1" {
		t.Errorf("mentions, a channel, an emoji: %+v", hello)
	}
	if len(hello.Files) != 1 || hello.Files[0].Name != "photo.png" {
		t.Fatalf("a file exported with --media: %+v", hello.Files)
	}
	if got := readAll(t)(src.File(&hello.Files[0])); !strings.HasPrefix(got, "\x89PNG") {
		t.Errorf("its bytes: %q", got)
	}
	if len(hello.Reactions) != 2 || hello.Reactions[0].Emoji != "👍" || len(hello.Reactions[0].People) != 2 || hello.Reactions[1].Emoji != ":blobwave:" {
		t.Errorf("reactions: %+v", hello.Reactions)
	}
	if agreed.ReplyTo != hello.Ref || agreed.EditedAt == nil {
		t.Errorf("a reply, edited: %+v", agreed)
	}
	if !strings.HasPrefix(thread.Body, "🧵 Planning") || answer.ThreadRoot != thread.Ref || second.ThreadRoot != thread.Ref {
		t.Errorf("a thread hangs from where it was started: %+v %+v %+v", thread, answer, second)
	}
	if build.Body != "> **Build https://ci.example.test/1**\n> passed\n> branch: main" || build.Author != "9" {
		t.Errorf("an embed as text: %q", build.Body)
	}
	if !strings.Contains(noMedia.Body, "📎 report.pdf (not in the export") || len(noMedia.Files) != 0 || strings.Contains(noMedia.Body, "cdn.discordapp") {
		t.Errorf("a file not exported: %q", noMedia.Body)
	}
	if len(sneaky.Files) != 0 {
		t.Errorf("a file named outside the zip: %+v", sneaky.Files)
	}
	random := allOf(t, src, rooms["112"], here)
	if len(random) != 1 || random[0].Body != "random :dance: @a-role" {
		t.Errorf("an animated emoji and a role: %+v", random)
	}
	skipped := skippedOf(src)
	if skipped["discord-notices"] != 1 || skipped["discord-files"] != 2 || skipped["discord-other-servers"] != 1 {
		t.Errorf("what was left out: %v", skipped)
	}

	if other, err := ReadDiscord(z, "Other"); err != nil || len(other.Manifest().Rooms) != 2 {
		t.Errorf("the other server, by name, with the conversations: %v %+v", err, other)
	}
	if _, err := ReadDiscord(z, "nowhere"); err == nil {
		t.Error("a server the export does not hold is taken")
	}
}

// A thread whose start is not in the export hangs from its own first message
func TestDiscordThreadWithoutItsStart(t *testing.T) {
	head := `{"guild":{"id":"9","name":"G"},"channel":{"id":"%s","type":"%s","categoryId":"%s","category":"","name":"%s"},"messages":[%s]}`
	msg := `{"id":"%s","type":"Default","timestamp":"2024-01-01T00:00:00+00:00","content":"%s","author":{"id":"1","name":"a"}}`
	f := func(format string, args ...any) []byte { return []byte(sprintf(format, args...)) }
	z, err := Open(zipOf(t, map[string][]byte{
		"c.json": f(head, "10", "GuildTextChat", "", "c", sprintf(msg, "100", "in the room")),
		"t.json": f(head, "20", "GuildPublicThread", "10", "talk", sprintf(msg, "200", "one")+","+sprintf(msg, "201", "two")),
	}), roomy)
	if err != nil {
		t.Fatal(err)
	}
	defer z.Close()
	src, err := ReadDiscord(z, "")
	if err != nil {
		t.Fatal(err)
	}
	got := allOf(t, src, src.Manifest().Rooms[0], names{})
	if len(got) != 3 || got[1].ThreadRoot != 0 || got[1].Body != "🧵 talk\none" || got[2].ThreadRoot != got[1].Ref {
		for _, m := range got {
			t.Logf("%+v", m)
		}
		t.Error("the thread's first message is its root")
	}
}

// I1 for Discord: a message of a million empty reactions is refused by its
// count, one past its bytes by its bytes, and the whole file is never held
func TestDiscordBombs(t *testing.T) {
	head := `{"guild":{"id":"9","name":"G"},"channel":{"id":"10","type":"GuildTextChat","name":"c"},"messages":[`
	n := maxDiscordMessageElems + 1
	bomb := head + `{"id":"1","timestamp":"2024-01-01T00:00:00Z","content":"x","author":{"id":"1","name":"a"},"reactions":[` + strings.Repeat("{},", n-1) + "{}]}]}"
	long := head + `{"id":"1","content":"` + strings.Repeat("x", maxDiscordMessage) + `"}]}`
	deep := head + strings.Repeat("[", 10_000) + "]}"
	for name, doc := range map[string]string{"elements": bomb, "bytes": long, "depth": deep} {
		z, err := Open(zipOf(t, map[string][]byte{"c.json": []byte(doc)}), Limits{Entries: 10, Total: 64 << 20, Entry: 64 << 20})
		if err != nil {
			t.Fatal(err)
		}
		runtime.GC()
		var before, after runtime.MemStats
		runtime.ReadMemStats(&before)
		_, err = ReadDiscord(z, "")
		runtime.ReadMemStats(&after)
		z.Close()
		if err == nil {
			t.Errorf("%s: read", name)
		}
		if spent := after.TotalAlloc - before.TotalAlloc; spent > 64<<20 {
			t.Errorf("%s: refusing cost %d MiB", name, spent>>20)
		}
	}
}

// Files beside Slack's export, as the tools that export them put them, come
// in; the rest are listed for a fetch, once each
func TestSlackFilesInTheZip(t *testing.T) {
	z, err := Open(dirZip(t, "slack", map[string][]byte{"__uploads/F0001/deck.pdf": []byte("%PDF-1.4 deck")}), roomy)
	if err != nil {
		t.Fatal(err)
	}
	defer z.Close()
	src, err := ReadSlack(z)
	if err != nil {
		t.Fatal(err)
	}
	if remote, more, err := src.(Fetchable).Remote(10); err != nil || len(remote) != 0 || more != 0 {
		t.Errorf("a file the zip holds is not fetched: %+v %v", remote, err)
	}
	var general Room
	for _, r := range src.Manifest().Rooms {
		if r.Ref == "C0GEN0001" {
			general = r
		}
	}
	var file *Message
	for _, m := range allOf(t, src, general, names{}) {
		if len(m.Files) > 0 {
			file = m
		}
	}
	if file == nil || file.Body != "Here is the deck" || file.Files[0].Name != "deck.pdf" {
		t.Fatalf("the file comes with its message: %+v", file)
	}
	if got := readAll(t)(src.File(&file.Files[0])); got != "%PDF-1.4 deck" {
		t.Errorf("its bytes: %q", got)
	}
	if skippedOf(src)["slack-files"] != 0 {
		t.Errorf("and it is not counted as left out: %v", src.Skipped())
	}

	// without it in the zip: listed, once, where Slack keeps it
	z2, _ := Open(slackZip(t), roomy)
	defer z2.Close()
	src2, _ := ReadSlack(z2)
	remote, _, err := src2.(Fetchable).Remote(10)
	if err != nil || len(remote) != 1 || remote[0].ID != "F0001" || remote[0].URL != "https://files.slack.com/files-pri/T0/deck.pdf" {
		t.Errorf("the files to fetch: %+v %v", remote, err)
	}
	src2.(Fetchable).UseFetched(fetchedOf{"F0001": "fetched"})
	for _, m := range allOf(t, src2, general, names{}) {
		if len(m.Files) > 0 {
			if got := readAll(t)(src2.File(&m.Files[0])); got != "fetched" {
				t.Errorf("a fetched file: %q", got)
			}
		}
	}
}

type fetchedOf map[string]string

func (f fetchedOf) Has(id string) bool { _, ok := f[id]; return ok }
func (f fetchedOf) Open(id string) (io.ReadCloser, int64, error) {
	return io.NopCloser(strings.NewReader(f[id])), int64(len(f[id])), nil
}

// a link in a zip is refused whole: nothing here follows one
func TestALinkIsRefused(t *testing.T) {
	path := zipWithLink(t)
	if _, err := Open(path, roomy); !errors.Is(err, ErrUnsafe) {
		t.Errorf("a symlink: %v", err)
	}
}

// the attack round's archives are refused by every reader, by their count
func TestAttackArchivesAgainstEveryReader(t *testing.T) {
	dir := os.Getenv("PIAZZA_ATTACK_ARCHIVES")
	if dir == "" {
		t.Skip("set PIAZZA_ATTACK_ARCHIVES to the attack round's input/files/archives")
	}
	entries, _ := os.ReadDir(dir)
	for _, e := range entries {
		z, err := Open(filepath.Join(dir, e.Name()), Limits{Entries: 500_000, Total: 1 << 30, Entry: 256 << 20})
		if err != nil {
			t.Logf("%s: refused at the door: %v", e.Name(), err)
			continue
		}
		if IsMattermost(z) {
			_, err = ReadMattermost(z, "", filepath.Join(t.TempDir(), "spool"))
			t.Logf("%s as Mattermost: %v", e.Name(), err)
		}
		if IsDiscord(z) {
			_, err = ReadDiscord(z, "")
			t.Logf("%s as Discord: %v", e.Name(), err)
		}
		if IsSlack(z) {
			if _, err := ReadSlack(z); !errors.Is(err, ErrTooBig) {
				t.Errorf("%s as Slack: %v", e.Name(), err)
			}
		}
		z.Close()
	}
}
