package api

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/sealed"
	"piazza/storage"
)

// 0.9 moved piazza's own upload code onto borgo.Uploads (Prefix, SaveAs,
// SaveContext). A file kept before - at the top of the store, or under
// avatars/, emoji/ or thumbs/ with a suffix - must be served as it was, on
// a disk and in a bucket, plain and sealed; and what is kept now must be
// where the code before would look for it, so a rollback finds it.
//
// A bucket is tested when there is one: STORAGE_TEST_S3_ENDPOINT, _BUCKET,
// _ACCESS_KEY and _SECRET_KEY, as storage's own tests take them.

// what the code before 0.9 wrote: the bytes under folder+key, through the
// store, sealed or not as the store is
func keptBefore(t *testing.T, key string, b []byte) {
	t.Helper()
	if _, err := store.Put(context.Background(), key, bytes.NewReader(b), int64(len(b)), storage.PutOptions{}); err != nil {
		t.Fatalf("put %s: %v", key, err)
	}
}

func served(t *testing.T, u *borgo.Uploads, s borgo.Stored) *httptest.ResponseRecorder {
	t.Helper()
	rec := httptest.NewRecorder()
	u.Serve(rec, httptest.NewRequest("GET", "/x", nil), s)
	return rec
}

// a png's first bytes, enough to sniff as one
var tinyPNG = append([]byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"), bytes.Repeat([]byte{1}, 64)...)

func uploadsSuite(t *testing.T) {
	ctx := context.Background()

	// kept before: every kind, read through borgo.Uploads
	attachment, face, emoji := newKey(), newKey(), newKey()
	keptBefore(t, attachment, []byte("an attachment from 0.8"))
	keptBefore(t, "avatars/"+face, tinyPNG)
	keptBefore(t, "emoji/"+emoji, tinyPNG)
	keptBefore(t, "thumbs/"+attachment+".640", tinyPNG)
	for _, c := range []struct {
		u    *borgo.Uploads
		s    borgo.Stored
		want []byte
	}{
		{uploads, borgo.Stored{Key: attachment, Name: "notes.txt", Type: "text/plain; charset=utf-8"}, []byte("an attachment from 0.8")},
		{avatars, borgo.Stored{Key: face, Name: "me.png", Type: "image/png"}, tinyPNG},
		{emojiFiles, borgo.Stored{Key: emoji, Name: "parrot.png", Type: "image/png"}, tinyPNG},
		{thumbFiles, borgo.Stored{Key: attachment + ".640", Name: "notes.txt", Type: "image/png"}, tinyPNG},
	} {
		rec := served(t, c.u, c.s)
		if rec.Code != http.StatusOK || !bytes.Equal(rec.Body.Bytes(), c.want) {
			t.Errorf("%s%s kept before: %d %q", c.u.Prefix, c.s.Key, rec.Code, rec.Body.String())
		}
		if rec.Header().Get("X-Content-Type-Options") != "nosniff" || !strings.Contains(rec.Header().Get("Content-Security-Policy"), "default-src 'none'") {
			t.Errorf("%s%s goes out without its headers: %v", c.u.Prefix, c.s.Key, rec.Header())
		}
	}
	if rec := served(t, uploads, borgo.Stored{Key: newKey()}); rec.Code != http.StatusNotFound {
		t.Errorf("a key with no file: %d", rec.Code)
	}
	if rec := served(t, avatars, borgo.Stored{Key: "../" + attachment}); rec.Code != http.StatusNotFound {
		t.Errorf("a key out of its folder: %d", rec.Code)
	}

	// kept now: where the code before would look, and read back
	face2, err := avatars.SaveReaderContext(ctx, "face.png", bytes.NewReader(tinyPNG), 1<<20)
	if err != nil {
		t.Fatal(err)
	}
	if face2.Type != "image/png" || face2.Size != int64(len(tinyPNG)) {
		t.Errorf("a face kept now: %+v", face2)
	}
	if b := readAll(t, "avatars/"+face2.Key); !bytes.Equal(b, tinyPNG) {
		t.Error("a face kept now is not under avatars/ as before")
	}
	if err := putFile(ctx, thumbFiles, face2.Key+".160", tinyPNG); err != nil {
		t.Fatal(err)
	}
	if b := readAll(t, "thumbs/"+face2.Key+".160"); !bytes.Equal(b, tinyPNG) {
		t.Error("a small copy kept now is not under thumbs/ as before")
	}
	o, err := openFile(ctx, avatars, face2.Key)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := io.ReadAll(o)
	o.Close()
	if !bytes.Equal(b, tinyPNG) {
		t.Error("openFile does not read back what was kept")
	}

	// what a face may not be, and a file larger than allowed: refused, and
	// nothing left behind
	if _, err := avatars.SaveReaderContext(ctx, "x.txt", strings.NewReader("not a picture at all"), 1<<20); !errors.Is(err, borgo.ErrUploadType) {
		t.Errorf("a text file as a face: %v", err)
	}
	if _, err := uploads.SaveReaderContext(ctx, "big.bin", bytes.NewReader(make([]byte, 2048)), 1024); !errors.Is(err, borgo.ErrUploadTooLarge) {
		t.Errorf("a file over the limit: %v", err)
	}
	stored, err := uploads.SaveReaderContext(ctx, "exact.bin", bytes.NewReader(make([]byte, 1024)), 1024)
	if err != nil || stored.Size != 1024 {
		t.Errorf("a file of exactly the limit: %+v %v", stored, err)
	}

	// removed: the file, and its copy by its own key
	for _, c := range []struct {
		u   *borgo.Uploads
		key string
	}{{avatars, face2.Key}, {thumbFiles, face2.Key + ".160"}, {uploads, attachment}, {thumbFiles, attachment + ".640"}, {avatars, face}, {emojiFiles, emoji}, {uploads, stored.Key}} {
		if err := c.u.Remove(c.key); err != nil {
			t.Errorf("remove %s%s: %v", c.u.Prefix, c.key, err)
		}
		if _, err := openFile(ctx, c.u, c.key); !errors.Is(err, storage.ErrNotFound) {
			t.Errorf("%s%s is still there: %v", c.u.Prefix, c.key, err)
		}
	}
}

func newKey() string { return randomHex(16) }

// the store for one run, put back after
func useStoreForTest(t *testing.T, s storage.Store) {
	t.Helper()
	was := store
	store = s
	t.Cleanup(func() { store = was })
}

func sealedForTest(t *testing.T, s storage.Store) storage.Store {
	t.Helper()
	vars := map[string]string{"DATA_KEY": testDataKeyA}
	ring, _, err := sealed.Load(func(k string) string { return vars[k] })
	if err != nil {
		t.Fatal(err)
	}
	return storage.Sealed(s, ring.Files())
}

func TestUploadsKeepWhatWasKeptOnADisk(t *testing.T) {
	disk, err := storage.New(storage.Settings{Dir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	t.Run("plain", func(t *testing.T) {
		useStoreForTest(t, disk)
		uploadsSuite(t)
	})
	t.Run("sealed", func(t *testing.T) {
		useStoreForTest(t, sealedForTest(t, disk))
		uploadsSuite(t)
	})
}

func TestUploadsKeepWhatWasKeptInABucket(t *testing.T) {
	endpoint := os.Getenv("STORAGE_TEST_S3_ENDPOINT")
	if endpoint == "" {
		t.Skip("no bucket to test against: STORAGE_TEST_S3_ENDPOINT is not set")
	}
	bucket, err := storage.New(storage.Settings{
		Kind: "s3", Endpoint: endpoint, Bucket: os.Getenv("STORAGE_TEST_S3_BUCKET"),
		AccessKey: os.Getenv("STORAGE_TEST_S3_ACCESS_KEY"), SecretKey: os.Getenv("STORAGE_TEST_S3_SECRET_KEY"),
		Prefix: "test-uploads-" + randomHex(4), PathStyle: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Run("plain", func(t *testing.T) {
		useStoreForTest(t, bucket)
		uploadsSuite(t)
	})
	t.Run("sealed", func(t *testing.T) {
		useStoreForTest(t, sealedForTest(t, bucket))
		uploadsSuite(t)
	})
}
