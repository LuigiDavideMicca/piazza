package storage

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// One suite for every store: what the app relies on is the same whether
// the files are on this disk or in a bucket. The stores are borgo's, and so
// is the rest of their tests - the signature against AWS's own example
// among them; this is what piazza asks of them, through its own rule of keys.
//
// The bucket half runs when a bucket is named for it, as CI does with a
// MinIO of its own:
//
//	STORAGE_TEST_S3_ENDPOINT=http://127.0.0.1:9100 STORAGE_TEST_S3_BUCKET=piazza-test \
//	STORAGE_TEST_S3_ACCESS_KEY=... STORAGE_TEST_S3_SECRET_KEY=... go test ./storage
func TestDisk(t *testing.T) {
	store, err := New(Settings{Dir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	suite(t, store)
}

func TestS3(t *testing.T) {
	endpoint := os.Getenv("STORAGE_TEST_S3_ENDPOINT")
	if endpoint == "" {
		t.Skip("no bucket to test against: STORAGE_TEST_S3_ENDPOINT is not set")
	}
	store, err := New(Settings{
		Kind: "s3", Endpoint: endpoint, Bucket: os.Getenv("STORAGE_TEST_S3_BUCKET"),
		AccessKey: os.Getenv("STORAGE_TEST_S3_ACCESS_KEY"), SecretKey: os.Getenv("STORAGE_TEST_S3_SECRET_KEY"),
		Prefix: "test-" + key()[:8], PathStyle: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	s3 := Bucket(store)
	if err := s3.Check(context.Background()); err != nil {
		t.Fatal(err)
	}
	if s3.Public(context.Background()) {
		t.Error("the test bucket lists its contents to anybody")
	}
	suite(t, store)

	// a wrong secret is refused by the bucket, and the refusal does not
	// carry the secret, or the signature, into the error
	const secret = "not-the-secret-not-the-secret-xx"
	wrong, err := New(Settings{
		Kind: "s3", Endpoint: endpoint, Bucket: os.Getenv("STORAGE_TEST_S3_BUCKET"),
		AccessKey: os.Getenv("STORAGE_TEST_S3_ACCESS_KEY"), SecretKey: secret, PathStyle: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	_, err = wrong.Put(context.Background(), key(), bytes.NewReader([]byte("x")), 1, PutOptions{})
	if err == nil {
		t.Fatal("a wrong secret wrote a file")
	}
	if strings.Contains(err.Error(), secret) || strings.Contains(err.Error(), "Signature=") {
		t.Errorf("the error carries a secret: %v", err)
	}
	if err := Bucket(wrong).Check(context.Background()); err == nil {
		t.Error("a wrong secret passed the check at boot")
	}
}

func key() string {
	b := make([]byte, 16)
	rand.Read(b)
	return hex.EncodeToString(b)
}

func suite(t *testing.T, s Store) {
	ctx := context.Background()

	t.Run("a file goes in and comes out whole", func(t *testing.T) {
		for _, k := range []string{key(), "avatars/" + key(), "emoji/" + key(), "thumbs/" + key() + ".640"} {
			body := bytes.Repeat([]byte("piazza "), 3000)
			if _, err := s.Put(ctx, k, bytes.NewReader(body), int64(len(body)), PutOptions{}); err != nil {
				t.Fatalf("put %s: %v", k, err)
			}
			o, err := s.Open(ctx, k)
			if err != nil {
				t.Fatalf("open %s: %v", k, err)
			}
			got, err := io.ReadAll(o)
			o.Close()
			if err != nil || !bytes.Equal(got, body) {
				t.Fatalf("read %s: %d bytes, %v", k, len(got), err)
			}
			if o.Info().Size != int64(len(body)) {
				t.Errorf("size %d, want %d", o.Info().Size, len(body))
			}
			if time.Since(o.Info().ModTime) > time.Hour {
				t.Errorf("modified %v", o.Info().ModTime)
			}
			if err := s.Delete(ctx, k); err != nil {
				t.Fatal(err)
			}
		}
	})

	t.Run("an empty file is a file", func(t *testing.T) {
		k := key()
		if _, err := s.Put(ctx, k, bytes.NewReader(nil), 0, PutOptions{}); err != nil {
			t.Fatal(err)
		}
		o, err := s.Open(ctx, k)
		if err != nil {
			t.Fatal(err)
		}
		got, _ := io.ReadAll(o)
		o.Close()
		if len(got) != 0 || o.Info().Size != 0 {
			t.Errorf("%d bytes", len(got))
		}
		s.Delete(ctx, k)
	})

	t.Run("seeking reads from where it is asked, as a range does", func(t *testing.T) {
		k := key()
		body := make([]byte, 100_000)
		for i := range body {
			body[i] = byte(i % 251)
		}
		s.Put(ctx, k, bytes.NewReader(body), int64(len(body)), PutOptions{})
		defer s.Delete(ctx, k)
		o, err := s.Open(ctx, k)
		if err != nil {
			t.Fatal(err)
		}
		defer o.Close()
		// what http.ServeContent does: the end for the size, then the range
		if end, _ := o.Seek(0, io.SeekEnd); end != int64(len(body)) {
			t.Fatalf("end at %d", end)
		}
		for _, at := range []int64{0, 4321, 99_990, 50_000} {
			if _, err := o.Seek(at, io.SeekStart); err != nil {
				t.Fatal(err)
			}
			part := make([]byte, 10)
			if _, err := io.ReadFull(o, part); err != nil {
				t.Fatalf("at %d: %v", at, err)
			}
			if !bytes.Equal(part, body[at:at+10]) {
				t.Fatalf("at %d: %v, want %v", at, part, body[at:at+10])
			}
		}
		o.Seek(int64(len(body)), io.SeekStart)
		if n, err := o.Read(make([]byte, 4)); n != 0 || err != io.EOF {
			t.Errorf("past the end: %d, %v", n, err)
		}
	})

	t.Run("a second put replaces the first", func(t *testing.T) {
		k := "thumbs/" + key() + ".160"
		s.Put(ctx, k, strings.NewReader("first"), 5, PutOptions{})
		s.Put(ctx, k, strings.NewReader("second!"), 7, PutOptions{})
		defer s.Delete(ctx, k)
		o, err := s.Open(ctx, k)
		if err != nil {
			t.Fatal(err)
		}
		got, _ := io.ReadAll(o)
		o.Close()
		if string(got) != "second!" {
			t.Errorf("%q", got)
		}
	})

	t.Run("what is not there is not found, and removing it is no error", func(t *testing.T) {
		k := key()
		if _, err := s.Open(ctx, k); !errors.Is(err, ErrNotFound) {
			t.Errorf("open: %v", err)
		}
		if err := s.Delete(ctx, k); err != nil {
			t.Errorf("remove: %v", err)
		}
		s.Put(ctx, k, strings.NewReader("x"), 1, PutOptions{})
		s.Delete(ctx, k)
		if _, err := s.Open(ctx, k); !errors.Is(err, ErrNotFound) {
			t.Errorf("open after remove: %v", err)
		}
	})

	t.Run("a body shorter than it said leaves nothing behind", func(t *testing.T) {
		k := key()
		if _, err := s.Put(ctx, k, strings.NewReader("short"), 50, PutOptions{}); err == nil {
			t.Error("a short body was written")
		}
		if _, err := s.Open(ctx, k); !errors.Is(err, ErrNotFound) {
			t.Errorf("open: %v", err)
		}
	})

	t.Run("no key a request could carry climbs out", func(t *testing.T) {
		for _, k := range []string{"", "..", "../" + key(), key() + "/..", "/etc/passwd", "avatars/../" + key(),
			"other/" + key(), strings.ToUpper(key()), key()[:31], key() + "x", "avatars//" + key(), key() + ".", key() + ".A",
			key() + "..640", "thumbs/" + key() + "/.640", `avatars\` + key(), key() + "%2f"} {
			if _, err := s.Put(ctx, k, strings.NewReader("x"), 1, PutOptions{}); err == nil {
				t.Errorf("put %q was taken", k)
				s.Delete(ctx, k)
			}
			if _, err := s.Open(ctx, k); err == nil || errors.Is(err, ErrNotFound) {
				t.Errorf("open %q: %v, want a refusal", k, err)
			}
			if err := s.Delete(ctx, k); err == nil {
				t.Errorf("remove %q was taken", k)
			}
		}
	})
}

func TestDiskWalkFindsWhatPiazzaMadeAndNothingElse(t *testing.T) {
	dir := t.TempDir()
	d, err := New(Settings{Dir: dir})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	made := map[string]bool{key(): true, "avatars/" + key(): true, "emoji/" + key(): true, "thumbs/" + key() + ".640": true}
	for k := range made {
		d.Put(ctx, k, strings.NewReader("abc"), 3, PutOptions{})
	}
	os.WriteFile(filepath.Join(dir, "notes.txt"), []byte("mine"), 0o600)
	os.MkdirAll(filepath.Join(dir, "elsewhere"), 0o700)
	os.WriteFile(filepath.Join(dir, "elsewhere", key()), []byte("x"), 0o600)
	os.WriteFile(filepath.Join(dir, "avatars", ".part-123"), []byte("x"), 0o600)
	seen := map[string]bool{}
	if err := Walk(dir, func(k string, size int64) error {
		if size != 3 {
			t.Errorf("%s: %d bytes", k, size)
		}
		seen[k] = true
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if len(seen) != len(made) {
		t.Errorf("walked %v, want %v", seen, made)
	}
	for k := range made {
		if !seen[k] {
			t.Errorf("%s not walked", k)
		}
	}
	if err := Walk(filepath.Join(dir, "nothing-here"), func(string, int64) error { return nil }); err != nil {
		t.Errorf("a directory not made yet: %v", err)
	}
}

func TestSettings(t *testing.T) {
	full := Settings{Kind: "s3", Endpoint: "https://s3.example.com", Bucket: "piazza-files", AccessKey: "AK", SecretKey: "SK"}
	if _, err := New(full); err != nil {
		t.Fatalf("full settings refused: %v", err)
	}
	for _, c := range []struct {
		name string
		edit func(*Settings)
		want string
	}{
		{"no endpoint", func(s *Settings) { s.Endpoint = "" }, "S3_ENDPOINT"},
		{"no bucket and no keys", func(s *Settings) { s.Bucket, s.AccessKey, s.SecretKey = "", "", " " },
			"S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY"},
		{"an endpoint without a scheme", func(s *Settings) { s.Endpoint = "s3.example.com" }, "S3_ENDPOINT"},
		{"an endpoint with the bucket in it", func(s *Settings) { s.Endpoint = "https://s3.example.com/piazza-files" }, "S3_ENDPOINT"},
		{"an endpoint with a password in it", func(s *Settings) { s.Endpoint = "https://ak:sk@s3.example.com" }, "S3_ENDPOINT"},
		{"an ftp endpoint", func(s *Settings) { s.Endpoint = "ftp://s3.example.com" }, "S3_ENDPOINT"},
		{"a bucket with capitals", func(s *Settings) { s.Bucket = "Piazza" }, "S3_BUCKET"},
		{"a dotted bucket in the host over https", func(s *Settings) { s.Bucket = "files.example.com" }, "S3_PATH_STYLE"},
		{"a prefix that climbs", func(s *Settings) { s.Prefix = "a/../b" }, "S3_PREFIX"},
		{"a prefix with odd characters", func(s *Settings) { s.Prefix = "a b?" }, "S3_PREFIX"},
		{"a kind nobody knows", func(s *Settings) { s.Kind = "ftp" }, "STORAGE"},
	} {
		s := full
		c.edit(&s)
		_, err := New(s)
		if err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: %v, want an error naming %s", c.name, err, c.want)
		}
		if err != nil && strings.Contains(err.Error(), "SK") && !strings.Contains(c.want, "SECRET") {
			t.Errorf("%s: the error carries the secret: %v", c.name, err)
		}
	}
	store, err := New(Settings{Kind: "s3", Endpoint: "http://127.0.0.1:9000/", Bucket: "b.c", AccessKey: "a", SecretKey: "s", Prefix: "/piazza/", PathStyle: true})
	if err != nil || Bucket(store) == nil {
		t.Errorf("a dotted bucket in the path, with a prefix: %v", err)
	}
	if _, err := New(Settings{Kind: "disk"}); err == nil {
		t.Error("disk without a directory")
	}
	if _, err := New(Settings{Dir: "uploads"}); err != nil {
		t.Errorf("disk as shipped: %v", err)
	}
}

// A bucket that answers with a redirect is not followed: the request would
// be signed for one host and sent to another.
func TestRedirectIsNotFollowed(t *testing.T) {
	elsewhere := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Error("the redirect was followed")
	}))
	defer elsewhere.Close()
	bucket := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, elsewhere.URL+r.URL.Path, http.StatusTemporaryRedirect)
	}))
	defer bucket.Close()
	store, err := New(Settings{Kind: "s3", Endpoint: bucket.URL, Bucket: "piazza", AccessKey: "a", SecretKey: "s", PathStyle: true})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Open(context.Background(), key()); err == nil {
		t.Error("a redirect opened a file")
	}
}
