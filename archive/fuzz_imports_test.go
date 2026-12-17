package archive

import (
	"archive/zip"
	"bytes"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"sync/atomic"
	"testing"
)

// The readers of Mattermost's, Discord's and Slack's exports, given any
// bytes: none panics, none reads past the limits, and whatever a Source
// hands on is a ref that names no path. Seeds are the fixtures.

var fuzzLimits = Limits{Entries: 50, Total: 4 << 20, Entry: 1 << 20}

func zipBytes(entries map[string][]byte) []byte {
	var b bytes.Buffer
	w := zip.NewWriter(&b)
	for name, raw := range entries {
		e, _ := w.Create(name)
		e.Write(raw)
	}
	w.Close()
	return b.Bytes()
}

// drain reads every room of a source, every file and every emoji
func drain(t *testing.T, src Source) {
	m := src.Manifest()
	for _, p := range m.People {
		if !ValidRef(p.Ref) {
			t.Fatalf("a person's ref is not a word: %q", p.Ref)
		}
	}
	for i := range m.Emoji {
		if rc, _, err := src.Emoji(&m.Emoji[i]); err == nil {
			io.Copy(io.Discard, rc)
			rc.Close()
		}
	}
	for i := range m.Rooms {
		r := m.Rooms[i]
		if !ValidRef(r.Ref) {
			t.Fatalf("a room's ref is not a word: %q", r.Ref)
		}
		src.Messages(&r, fuzzNames{}, func(msg *Message) error {
			for j := range msg.Files {
				if rc, _, err := src.File(&msg.Files[j]); err == nil {
					n, _ := io.Copy(io.Discard, rc)
					rc.Close()
					if n > fuzzLimits.Entry {
						t.Fatalf("a file read past its limit: %d", n)
					}
				}
			}
			return nil
		})
	}
	_ = src.Skipped()
}

// spoolIn is a spool's name of its own in a folder made once: a folder a
// run is slow on Windows
var spools atomic.Int64

func spoolIn(dir string) string {
	return filepath.Join(dir, "spool-"+strconv.FormatInt(spools.Add(1), 10))
}

func readZip(t *testing.T, data []byte, read func(*Zip) (Source, error)) {
	z, err := newZip(bytes.NewReader(data), int64(len(data)), fuzzLimits)
	if err != nil {
		return
	}
	src, err := read(z)
	if err != nil {
		return
	}
	drain(t, src)
	if c, ok := src.(io.Closer); ok {
		c.Close()
	}
}

func FuzzMattermostZip(f *testing.F) {
	if raw, err := dirZipBytes("mattermost", nil); err == nil {
		f.Add(raw)
	}
	dir := f.TempDir()
	f.Fuzz(func(t *testing.T, data []byte) {
		spool := spoolIn(dir)
		readZip(t, data, func(z *Zip) (Source, error) {
			if !IsMattermost(z) {
				return nil, ErrMissing
			}
			return ReadMattermost(z, "", spool)
		})
	})
}

// the lines alone, in a zip made around them: where the fuzzer spends its time
func FuzzMattermostLines(f *testing.F) {
	if raw, err := os.ReadFile(filepath.Join("testdata", "mattermost", "import.jsonl")); err == nil {
		f.Add(raw)
	}
	f.Add([]byte(`{"type":"post","post":{"team":"a","channel":"b","user":"c","message":"@c hi","create_at":1,"replies":[{"user":"c","create_at":0}],"attachments":[{"path":"../x"}]}}`))
	dir := f.TempDir()
	f.Fuzz(func(t *testing.T, lines []byte) {
		data := zipBytes(map[string][]byte{"import.jsonl": lines, "data/x": []byte("x")})
		spool := spoolIn(dir)
		readZip(t, data, func(z *Zip) (Source, error) { return ReadMattermost(z, "", spool) })
	})
}

func FuzzDiscordZip(f *testing.F) {
	if raw, err := dirZipBytes("discord", nil); err == nil {
		f.Add(raw)
	}
	f.Fuzz(func(t *testing.T, data []byte) {
		readZip(t, data, func(z *Zip) (Source, error) { return ReadDiscord(z, "") })
	})
}

// one channel's file, and a thread of it, in a zip made around them
func FuzzDiscordChannel(f *testing.F) {
	entries, _ := os.ReadDir(filepath.Join("testdata", "discord"))
	for _, e := range entries {
		if !e.IsDir() {
			if raw, err := os.ReadFile(filepath.Join("testdata", "discord", e.Name())); err == nil {
				f.Add(raw)
			}
		}
	}
	f.Fuzz(func(t *testing.T, doc []byte) {
		data := zipBytes(map[string][]byte{"c.json": doc, "c.json_Files/a.png": []byte("x"),
			"t.json": []byte(`{"guild":{"id":"900"},"channel":{"id":"113","type":"GuildPublicThread","categoryId":"111","name":"t"},"messages":[{"id":"5","timestamp":"2024-01-01T00:00:00Z","content":"x","author":{"id":"1","name":"a"}}]}`)})
		readZip(t, data, func(z *Zip) (Source, error) { return ReadDiscord(z, "") })
	})
}

func FuzzDiscordText(f *testing.F) {
	f.Add("<@1> <@!22> <#3> <@&4> <:a:5> <a:b_c:6> <t:1700000000:R> <t:99999999999999>")
	f.Fuzz(func(t *testing.T, s string) {
		_ = DiscordText(s, fuzzNames{}, func(id string) string { return "e" + id })
		_ = DiscordText(s, nil, nil)
	})
}

// any bytes through the scanner that cuts values out of a stream
func FuzzStream(f *testing.F) {
	f.Add([]byte(`{"a":[1,"x\"]",{"b":null}],"messages":[{},[],"s",true,-1.5e3]}`))
	f.Add([]byte(`{"a":"\\"}`))
	f.Fuzz(func(t *testing.T, data []byte) {
		s := newStream(bytes.NewReader(data))
		s.object(func(key string) error {
			if key == "messages" {
				return s.array(1<<10, func(raw []byte) error {
					if len(raw) > 1<<10 {
						t.Fatalf("a value past its bytes: %d", len(raw))
					}
					return nil
				})
			}
			return s.skip()
		})
	})
}

// a day of Slack's, with files in the zip and named outside it
func FuzzSlackDay(f *testing.F) {
	if raw, err := os.ReadFile(filepath.Join("testdata", "slack", "general", "2020-09-13.json")); err == nil {
		f.Add(raw)
	}
	f.Fuzz(func(t *testing.T, day []byte) {
		data := zipBytes(map[string][]byte{
			"users.json":                 []byte(`[{"id":"U0ADA0001","name":"ada"}]`),
			"channels.json":              []byte(`[{"id":"C0GEN0001","name":"general"}]`),
			"general/2020-09-13.json":    day,
			"__uploads/F0001/deck.pdf":   []byte("%PDF"),
			"general/attachments/F2-a.b": []byte("x"),
		})
		readZip(t, data, func(z *Zip) (Source, error) {
			src, err := ReadSlack(z)
			if err == nil {
				src.(Fetchable).Remote(100)
			}
			return src, err
		})
	})
}
