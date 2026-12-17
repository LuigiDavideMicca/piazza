package storage

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"piazza/sealed"
)

const (
	testKeyA = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"
	testKeyB = "ffeeddccbbaa99887766554433221100ffeeddccbbaa99887766554433221100"
)

func filesWith(t *testing.T, current string, previous ...string) *sealed.Files {
	t.Helper()
	vars := map[string]string{"DATA_KEY": current}
	if len(previous) > 0 {
		vars["DATA_KEY_PREVIOUS"] = previous[0]
	}
	ring, _, err := sealed.Load(func(k string) string { return vars[k] })
	if err != nil {
		t.Fatal(err)
	}
	return ring.Files()
}

// A sealing store is a store as the app asks of every one: the same suite,
// on the disk and in a bucket.
func TestDiskSealed(t *testing.T) {
	dir := t.TempDir()
	disk, err := New(Settings{Dir: dir})
	if err != nil {
		t.Fatal(err)
	}
	s := Sealed(disk, filesWith(t, testKeyA))
	suite(t, s)
	sealedSuite(t, s, func(k string) []byte {
		b, err := os.ReadFile(filepath.Join(dir, filepath.FromSlash(k)))
		if err != nil {
			t.Fatal(err)
		}
		return b
	})
}

func TestS3Sealed(t *testing.T) {
	endpoint := os.Getenv("STORAGE_TEST_S3_ENDPOINT")
	if endpoint == "" {
		t.Skip("no bucket to test against: STORAGE_TEST_S3_ENDPOINT is not set")
	}
	bucket, err := New(Settings{
		Kind: "s3", Endpoint: endpoint, Bucket: os.Getenv("STORAGE_TEST_S3_BUCKET"),
		AccessKey: os.Getenv("STORAGE_TEST_S3_ACCESS_KEY"), SecretKey: os.Getenv("STORAGE_TEST_S3_SECRET_KEY"),
		Prefix: "test-sealed-" + key()[:8], PathStyle: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	s := Sealed(bucket, filesWith(t, testKeyA))
	if Bucket(s) == nil {
		t.Fatal("the bucket under a sealing store is not found")
	}
	suite(t, s)
	sealedSuite(t, s, func(k string) []byte {
		o, err := Raw(s).Open(context.Background(), k)
		if err != nil {
			t.Fatal(err)
		}
		defer o.Close()
		b, _ := io.ReadAll(o)
		return b
	})
}

// raw reads a file as it is kept, past the store
func sealedSuite(t *testing.T, s Store, raw func(key string) []byte) {
	ctx := context.Background()
	marker := []byte("a line nobody else wrote, 7f3a")
	body := append(bytes.Repeat([]byte("x"), 70_000), marker...)

	t.Run("what is kept is sealed, and what is read is the file", func(t *testing.T) {
		k := key()
		info, err := s.Put(ctx, k, bytes.NewReader(body), int64(len(body)), PutOptions{ContentType: "text/plain"})
		if err != nil {
			t.Fatal(err)
		}
		defer s.Delete(ctx, k)
		if info.Size != int64(len(body)) {
			t.Errorf("Put says %d bytes, the file is %d", info.Size, len(body))
		}
		kept := raw(k)
		if bytes.Contains(kept, marker) {
			t.Fatal("the file is kept as it came")
		}
		if int64(len(kept)) != sealed.SealedFileSize(int64(len(body))) {
			t.Errorf("kept %d bytes, a sealed file of %d is %d", len(kept), len(body), sealed.SealedFileSize(int64(len(body))))
		}
		id, isSealed, err := Form(ctx, s, k)
		if err != nil || !isSealed || id == "" {
			t.Fatalf("Form: %q %v %v", id, isSealed, err)
		}
		st, err := s.Stat(ctx, k)
		if err != nil || st.Size != int64(len(body)) {
			t.Fatalf("Stat: %d bytes, %v", st.Size, err)
		}
	})

	t.Run("a size unknown is counted as it comes", func(t *testing.T) {
		k := key()
		info, err := s.Put(ctx, k, io.MultiReader(bytes.NewReader(body)), -1, PutOptions{})
		if err != nil {
			t.Fatal(err)
		}
		defer s.Delete(ctx, k)
		if info.Size != int64(len(body)) {
			t.Errorf("Put of an unknown size says %d bytes, the file is %d", info.Size, len(body))
		}
		o, err := s.Open(ctx, k)
		if err != nil {
			t.Fatal(err)
		}
		got, _ := io.ReadAll(o)
		o.Close()
		if !bytes.Equal(got, body) {
			t.Fatal("a file of unknown size does not come back whole")
		}
	})

	t.Run("more than the limit keeps nothing", func(t *testing.T) {
		k := key()
		_, err := s.Put(ctx, k, bytes.NewReader(body), -1, PutOptions{Max: int64(len(body) - 1)})
		if err == nil {
			s.Delete(ctx, k)
			t.Fatal("a file larger than the limit was kept")
		}
		if _, err := s.Open(ctx, k); !errors.Is(err, ErrNotFound) {
			t.Fatalf("after a refused put: %v", err)
		}
	})

	t.Run("a download with a range is answered from the sealed file", func(t *testing.T) {
		k := key()
		s.Put(ctx, k, bytes.NewReader(body), int64(len(body)), PutOptions{})
		defer s.Delete(ctx, k)
		o, err := s.Open(ctx, k)
		if err != nil {
			t.Fatal(err)
		}
		defer o.Close()
		r := httptest.NewRequest("GET", "/", nil)
		r.Header.Set("Range", "bytes=65530-65545")
		w := httptest.NewRecorder()
		http.ServeContent(w, r, "", o.Info().ModTime, o)
		if w.Code != http.StatusPartialContent || !bytes.Equal(w.Body.Bytes(), body[65530:65546]) {
			t.Fatalf("range across two segments: %d %q", w.Code, w.Body.Bytes())
		}
	})
}

// a file kept before files were sealed is read as it is, and Reseal seals
// it; a file sealed with a previous key is sealed again with the current
// one; and without a DATA_KEY files are kept as they come
func TestResealAndPlainFiles(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	disk, err := New(Settings{Dir: dir})
	if err != nil {
		t.Fatal(err)
	}
	read := func(s Store, k string) []byte {
		o, err := s.Open(ctx, k)
		if err != nil {
			t.Fatalf("open %s: %v", k, err)
		}
		defer o.Close()
		b, err := io.ReadAll(o)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	body := bytes.Repeat([]byte("an old file "), 9000)

	// as an instance without a DATA_KEY keeps them
	plainStore := Sealed(disk, (&sealed.Keyring{}).Files())
	k := "avatars/" + key()
	if _, err := plainStore.Put(ctx, k, bytes.NewReader(body), int64(len(body)), PutOptions{}); err != nil {
		t.Fatal(err)
	}
	if _, isSealed, _ := Form(ctx, plainStore, k); isSealed {
		t.Fatal("a store without a DATA_KEY sealed a file")
	}
	if err := Reseal(ctx, plainStore, k); err != nil {
		t.Fatal(err)
	}

	// a DATA_KEY is set: the old file is read as it is, then sealed
	first := filesWith(t, testKeyA)
	s := Sealed(disk, first)
	if !bytes.Equal(read(s, k), body) {
		t.Fatal("a file kept as it came does not read through a sealing store")
	}
	if err := Reseal(ctx, s, k); err != nil {
		t.Fatal(err)
	}
	if id, isSealed, _ := Form(ctx, s, k); !isSealed || id != first.KeyID() {
		t.Fatalf("after Reseal: %q %v", id, isSealed)
	}
	if !bytes.Equal(read(s, k), body) {
		t.Fatal("a resealed file does not read back")
	}

	// the key changes, the old one kept as previous: read, then sealed again
	second := filesWith(t, testKeyB, testKeyA)
	rotated := Sealed(disk, second)
	if !bytes.Equal(read(rotated, k), body) {
		t.Fatal("a file sealed with the previous key does not read")
	}
	if err := Reseal(ctx, rotated, k); err != nil {
		t.Fatal(err)
	}
	if id, _, _ := Form(ctx, rotated, k); id != second.KeyID() {
		t.Fatal("Reseal did not seal again with the current key")
	}

	// the previous key gone: what it sealed would not open, what was sealed
	// again does
	alone := Sealed(disk, filesWith(t, testKeyB))
	if !bytes.Equal(read(alone, k), body) {
		t.Fatal("after the pass the previous key is still needed")
	}
	old := key()
	Sealed(disk, first).Put(ctx, old, bytes.NewReader(body), int64(len(body)), PutOptions{})
	if _, err := alone.Open(ctx, old); !errors.Is(err, sealed.ErrUnknownKey) {
		t.Fatalf("a file sealed with a key that is gone: %v", err)
	}

	// a file moved to another name does not open there
	moved := key()
	if err := os.Rename(filepath.Join(dir, old), filepath.Join(dir, moved)); err != nil {
		t.Fatal(err)
	}
	if _, err := Sealed(disk, first).Open(ctx, moved); !errors.Is(err, sealed.ErrRefused) {
		t.Fatalf("a sealed file under another name: %v", err)
	}

	// Raw is the bytes as kept, and refuses keys piazza does not make
	if _, err := Raw(s).Open(ctx, "../etc/passwd"); !errors.Is(err, ErrInvalidKey) {
		t.Fatalf("Raw lets a key through: %v", err)
	}
	if err := Reseal(ctx, s, "../x"); err == nil {
		t.Fatal("Reseal lets a key through")
	}
}

// a sealing store made over another is one layer, not two: a file is
// sealed once, with the keys of the last
func TestSealedOverSealedSealsOnce(t *testing.T) {
	ctx := context.Background()
	disk, err := New(Settings{Dir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	b := filesWith(t, testKeyB, testKeyA)
	s := Sealed(Sealed(disk, filesWith(t, testKeyA)), b)
	k := key()
	body := []byte("once")
	if _, err := s.Put(ctx, k, bytes.NewReader(body), 4, PutOptions{}); err != nil {
		t.Fatal(err)
	}
	o, err := Raw(s).Open(ctx, k)
	if err != nil {
		t.Fatal(err)
	}
	kept, _ := io.ReadAll(o)
	o.Close()
	if int64(len(kept)) != sealed.SealedFileSize(4) {
		t.Fatalf("kept %d bytes: sealed twice", len(kept))
	}
	if id, _, _ := Form(ctx, s, k); id != b.KeyID() {
		t.Fatal("sealed with the keys of the store underneath")
	}
}

// A file kept plain that begins as a sealed file does - one uploaded on
// purpose, or a sealed file of another server - is kept behind the head that
// says it is plain, and reads back whole: on a server without a key it is
// never taken for a sealed one and refused, and with a key set later it is
// sealed as any other. Its own bytes are what every offset reads.
func TestAPlainFileThatLooksSealed(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	disk, err := New(Settings{Dir: dir})
	if err != nil {
		t.Fatal(err)
	}
	read := func(s Store, k string) []byte {
		t.Helper()
		o, err := s.Open(ctx, k)
		if err != nil {
			t.Fatalf("open %s: %v", k, err)
		}
		defer o.Close()
		b, err := io.ReadAll(o)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	first := filesWith(t, testKeyA)
	// a sealed file of this very key, and of another: what somebody uploads
	donor := key()
	body := bytes.Repeat([]byte("a file of another server "), 5000)
	if _, err := Sealed(disk, filesWith(t, testKeyB)).Put(ctx, donor, bytes.NewReader(body), int64(len(body)), PutOptions{}); err != nil {
		t.Fatal(err)
	}
	foreign := read(Raw(disk), donor)
	magic := sealed.PlainHeader()[:8]
	uploads := map[string][]byte{
		"a sealed file of another key": foreign,
		"the magic alone":              magic,
		"the magic and version 1":      append(append([]byte(nil), magic...), 1, 0xde, 0xad, 0xbe, 0xef),
		"the magic and version 0":      append(append([]byte(nil), magic...), 0, 'x'),
		"seven bytes of it":            magic[:7],
		"nothing":                      {},
	}

	plain := Sealed(disk, (&sealed.Keyring{}).Files())
	keys := map[string]string{}
	for what, b := range uploads {
		k := key()
		keys[what] = k
		info, err := plain.Put(ctx, k, bytes.NewReader(b), int64(len(b)), PutOptions{Max: int64(len(b)) + 1})
		if err != nil {
			t.Fatalf("%s: %v", what, err)
		}
		if info.Size != int64(len(b)) {
			t.Errorf("%s: put says %d bytes, not %d", what, info.Size, len(b))
		}
		if got := read(plain, k); !bytes.Equal(got, b) {
			t.Errorf("%s: read back %d bytes, not the %d sent", what, len(got), len(b))
		}
		if _, isSealed, _ := Form(ctx, plain, k); isSealed {
			t.Errorf("%s: taken for a sealed file", what)
		}
		if info, err := plain.Stat(ctx, k); err != nil || info.Size != int64(len(b)) {
			t.Errorf("%s: stat %d %v", what, info.Size, err)
		}
	}
	// marked only where it had to be: a file that does not begin with the
	// magic is kept byte for byte as it came
	if raw := read(Raw(disk), keys["seven bytes of it"]); !bytes.Equal(raw, magic[:7]) {
		t.Errorf("a file that is not the magic was marked: %q", raw)
	}
	if raw := read(Raw(disk), keys["a sealed file of another key"]); !bytes.HasPrefix(raw, sealed.PlainHeader()) {
		t.Error("a file that begins with the magic was kept unmarked")
	}

	// every offset of the file is its own, none of the head's
	o, err := plain.Open(ctx, keys["a sealed file of another key"])
	if err != nil {
		t.Fatal(err)
	}
	if at, err := o.Seek(100, io.SeekStart); err != nil || at != 100 {
		t.Fatalf("seek: %d %v", at, err)
	}
	piece := make([]byte, 20)
	io.ReadFull(o, piece)
	if !bytes.Equal(piece, foreign[100:120]) {
		t.Error("a range of a marked file is not the file's")
	}
	if at, err := o.Seek(-10, io.SeekEnd); err != nil || at != int64(len(foreign))-10 {
		t.Errorf("seek from the end: %d %v", at, err)
	}
	if _, err := o.Seek(-1, io.SeekStart); err == nil {
		t.Error("a seek before the start was let through")
	}
	if at, err := o.Seek(-int64(len(foreign))-5, io.SeekEnd); err == nil {
		t.Errorf("a seek into the head was let through: %d", at)
	}
	o.Close()

	// a key is set, and the pass seals them: they open as what was sent
	s := Sealed(disk, first)
	for what, k := range keys {
		if err := Reseal(ctx, s, k); err != nil {
			t.Fatalf("%s: reseal: %v", what, err)
		}
		if id, isSealed, _ := Form(ctx, s, k); !isSealed || id != first.KeyID() {
			t.Errorf("%s: not sealed by the pass", what)
		}
		if !bytes.Equal(read(s, k), uploads[what]) {
			t.Errorf("%s: sealed, does not read back", what)
		}
	}

	// and unsealed again, the key only a previous one: plain, marked where
	// it begins with the magic, and read back whole without any key
	vars := map[string]string{"SESSION_SECRET": "a session secret of thirty two characters at least", "DATA_KEY_PREVIOUS": testKeyA}
	ring, _, err := sealed.Load(func(k string) string { return vars[k] })
	if err != nil {
		t.Fatal(err)
	}
	if ring.Files().Seals() {
		t.Fatal("a previous key alone seals")
	}
	going := Sealed(disk, ring.Files())
	for what, k := range keys {
		if err := Reseal(ctx, going, k); err != nil {
			t.Fatalf("%s: unseal: %v", what, err)
		}
		if !bytes.Equal(read(plain, k), uploads[what]) {
			t.Errorf("%s: unsealed, does not read back without a key", what)
		}
	}
}
