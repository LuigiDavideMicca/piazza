package archive

import (
	"archive/zip"
	"bytes"
	"compress/flate"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

var roomy = Limits{Entries: 1000, Total: 64 << 20, Entry: 32 << 20}

// zipOf writes a zip of the given entries, in order, and opens it
func zipOf(t *testing.T, entries map[string][]byte, order ...string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "a.zip")
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	w := zip.NewWriter(f)
	if len(order) == 0 {
		for name := range entries {
			order = append(order, name)
		}
	}
	for _, name := range order {
		e, err := w.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		e.Write(entries[name])
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	f.Close()
	return path
}

// The fixture under testdata/slack, zipped as Slack zips it.
func slackZip(t *testing.T) string {
	t.Helper()
	entries := map[string][]byte{}
	var order []string
	root := filepath.Join("testdata", "slack")
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		raw, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(root, path)
		name := filepath.ToSlash(rel)
		entries[name] = raw
		order = append(order, name)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return zipOf(t, entries, order...)
}

func TestNamesThatLeaveTheArchiveAreRefusedWhole(t *testing.T) {
	for _, name := range []string{"../evil.json", "rooms/../../evil", "/etc/passwd", `files\..\x`, "C:/x", "a//b", "./a", "a/./b", "a\x00b", "a\nb", ""} {
		if SafeName(name) {
			t.Errorf("%q is taken for a safe name", name)
		}
	}
	for _, name := range []string{"workspace.json", "rooms/r1.jsonl", "files/0123abcd", "general/2020-01-01.json", "emoji/party+parrot", "folder/"} {
		if !SafeName(name) {
			t.Errorf("%q is refused", name)
		}
	}
	path := zipOf(t, map[string][]byte{"workspace.json": []byte("{}"), "../../outside.txt": []byte("x")}, "workspace.json", "../../outside.txt")
	if _, err := Open(path, roomy); !errors.Is(err, ErrUnsafe) {
		t.Errorf("an archive with ../ in it opens: %v", err)
	}
	path = zipOf(t, map[string][]byte{"users.json": []byte("[]"), "a\\..\\..\\b": []byte("x")}, "users.json", "a\\..\\..\\b")
	if _, err := Open(path, roomy); !errors.Is(err, ErrUnsafe) {
		t.Errorf("an archive with a backslashed path opens: %v", err)
	}
}

func TestABombIsRefusedBeforeItIsUnpacked(t *testing.T) {
	// 40 MB of zeros, which deflate to a few tens of kilobytes
	zeros := bytes.Repeat([]byte{0}, 40<<20)
	path := zipOf(t, map[string][]byte{"users.json": zeros, "channels.json": []byte("[]")}, "users.json", "channels.json")
	if info, _ := os.Stat(path); info.Size() > 1<<20 {
		t.Fatalf("the bomb is %d bytes: not a bomb", info.Size())
	}
	if _, err := Open(path, Limits{Entries: 10, Total: 10 << 20, Entry: 10 << 20}); !errors.Is(err, ErrTooBig) {
		t.Errorf("a bomb opens: %v", err)
	}
	// too many entries
	many := map[string][]byte{}
	for i := 0; i < 30; i++ {
		many["f"+strings.Repeat("x", i+1)] = nil
	}
	if _, err := Open(zipOf(t, many), Limits{Entries: 20, Total: 1 << 20, Entry: 1 << 20}); !errors.Is(err, ErrTooBig) {
		t.Errorf("thirty entries open where twenty are the most: %v", err)
	}
}

// An entry that says it is small and unpacks to much more is cut where it
// said it ended: what is counted is what comes out.
func TestAnEntryThatLiesAboutItsSizeIsCaught(t *testing.T) {
	path := filepath.Join(t.TempDir(), "liar.zip")
	f, _ := os.Create(path)
	w := zip.NewWriter(f)
	var packed bytes.Buffer
	fw, _ := flate.NewWriter(&packed, flate.BestCompression)
	fw.Write(bytes.Repeat([]byte("a"), 5<<20))
	fw.Close()
	e, err := w.CreateRaw(&zip.FileHeader{Name: "users.json", Method: zip.Deflate, CompressedSize64: uint64(packed.Len()), UncompressedSize64: 100, CRC32: 0})
	if err != nil {
		t.Fatal(err)
	}
	e.Write(packed.Bytes())
	w.Close()
	f.Close()
	z, err := Open(path, roomy)
	if err != nil {
		t.Fatal(err)
	}
	defer z.Close()
	rc, err := z.Read("users.json")
	if err != nil {
		t.Fatal(err)
	}
	n, err := io.Copy(io.Discard, rc)
	if err == nil || n > 100 {
		t.Errorf("an entry that said 100 bytes gave %d, and %v", n, err)
	}
}

func TestNotAZip(t *testing.T) {
	path := filepath.Join(t.TempDir(), "x.zip")
	os.WriteFile(path, []byte("this is not a zip at all"), 0o600)
	if _, err := Open(path, roomy); !errors.Is(err, ErrNotZip) {
		t.Errorf("%v", err)
	}
}

// What the writer writes the reader reads back, message for message.
func TestPiazzaArchiveRoundTrip(t *testing.T) {
	path := filepath.Join(t.TempDir(), "export.zip")
	f, _ := os.Create(path)
	w := NewWriter(f)
	at := time.Date(2026, 3, 1, 9, 0, 0, 0, time.UTC)
	m := &Manifest{ExportedAt: at, Name: "Acme", Address: "acme",
		People: []Person{{Ref: "u1", Email: "ada@example.test", Username: "ada", DisplayName: "Ada", Role: "owner"}, {Ref: "u2", Username: "bo", DisplayName: "Bo", Role: "guest", Away: "deactivated"}},
		Groups: []Group{{Handle: "team", Name: "Team", Members: []string{"u1", "u2"}}},
		Emoji:  []Emoji{},
		Rooms: []Room{{Ref: "r1", Name: "general", Address: "general", Kind: "public", Messages: RoomEntry("r1")},
			{Ref: "r2", Name: "vault", Address: "vault", Kind: "private", Members: []string{"u1"}, Messages: RoomEntry("r2")}},
	}
	if err := w.Manifest(m); err != nil {
		t.Fatal(err)
	}
	said := map[string][]Message{
		"r1": {{Ref: 1, Author: "u1", Body: "hello **all**", At: at, Reactions: []Reaction{{Emoji: "👍", People: []string{"u2"}}}},
			{Ref: 2, Author: "u2", Body: "an answer", At: at.Add(time.Minute), ThreadRoot: 1, AlsoInRoom: true, Edits: []Edit{{Body: "an aswer", At: at}}},
			{Ref: 3, Author: "u1", Body: "a file", At: at.Add(2 * time.Minute), Files: []File{{Ref: "0123456789abcdef0123456789abcdef", Name: "a.txt", Mime: "text/plain", Bytes: 5}},
				Poll: &Poll{Options: []Option{{Label: "yes", Votes: []string{"u1"}}, {Label: "no"}}}}},
		"r2": {{Ref: 9, Author: "u1", Body: "in the vault", At: at}},
	}
	for i := range m.Rooms {
		w.Room(&m.Rooms[i])
		for j := range said[m.Rooms[i].Ref] {
			if err := w.Message(&said[m.Rooms[i].Ref][j]); err != nil {
				t.Fatal(err)
			}
		}
	}
	w.Entry(FileEntry("0123456789abcdef0123456789abcdef"), strings.NewReader("hello"))
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	f.Close()

	z, err := Open(path, roomy)
	if err != nil {
		t.Fatal(err)
	}
	defer z.Close()
	if !IsPiazza(z) || IsSlack(z) {
		t.Fatal("the export is not taken for piazza's own")
	}
	src, err := ReadPiazza(z)
	if err != nil {
		t.Fatal(err)
	}
	back := src.Manifest()
	if back.Format != Format || back.Version != Version || len(back.People) != 2 || len(back.Rooms) != 2 || back.Groups[0].Members[1] != "u2" {
		t.Fatalf("the manifest came back as %+v", back)
	}
	for i := range back.Rooms {
		var got []Message
		if err := src.Messages(&back.Rooms[i], nil, func(m *Message) error { got = append(got, *m); return nil }); err != nil {
			t.Fatal(err)
		}
		want := said[back.Rooms[i].Ref]
		if len(got) != len(want) {
			t.Fatalf("room %s: %d messages back of %d", back.Rooms[i].Ref, len(got), len(want))
		}
		for j := range got {
			if got[j].Body != want[j].Body || got[j].ThreadRoot != want[j].ThreadRoot || len(got[j].Reactions) != len(want[j].Reactions) {
				t.Errorf("room %s message %d: %+v, want %+v", back.Rooms[i].Ref, j, got[j], want[j])
			}
		}
		if back.Rooms[i].Ref == "r1" {
			rc, size, err := src.File(&got[2].Files[0])
			if err != nil || size != 5 {
				t.Fatalf("the file: %v (%d bytes)", err, size)
			}
			raw, _ := io.ReadAll(rc)
			rc.Close()
			if string(raw) != "hello" || got[2].Poll == nil || got[2].Poll.Options[0].Votes[0] != "u1" || got[1].Edits[0].Body != "an aswer" {
				t.Errorf("the file, the poll or the edit came back wrong: %q %+v %+v", raw, got[2].Poll, got[1].Edits)
			}
		}
	}
	// a file the archive does not carry is missing, and a name that is a
	// path is refused, not looked for
	if _, _, err := src.File(&File{Ref: "ffffffffffffffffffffffffffffffff"}); !errors.Is(err, ErrMissing) {
		t.Errorf("a missing file: %v", err)
	}
	if _, _, err := src.File(&File{Ref: "../workspace.json"}); !errors.Is(err, ErrUnsafe) {
		t.Errorf("a file named by a path: %v", err)
	}
}

func TestAPiazzaArchiveThatPointsElsewhereIsRefused(t *testing.T) {
	manifest := `{"format":"piazza-workspace","version":1,"rooms":[{"ref":"r1","kind":"public","messages":"../../etc/passwd"}]}`
	z, err := Open(zipOf(t, map[string][]byte{"workspace.json": []byte(manifest)}), roomy)
	if err != nil {
		t.Fatal(err)
	}
	defer z.Close()
	if _, err := ReadPiazza(z); !errors.Is(err, ErrUnsafe) {
		t.Errorf("a room whose messages are elsewhere: %v", err)
	}
	newer := `{"format":"piazza-workspace","version":99,"rooms":[]}`
	z2, _ := Open(zipOf(t, map[string][]byte{"workspace.json": []byte(newer)}), roomy)
	defer z2.Close()
	var format FormatError
	if _, err := ReadPiazza(z2); !errors.As(err, &format) {
		t.Errorf("a newer archive: %v", err)
	}
	other := `{"format":"something-else","version":1}`
	z3, _ := Open(zipOf(t, map[string][]byte{"workspace.json": []byte(other)}), roomy)
	defer z3.Close()
	if _, err := ReadPiazza(z3); !errors.As(err, &format) {
		t.Errorf("a stranger's json: %v", err)
	}
}

// names stands in for the workspace being imported
type names map[string]string

func (n names) Person(ref string) string { return n["@"+ref] }
func (n names) Room(ref string) string   { return n["#"+ref] }

func TestSlackExport(t *testing.T) {
	z, err := Open(slackZip(t), roomy)
	if err != nil {
		t.Fatal(err)
	}
	defer z.Close()
	if !IsSlack(z) || IsPiazza(z) {
		t.Fatal("the fixture is not taken for Slack's export")
	}
	src, err := ReadSlack(z)
	if err != nil {
		t.Fatal(err)
	}
	m := src.Manifest()

	people := map[string]Person{}
	for _, p := range m.People {
		people[p.Ref] = p
	}
	if len(m.People) != 5 {
		t.Errorf("%d people; want 5, the one whose id is a path left out", len(m.People))
	}
	switch {
	case people["U0ADA0001"].Role != "admin" || people["U0ADA0001"].Email != "ada@example.test" || people["U0ADA0001"].DisplayName != "Ada":
		t.Errorf("Slack's owner: %+v", people["U0ADA0001"])
	case people["U0BRU0002"].Email != "bruno@example.test" || people["U0BRU0002"].DisplayName != "Bruno Rossi":
		t.Errorf("an address is read in lower case, and a name falls back to the real one: %+v", people["U0BRU0002"])
	case people["U0CAR0003"].Role != "guest":
		t.Errorf("a restricted account is a guest: %+v", people["U0CAR0003"])
	case people["U0OLD0004"].Away != "deactivated":
		t.Errorf("a deleted account is away: %+v", people["U0OLD0004"])
	case !people["B0BOT0005"].Bot || people["B0BOT0005"].Email != "":
		t.Errorf("a bot is found by no address: %+v", people["B0BOT0005"])
	}

	rooms := map[string]Room{}
	for _, r := range m.Rooms {
		rooms[r.Ref] = r
	}
	switch {
	case len(m.Rooms) != 5:
		t.Errorf("%d rooms; want 5", len(m.Rooms))
	case rooms["C0GEN0001"].Kind != "public" || !rooms["C0GEN0001"].Default || rooms["C0GEN0001"].Address != "general":
		t.Errorf("general: %+v", rooms["C0GEN0001"])
	case !rooms["C0RAN0002"].Archived || rooms["C0RAN0002"].Topic != "Anything at all":
		t.Errorf("an archived channel with only a purpose: %+v", rooms["C0RAN0002"])
	case rooms["G0SEC0001"].Kind != "private" || len(rooms["G0SEC0001"].Members) != 2:
		t.Errorf("a private channel: %+v", rooms["G0SEC0001"])
	case rooms["D0DM00001"].Kind != "dm" || len(rooms["D0DM00001"].Members) != 2:
		t.Errorf("a conversation: %+v", rooms["D0DM00001"])
	case rooms["G0MPI0001"].Kind != "dm" || len(rooms["G0MPI0001"].Members) != 3:
		t.Errorf("a conversation of three: %+v", rooms["G0MPI0001"])
	}

	here := names{"@U0ADA0001": "ada", "@U0BRU0002": "bruno-2", "#C0RAN0002": "random"}
	general := rooms["C0GEN0001"]
	var got []*Message
	if err := src.Messages(&general, here, func(m *Message) error { got = append(got, m); return nil }); err != nil {
		t.Fatal(err)
	}
	if len(got) != 8 {
		for _, m := range got {
			t.Logf("%d %q", m.Ref, m.Body)
		}
		t.Fatalf("%d messages in general; want 8: no join notice, no empty message", len(got))
	}
	root, answer, broadcast, file, bot, code, orphan, list := got[0], got[1], got[2], got[3], got[4], got[5], got[6], got[7]
	if root.Body != "Welcome @bruno-2! See #random and **read the rules** first" {
		t.Errorf("mentions, a channel link and mrkdwn: %q", root.Body)
	}
	if !root.Pinned || root.ThreadRoot != 0 || root.Author != "U0ADA0001" || !root.At.Equal(time.Unix(1600000100, 100_000).UTC()) {
		t.Errorf("the root: %+v", root)
	}
	if len(root.Reactions) != 2 || root.Reactions[0].Emoji != "👍" || len(root.Reactions[0].People) != 2 || root.Reactions[1].Emoji != "❤️" {
		t.Errorf("reactions, a skin tone read past and Slack's own emoji left out: %+v", root.Reactions)
	}
	if answer.ThreadRoot != root.Ref || answer.AlsoInRoom || answer.EditedAt == nil || answer.Body != "Thanks! _happy_ to be here & ~~ready~~" {
		t.Errorf("an edited answer: %+v %q", answer, answer.Body)
	}
	if broadcast.ThreadRoot != root.Ref || !broadcast.AlsoInRoom {
		t.Errorf("an answer said in the room too: %+v", broadcast)
	}
	if !strings.Contains(file.Body, "📎 deck.pdf (not carried over from Slack)") || strings.Contains(file.Body, "files.slack.com") || len(file.Files) != 0 {
		t.Errorf("a file is a line, never fetched: %q", file.Body)
	}
	if bot.Author != "" || bot.Name != "deploys" || bot.Body != "Deployed `v1.2` to production (https://example.test/app)" {
		t.Errorf("a bot's message: %+v %q", bot, bot.Body)
	}
	if code.Body != "```\ncode block\n```" {
		t.Errorf("a block of code: %q", code.Body)
	}
	if orphan.ThreadRoot == 0 || orphan.Author != "U0OLD0004" {
		t.Errorf("an answer to a thread not in the export keeps saying so, for the import to settle: %+v", orphan)
	}
	if list.Body != "> quoted\n- one\n- two" {
		t.Errorf("a quote and a list: %q", list.Body)
	}

	random := rooms["C0RAN0002"]
	var lunch []*Message
	src.Messages(&random, here, func(m *Message) error { lunch = append(lunch, m); return nil })
	if len(lunch) != 1 || lunch[0].Body != "@channel lunch?" {
		t.Errorf("<!channel>: %+v", lunch)
	}

	if _, _, err := src.File(&File{Ref: "F0001"}); !errors.Is(err, ErrMissing) {
		t.Errorf("a Slack file is never there: %v", err)
	}
	skipped := map[string]int{}
	for _, s := range src.Skipped() {
		skipped[s.Code] = s.Count
	}
	if skipped["slack-notices"] != 1 || skipped["slack-files"] != 1 || skipped["slack-reactions"] != 1 || skipped["slack-empty"] != 1 {
		t.Errorf("what was left out: %v", skipped)
	}
}

func TestSlackTimestamps(t *testing.T) {
	for ts, want := range map[string]int64{"1600000100.000100": 1600000100000100, "1600000100": 1600000100000000, "1600000100.5": 1600000100500000, "": 0, "abc": 0, "-5.1": 0, "99999999999999999999.1": 0} {
		if got := tsRef(ts); got != want {
			t.Errorf("tsRef(%q) = %d, want %d", ts, got, want)
		}
	}
	if SlackEmoji("thumbsup::skin-tone-3") != "👍" || SlackEmoji("partyparrot") != "" {
		t.Error("SlackEmoji")
	}
}
