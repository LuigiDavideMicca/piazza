package sealed

import (
	"bytes"
	"crypto/rand"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func filesOf(t *testing.T, current string, previous ...string) *Files {
	t.Helper()
	f := ringOf(t, current, previous...).Files()
	if !f.Seals() {
		t.Fatal("a keyring made of a DATA_KEY does not seal files")
	}
	return f
}

func sealBytes(t *testing.T, f *Files, name string, plain []byte) []byte {
	t.Helper()
	r, err := f.SealFile(name, bytes.NewReader(plain))
	if err != nil {
		t.Fatal(err)
	}
	out, err := io.ReadAll(r)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func openBytes(f *Files, name string, stored []byte) ([]byte, error) {
	r, err := f.OpenFile(name, bytes.NewReader(stored), int64(len(stored)))
	if err != nil {
		return nil, err
	}
	return io.ReadAll(r)
}

func randomBytes(n int) []byte {
	b := make([]byte, n)
	rand.Read(b)
	return b
}

// every size around the edges of a segment: an empty file, a byte, a
// segment less one, a segment, a segment and one, and a few segments
func TestFilesRoundTrip(t *testing.T) {
	f := filesOf(t, keyA)
	for _, n := range []int{0, 1, 100, FileSegment - 1, FileSegment, FileSegment + 1, 3 * FileSegment, 3*FileSegment + 7} {
		plain := randomBytes(n)
		stored := sealBytes(t, f, "abc", plain)
		if int64(len(stored)) != SealedFileSize(int64(n)) {
			t.Fatalf("%d bytes sealed are %d, SealedFileSize says %d", n, len(stored), SealedFileSize(int64(n)))
		}
		if id, ok := SealedFile(stored); !ok || id != f.KeyID() {
			t.Fatalf("%d bytes: the head does not say the current key sealed it (%q, %v)", n, id, ok)
		}
		got, err := openBytes(f, "abc", stored)
		if err != nil || !bytes.Equal(got, plain) {
			t.Fatalf("%d bytes: round trip gave %d bytes, err %v", n, len(got), err)
		}
	}
}

// the same file sealed twice is two different sealed files, and neither
// holds the plain bytes
func TestSealedFileHidesTheFile(t *testing.T) {
	f := filesOf(t, keyA)
	plain := bytes.Repeat([]byte("the minutes of the meeting "), 5000)
	a, b := sealBytes(t, f, "abc", plain), sealBytes(t, f, "abc", plain)
	if bytes.Equal(a, b) {
		t.Fatal("the same file sealed twice is the same bytes: its key is not its own")
	}
	if bytes.Contains(a, []byte("the minutes")) {
		t.Fatal("the sealed file holds the words of the file")
	}
}

// a range is read a segment at a time, from wherever it is asked
func TestSealedFileSeeks(t *testing.T) {
	f := filesOf(t, keyA)
	plain := randomBytes(5*FileSegment + 123)
	stored := sealBytes(t, f, "abc", plain)
	r, err := f.OpenFile("abc", bytes.NewReader(stored), int64(len(stored)))
	if err != nil {
		t.Fatal(err)
	}
	if end, _ := r.Seek(0, io.SeekEnd); end != int64(len(plain)) {
		t.Fatalf("the end is at %d, the file is %d bytes", end, len(plain))
	}
	for _, at := range []int64{0, 1, FileSegment - 3, FileSegment, 2*FileSegment + 9, int64(len(plain)) - 5, 77} {
		if _, err := r.Seek(at, io.SeekStart); err != nil {
			t.Fatal(err)
		}
		got := make([]byte, 10)
		n, err := io.ReadFull(r, got)
		want := plain[at:min(int(at)+10, len(plain))]
		if !bytes.Equal(got[:n], want) || (err != nil && n != len(want)) {
			t.Fatalf("at %d: got %x, want %x (err %v)", at, got[:n], want, err)
		}
	}
}

// what was changed, cut, moved or swapped does not open, and the error
// says why without saying what
func TestSealedFileRefusesWhatWasTouched(t *testing.T) {
	f := filesOf(t, keyA)
	plain := randomBytes(3*FileSegment + 10)
	stored := sealBytes(t, f, "abc", plain)
	seg := FileSegment + fileTag

	flip := func(at int) []byte {
		c := bytes.Clone(stored)
		c[at] ^= 1
		return c
	}
	cases := map[string]struct {
		name   string
		stored []byte
	}{
		"a bit of the file's key":           {"abc", flip(FileHeaderSize - 3)},
		"a bit of the key's nonce":          {"abc", flip(len(fileMagic) + 6)},
		"a bit of the first segment":        {"abc", flip(FileHeaderSize + 5)},
		"a bit of the last segment's tag":   {"abc", flip(len(stored) - 1)},
		"cut after the second segment":      {"abc", stored[:FileHeaderSize+2*seg]},
		"cut inside the last segment":       {"abc", stored[:len(stored)-3]},
		"a byte after the end":              {"abc", append(bytes.Clone(stored), 0)},
		"kept under another name":           {"abd", stored},
		"cut inside the head":               {"abc", stored[:FileHeaderSize-1]},
		"a segment repeated, the last cut":  {"abc", append(bytes.Clone(stored[:FileHeaderSize+seg]), stored[FileHeaderSize:]...)},
		"the first two segments swapped":    {"abc", swap(stored, FileHeaderSize, seg)},
		"a head moved from another file":    {"abc", append(bytes.Clone(sealBytes(t, f, "abc", plain)[:FileHeaderSize]), stored[FileHeaderSize:]...)},
		"the key id changed to another one": {"abc", flip(len(fileMagic) + 2)},
	}
	for what, c := range cases {
		got, err := openBytes(f, c.name, c.stored)
		if err == nil {
			t.Errorf("%s: opened, %d bytes", what, len(got))
			continue
		}
		if !errors.Is(err, ErrRefused) && !errors.Is(err, ErrFileCut) && !errors.Is(err, ErrUnknownKey) {
			t.Errorf("%s: %v is not a refusal", what, err)
		}
	}
}

func swap(stored []byte, from, seg int) []byte {
	c := bytes.Clone(stored)
	copy(c[from:from+seg], stored[from+seg:from+2*seg])
	copy(c[from+seg:from+2*seg], stored[from:from+seg])
	return c
}

// an empty file whose one tag is changed is refused, not read as empty
func TestAnEmptySealedFileIsChecked(t *testing.T) {
	f := filesOf(t, keyA)
	stored := sealBytes(t, f, "abc", nil)
	stored[len(stored)-1] ^= 1
	if _, err := openBytes(f, "abc", stored); !errors.Is(err, ErrRefused) {
		t.Fatalf("an empty file with its tag changed: %v", err)
	}
}

// a previous DATA_KEY still opens and never seals; a key that is gone
// says so
func TestSealedFilesAcrossKeys(t *testing.T) {
	old := filesOf(t, keyA)
	stored := sealBytes(t, old, "abc", []byte("hello"))
	rotated := filesOf(t, keyB, keyA)
	if rotated.KeyID() == old.KeyID() {
		t.Fatal("the new key is named as the old one")
	}
	if got, err := openBytes(rotated, "abc", stored); err != nil || string(got) != "hello" {
		t.Fatalf("the previous key does not open: %q %v", got, err)
	}
	if id, _ := SealedFile(sealBytes(t, rotated, "abc", []byte("x"))); id != rotated.KeyID() {
		t.Fatal("a new file is not sealed with the current key")
	}
	gone := filesOf(t, keyB)
	if _, err := openBytes(gone, "abc", stored); !errors.Is(err, ErrUnknownKey) {
		t.Fatalf("a key that is gone: %v", err)
	}
	if gone.Opens(old.KeyID()) || !rotated.Opens(old.KeyID()) {
		t.Fatal("Opens does not say which keys are held")
	}
}

// the key derived from SESSION_SECRET seals values and never files: it is
// replaced with the cookies' key, and a file must not go with it
func TestSessionSecretSealsNoFile(t *testing.T) {
	src, err := SessionSecret("a-session-secret-of-at-least-32-characters")
	if err != nil {
		t.Fatal(err)
	}
	k, err := New(src)
	if err != nil {
		t.Fatal(err)
	}
	f := k.Files()
	if f.Seals() || f.KeyID() != "" || f.WordsKeys() != nil {
		t.Fatal("a SESSION_SECRET seals files")
	}
	if _, err := f.SealFile("abc", bytes.NewReader(nil)); !errors.Is(err, ErrNoKey) {
		t.Fatalf("sealing without a DATA_KEY: %v", err)
	}
	// a DATA_KEY in DATA_KEY_PREVIOUS still opens, without sealing
	data, _ := DataKey(keyA)
	k, _ = New(src, data)
	if k.Files().Seals() || !k.Files().Opens(filesOf(t, keyA).KeyID()) {
		t.Fatal("a previous DATA_KEY behind a SESSION_SECRET does not open, or seals")
	}
	var nilRing *Keyring
	if nilRing.Files().Seals() {
		t.Fatal("no keyring seals")
	}
}

// the files' key is neither the values' key nor the words'
func TestFileKeysAreTheirOwn(t *testing.T) {
	k := ringOf(t, keyA)
	f := k.Files()
	if f.KeyID() == k.keys[0].id {
		t.Fatal("files are named by the values' key id: the two keys are one")
	}
	w := f.WordsKeys()
	if len(w) != 1 || w[0].ID != f.KeyID() {
		t.Fatalf("words keys: %+v", w)
	}
	if bytes.Equal(w[0].key, k.keys[0].src.secret) {
		t.Fatal("the words' key is the DATA_KEY itself")
	}
}

// a pair is the same number under one key, another under another key, and
// a list gives each pair once
func TestBlindIndex(t *testing.T) {
	a, b := filesOf(t, keyA).WordsKeys()[0], filesOf(t, keyB).WordsKeys()[0]
	pair := int32('b'<<16 | 'u')
	if a.Blind(pair) != a.Blind(pair) {
		t.Fatal("a pair is not the same number twice")
	}
	if a.Blind(pair) == b.Blind(pair) || a.Blind(pair) == pair {
		t.Fatal("a pair is the same number under two keys, or is itself")
	}
	if got := a.BlindAll([]int32{1, 2, 1, 3, 2}); len(got) != 3 {
		t.Fatalf("BlindAll kept %d of three grams", len(got))
	}
}

// a file that is not sealed is said to be so, whatever it begins with
func TestSealedFileHead(t *testing.T) {
	for _, head := range [][]byte{nil, []byte("%PDF-1.7"), []byte("\x89PNG\r\n\x1a\n\x00\x00\x00"), []byte(fileMagic)} {
		if _, ok := SealedFile(head); ok {
			t.Errorf("%q is taken for a sealed file", head)
		}
	}
}

// DATA_KEY_FILE: the key out of the environment, in a file a secret mount
// gives. Its first line seals, the lines after it open; with DATA_KEY also
// set, or nothing in it, the boot is refused
func TestLoadFromAKeyFile(t *testing.T) {
	dir := t.TempDir()
	write := func(name, body string) string {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
		return path
	}
	session := "a session secret of forty characters....."
	old := filesOf(t, keyA)
	path := write("key", "# the key of this piazza\n"+keyB+"\n\n"+keyA+"\n")
	ring, note, err := Load(env(map[string]string{"DATA_KEY_FILE": path, "SESSION_SECRET": session}))
	if err != nil || ring == nil {
		t.Fatalf("a key file: %v", err)
	}
	if strings.Contains(note, "SESSION_SECRET") {
		t.Fatalf("a key file is taken for no key: %q", note)
	}
	if got := ring.Files().KeyID(); got != filesOf(t, keyB).KeyID() {
		t.Fatal("the first line of the file is not the key that seals")
	}
	if !ring.Files().Opens(old.KeyID()) {
		t.Fatal("the second line of the file does not open")
	}
	same, _, _ := Load(env(map[string]string{"DATA_KEY": keyB}))
	if same.Marker() != ring.Marker() {
		t.Fatal("a key in a file seals values otherwise than the same key in DATA_KEY")
	}

	for what, vars := range map[string]map[string]string{
		"both set":         {"DATA_KEY_FILE": path, "DATA_KEY": keyA},
		"a file not there": {"DATA_KEY_FILE": filepath.Join(dir, "none")},
		"an empty file":    {"DATA_KEY_FILE": write("empty", "# nothing\n\n")},
		"a short key":      {"DATA_KEY_FILE": write("short", keyA[:20]+"\n")},
		"a short second":   {"DATA_KEY_FILE": write("second", keyA+"\nabc\n")},
		"a directory":      {"DATA_KEY_FILE": dir},
	} {
		if ring, _, err := Load(env(vars)); err == nil || ring != nil {
			t.Errorf("%s: not refused", what)
		} else if strings.Contains(err.Error(), keyA) || strings.Contains(err.Error(), keyB) {
			t.Errorf("%s: the refusal names a key: %v", what, err)
		}
	}
}
